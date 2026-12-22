import { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  Target,
  Search,
  Plus,
  RefreshCw,
  Edit3,
  Trash2,
  CheckCircle2,
  X,
  Loader2,
  RotateCcw,
  BookOpen,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { getOperationalDate } from '../utils/dateUtils';

const TINGKAT_OPTIONS = [
  { value: '7', label: 'Tingkat 7' },
  { value: '8', label: 'Tingkat 8' },
  { value: '9', label: 'Tingkat 9' },
];

const SEMESTER_OPTIONS = ['Ganjil', 'Genap'];

const STATUS_FILTER_OPTIONS = [
  { value: 'semua', label: 'Semua Status' },
  { value: 'aktif', label: 'Aktif' },
  { value: 'nonaktif', label: 'Nonaktif' },
];

const normalizeTingkat = (val) => {
  const s = String(val || '').trim().toUpperCase();
  if (s === '7' || s === 'VII') return '7';
  if (s === '8' || s === 'VIII') return '8';
  if (s === '9' || s === 'IX') return '9';
  return s;
};

const normalizeSemester = (val) => {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'ganjil') return 'Ganjil';
  if (s === 'genap') return 'Genap';
  return val ? String(val).trim() : '';
};

function getCurrentAcademicPeriod() {
  const now = getOperationalDate();
  const year = now.getFullYear();
  const month = now.getMonth(); // 0 = Jan .. 11 = Des
  const startYear = month >= 6 ? year : year - 1;
  return {
    startYear,
    tahunPelajaran: `${startYear}/${startYear + 1}`,
    semester: month >= 6 ? 'Ganjil' : 'Genap',
  };
}

function buildDynamicTahunOptions(activeStartYear, dbYears = []) {
  const yearSet = new Set();
  for (let y = activeStartYear + 1; y >= activeStartYear - 3; y -= 1) {
    yearSet.add(`${y}/${y + 1}`);
  }
  dbYears.forEach((raw) => {
    const clean = String(raw || '').trim();
    if (/^\d{4}\/\d{4}$/.test(clean)) yearSet.add(clean);
  });
  return Array.from(yearSet).sort((a, b) => b.localeCompare(a));
}

export default function TujuanPembelajaran() {
  const stickyHeaderRef = useStickyPageHeader();
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const fetchSeqRef = useRef(0);

  const activePeriod = useMemo(() => getCurrentAcademicPeriod(), []);

  const [dataTP, setDataTP] = useState([]);
  const [dataMapel, setDataMapel] = useState([]);
  const [dbTahunList, setDbTahunList] = useState([]);
  const [isInitialMapelLoading, setIsInitialMapelLoading] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);
  const [busyRowId, setBusyRowId] = useState(null);

  // Filter utama (Semester & Tahun Pelajaran otomatis dinamis mengikuti waktu saat ini)
  const [filterMapel, setFilterMapel] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterSemester, setFilterSemester] = useState(activePeriod.semester);
  const [filterTahun, setFilterTahun] = useState(activePeriod.tahunPelajaran);

  // Filter lokal pada daftar TP
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('semua');

  // Native <dialog> Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingData, setEditingData] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formValues, setFormValues] = useState({
    id_mapel: '',
    id_kelas: '',
    semester: activePeriod.semester,
    tahun_pelajaran: activePeriod.tahunPelajaran,
    tujuan_pembelajaran: '',
  });

  const tahunOptions = useMemo(
    () => buildDynamicTahunOptions(activePeriod.startYear, dbTahunList),
    [activePeriod.startYear, dbTahunList]
  );

  const selectedMapelObj = useMemo(
    () => dataMapel.find((m) => String(m.id) === String(filterMapel)) || null,
    [dataMapel, filterMapel]
  );

  const isAllFilterReady = Boolean(filterMapel && filterKelas && filterSemester && filterTahun);

  const filteredTP = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataTP.filter((item) => {
      if (statusFilter === 'aktif' && !item.status) return false;
      if (statusFilter === 'nonaktif' && item.status) return false;
      if (!q) return true;
      return String(item.tujuan_pembelajaran || '').toLowerCase().includes(q);
    });
  }, [dataTP, searchQuery, statusFilter]);

  const tpSummary = useMemo(() => {
    const aktif = dataTP.filter((item) => Boolean(item.status)).length;
    return { total: dataTP.length, aktif, nonaktif: dataTP.length - aktif };
  }, [dataTP]);

  // Sinkronisasi native <dialog>
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isModalOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isModalOpen]);

  // Muat referensi mapel & daftar tahun pelajaran historis dari DB
  const fetchReferenceData = async () => {
    setIsInitialMapelLoading(true);
    try {
      const [mapelRes, tahunRes] = await Promise.all([
        supabase.from('data_mapel').select('id, nama_mapel').order('urutan', { ascending: true }),
        supabase
          .from('tujuan_pembelajaran')
          .select('tahun_pelajaran')
          .order('tahun_pelajaran', { ascending: false }),
      ]);

      if (mapelRes.error) throw mapelRes.error;
      setDataMapel(mapelRes.data || []);

      if (!tahunRes.error && Array.isArray(tahunRes.data)) {
        const distinctYears = [...new Set(tahunRes.data.map((r) => r.tahun_pelajaran).filter(Boolean))];
        setDbTahunList(distinctYears);
      }
    } catch (e) {
      console.error('Gagal memuat referensi TP:', e);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Referensi',
        text: 'Gagal memuat daftar mata pelajaran dan tahun pelajaran.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsInitialMapelLoading(false);
    }
  };

  useEffect(() => {
    fetchReferenceData();
  }, []);

  const fetchTP = async ({ silent = false } = {}) => {
    if (!isAllFilterReady) {
      fetchSeqRef.current += 1;
      setDataTP([]);
      setHasFetched(false);
      return;
    }

    const seq = ++fetchSeqRef.current;
    if (silent) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const kelasValues =
        filterKelas === '7'
          ? ['7', 'VII']
          : filterKelas === '8'
            ? ['8', 'VIII']
            : filterKelas === '9'
              ? ['9', 'IX']
              : [filterKelas];

      const { data, error } = await supabase
        .from('tujuan_pembelajaran')
        .select(
          `
          *,
          data_mapel!inner (
            nama_mapel
          )
        `
        )
        .eq('id_mapel', filterMapel)
        .in('id_kelas', kelasValues)
        .eq('semester', filterSemester)
        .eq('tahun_pelajaran', filterTahun)
        .order('created_at', { ascending: true });

      if (seq !== fetchSeqRef.current) return;
      if (error) throw error;
      setDataTP(data || []);
      setHasFetched(true);
    } catch (e) {
      if (seq !== fetchSeqRef.current) return;
      console.error('Gagal memuat tujuan pembelajaran:', e);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: e?.message || 'Gagal memuat data tujuan pembelajaran.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  // Auto-fetch setiap kali seluruh 4 filter utama siap
  useEffect(() => {
    if (!isAllFilterReady) {
      setDataTP([]);
      setHasFetched(false);
      return;
    }
    fetchTP({ silent: false });
  }, [filterMapel, filterKelas, filterSemester, filterTahun]);

  const handleResetPeriod = () => {
    setFilterSemester(activePeriod.semester);
    setFilterTahun(activePeriod.tahunPelajaran);
    setSearchQuery('');
    setStatusFilter('semua');
  };

  const handleToggleStatus = async (item) => {
    setBusyRowId(item.id);
    try {
      const newStatus = !item.status;
      const { error } = await supabase
        .from('tujuan_pembelajaran')
        .update({ status: newStatus })
        .eq('id', item.id);
      if (error) throw error;

      setDataTP((prev) => prev.map((tp) => (tp.id === item.id ? { ...tp, status: newStatus } : tp)));
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: `Status diubah menjadi ${newStatus ? 'Aktif' : 'Nonaktif'}`,
        showConfirmButton: false,
        timer: 1500,
      });
    } catch (e) {
      console.error('Gagal ubah status TP:', e);
      Swal.fire({
        icon: 'error',
        title: 'Gagal',
        text: 'Gagal mengubah status tujuan pembelajaran.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const openAddModal = () => {
    setEditingData(null);
    setFormValues({
      id_mapel: filterMapel || (dataMapel.length === 1 ? String(dataMapel[0].id) : ''),
      id_kelas: filterKelas || '',
      semester: filterSemester || activePeriod.semester,
      tahun_pelajaran: filterTahun || activePeriod.tahunPelajaran,
      tujuan_pembelajaran: '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingData(item);
    setFormValues({
      id_mapel: String(item.id_mapel || filterMapel || ''),
      id_kelas: normalizeTingkat(item.id_kelas) || filterKelas,
      semester: normalizeSemester(item.semester) || filterSemester,
      tahun_pelajaran: item.tahun_pelajaran || filterTahun,
      tujuan_pembelajaran: item.tujuan_pembelajaran || '',
    });
    setIsModalOpen(true);
  };

  const handleRequestCloseModal = () => {
    if (isSaving) return;
    setIsModalOpen(false);
  };

  const isPointerOutsideDialog = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  const handleSaveTP = async (e) => {
    e.preventDefault();
    if (!formValues.id_mapel) {
      Swal.fire({ icon: 'warning', title: 'Peringatan', text: 'Mata pelajaran wajib dipilih.', confirmButtonColor: '#1E257F' });
      return;
    }
    if (!formValues.id_kelas) {
      Swal.fire({ icon: 'warning', title: 'Peringatan', text: 'Tingkat kelas wajib dipilih.', confirmButtonColor: '#1E257F' });
      return;
    }
    if (!formValues.semester) {
      Swal.fire({ icon: 'warning', title: 'Peringatan', text: 'Semester wajib dipilih.', confirmButtonColor: '#1E257F' });
      return;
    }
    if (!formValues.tahun_pelajaran) {
      Swal.fire({ icon: 'warning', title: 'Peringatan', text: 'Tahun pelajaran wajib dipilih.', confirmButtonColor: '#1E257F' });
      return;
    }
    if (!formValues.tujuan_pembelajaran.trim()) {
      Swal.fire({ icon: 'warning', title: 'Peringatan', text: 'Teks tujuan pembelajaran tidak boleh kosong.', confirmButtonColor: '#1E257F' });
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        id_mapel: Number(formValues.id_mapel),
        id_kelas: formValues.id_kelas,
        semester: formValues.semester,
        tahun_pelajaran: formValues.tahun_pelajaran,
        tujuan_pembelajaran: formValues.tujuan_pembelajaran.trim(),
      };

      if (editingData) {
        const { error } = await supabase
          .from('tujuan_pembelajaran')
          .update(payload)
          .eq('id', editingData.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('tujuan_pembelajaran')
          .insert([{ ...payload, status: true }]);
        if (error) throw error;
      }

      const targetMatchesFilter =
        String(formValues.id_mapel) === String(filterMapel) &&
        String(formValues.id_kelas) === String(filterKelas) &&
        String(formValues.semester) === String(filterSemester) &&
        String(formValues.tahun_pelajaran) === String(filterTahun);

      const movedTarget = Boolean(editingData) && !targetMatchesFilter;
      const savedMapelName =
        dataMapel.find((m) => String(m.id) === String(formValues.id_mapel))?.nama_mapel || '';

      setIsModalOpen(false);
      if (!editingData && !targetMatchesFilter) {
        // Otomatis arahkan filter ke TP yang baru ditambahkan agar langsung terlihat
        setFilterMapel(String(formValues.id_mapel));
        setFilterKelas(formValues.id_kelas);
        setFilterSemester(formValues.semester);
        setFilterTahun(formValues.tahun_pelajaran);
      } else if (isAllFilterReady) {
        await fetchTP({ silent: true });
      }

      Swal.fire({
        icon: 'success',
        title: 'Berhasil Disimpan',
        text: movedTarget
          ? `TP diperbarui dan dipindahkan ke ${savedMapelName ? `${savedMapelName} • ` : ''}Tingkat ${formValues.id_kelas} • Semester ${formValues.semester} (${formValues.tahun_pelajaran}).`
          : 'Tujuan pembelajaran berhasil disimpan.',
        timer: 1800,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Gagal menyimpan TP:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Terjadi kesalahan saat menyimpan tujuan pembelajaran.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (item) => {
    const confirm = await Swal.fire({
      title: 'Hapus Tujuan Pembelajaran?',
      text: 'Tujuan pembelajaran ini akan dihapus secara permanen.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#DC2626',
      cancelButtonColor: '#64748B',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    setBusyRowId(item.id);
    try {
      const { error } = await supabase.from('tujuan_pembelajaran').delete().eq('id', item.id);
      if (error) throw error;
      setDataTP((prev) => prev.filter((tp) => tp.id !== item.id));
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: 'Tujuan pembelajaran dihapus',
        showConfirmButton: false,
        timer: 1500,
      });
    } catch (e) {
      console.error('Gagal menghapus TP:', e);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menghapus',
        text: e?.message || 'Gagal menghapus data.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const isMovedInEdit =
    Boolean(editingData) &&
    (String(formValues.id_mapel) !== String(filterMapel) ||
      String(formValues.id_kelas) !== String(filterKelas) ||
      String(formValues.semester) !== String(filterSemester) ||
      String(formValues.tahun_pelajaran) !== String(filterTahun));

  const formMapelName = useMemo(
    () => dataMapel.find((m) => String(m.id) === String(formValues.id_mapel))?.nama_mapel || '',
    [dataMapel, formValues.id_mapel]
  );

  return (
    <div className="min-h-full bg-bgSoft">
      {/* Sticky Page Header (Standar SMP IT HM 4B) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Target className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Tujuan Pembelajaran
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Kelola Tujuan Pembelajaran (TP) E-Rapor • Periode berjalan:{' '}
                <strong className="text-gray-700">
                  Semester {activePeriod.semester} ({activePeriod.tahunPelajaran})
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchTP({ silent: true })}
              disabled={!isAllFilterReady || isLoading || isRefreshing}
              aria-busy={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Memuat...' : 'Muat Ulang'}</span>
            </button>

            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Tambah TP</span>
            </button>
          </div>
        </div>
      </header>

      <div className="space-y-6 pb-8">
        {/* KPI Seragam Putih (Standar 4C & Golden Ratio) */}
        <section
          aria-label="Ringkasan tujuan pembelajaran"
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Periode Dipilih
            </p>
            <p className="mt-1.5 text-lg sm:text-xl font-extrabold text-primary tabular-nums truncate">
              {filterTahun} • {filterSemester}
            </p>
            <p className="mt-1 text-xs text-gray-600 truncate">
              {filterTahun === activePeriod.tahunPelajaran &&
              filterSemester === activePeriod.semester
                ? 'Sesuai kalender semester berjalan'
                : `Berjalan saat ini: ${activePeriod.tahunPelajaran} (${activePeriod.semester})`}
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Total TP Terdata
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-gray-900 tabular-nums">
              {isAllFilterReady ? tpSummary.total : '—'}
            </p>
            <p className="mt-1 text-xs text-gray-600 truncate">
              {selectedMapelObj && filterKelas
                ? `${selectedMapelObj.nama_mapel} • Tingkat ${filterKelas}`
                : 'Pilih mata pelajaran & tingkat kelas'}
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Status Aktif E-Rapor
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
              {isAllFilterReady ? `${tpSummary.aktif} Aktif` : '—'}
            </p>
            <p className="mt-1 text-xs text-gray-600 tabular-nums">
              {isAllFilterReady
                ? `${tpSummary.nonaktif} nonaktif pada filter ini`
                : 'Hanya TP berstatus Aktif muncul di Rapor'}
            </p>
          </div>
        </section>

        {/* Kartu Filter & Pencarian */}
        <section
          aria-label="Filter tujuan pembelajaran"
          className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-tp-mapel" className="text-xs font-bold text-gray-700">
                Mata Pelajaran
              </label>
              <select
                id="filter-tp-mapel"
                name="filter_mapel"
                disabled={isInitialMapelLoading}
                value={filterMapel}
                onChange={(e) => setFilterMapel(e.target.value)}
                className="min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-60"
              >
                <option value="">
                  {isInitialMapelLoading ? 'Memuat mata pelajaran...' : '-- Pilih Mata Pelajaran --'}
                </option>
                {dataMapel.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nama_mapel}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-tp-tingkat" className="text-xs font-bold text-gray-700">
                Tingkat Kelas
              </label>
              <select
                id="filter-tp-tingkat"
                name="filter_tingkat"
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                className="min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                <option value="">-- Pilih Tingkat --</option>
                {TINGKAT_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-tp-semester" className="text-xs font-bold text-gray-700">
                Semester
              </label>
              <select
                id="filter-tp-semester"
                name="filter_semester"
                value={filterSemester}
                onChange={(e) => setFilterSemester(e.target.value)}
                className="min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                {SEMESTER_OPTIONS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                    {sem === activePeriod.semester ? ' (Berjalan)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-tp-tahun" className="text-xs font-bold text-gray-700">
                Tahun Pelajaran
              </label>
              <select
                id="filter-tp-tahun"
                name="filter_tahun"
                value={filterTahun}
                onChange={(e) => setFilterTahun(e.target.value)}
                className="min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums"
              >
                {tahunOptions.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                    {tp === activePeriod.tahunPelajaran ? ' (Berjalan)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Bar Pencarian & Status TP saat data sudah dimuat */}
          {(hasFetched ||
            filterSemester !== activePeriod.semester ||
            filterTahun !== activePeriod.tahunPelajaran) && (
            <div className="pt-3.5 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <search className="flex flex-wrap items-center gap-2.5 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-md">
                  <Search
                    className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <label htmlFor="cari-tp-teks" className="sr-only">
                    Cari teks tujuan pembelajaran
                  </label>
                  <input
                    id="cari-tp-teks"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari deskripsi tujuan pembelajaran..."
                    className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  {STATUS_FILTER_OPTIONS.map((opt) => {
                    const active = statusFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setStatusFilter(opt.value)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                          active
                            ? 'bg-primary text-white'
                            : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </search>

              {(filterSemester !== activePeriod.semester ||
                filterTahun !== activePeriod.tahunPelajaran) && (
                <button
                  type="button"
                  onClick={handleResetPeriod}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-primary transition self-start sm:self-auto"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Periode Berjalan</span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* Tabel Data TP (Standar 4G: overflow-clip + sticky-page-thead #1E257F) */}
        <section className="rounded-2xl bg-white border border-gray-200 shadow-sm overflow-clip">
          {isLoading ? (
            <div className="p-5 space-y-3 animate-pulse" role="status" aria-live="polite">
              <span className="sr-only">Memuat data tujuan pembelajaran...</span>
              <div className="h-11 bg-gray-200 rounded-xl" />
              <div className="h-16 bg-gray-100 rounded-xl" />
              <div className="h-16 bg-gray-100 rounded-xl" />
              <div className="h-16 bg-gray-100 rounded-xl" />
            </div>
          ) : !isAllFilterReady ? (
            <div className="py-16 px-4 text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-3">
                <BookOpen className="w-6 h-6" aria-hidden="true" />
              </div>
              <p className="text-sm sm:text-base font-bold text-gray-800">
                Pilih Mata Pelajaran dan Tingkat Kelas
              </p>
              <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-md mx-auto">
                Data Tujuan Pembelajaran untuk Semester {filterSemester} T.A. {filterTahun} akan
                tampil otomatis setelah Mata Pelajaran dan Tingkat Kelas dipilih.
              </p>
            </div>
          ) : filteredTP.length === 0 ? (
            <div className="py-16 px-4 text-center">
              <Target className="w-11 h-11 text-gray-300 mx-auto mb-3" aria-hidden="true" />
              <p className="text-sm sm:text-base font-bold text-gray-800">
                {dataTP.length === 0
                  ? 'Belum Ada Tujuan Pembelajaran'
                  : 'Tidak Ada TP yang Cocok dengan Pencarian'}
              </p>
              <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-md mx-auto">
                {dataTP.length === 0
                  ? `Belum ada data TP untuk ${selectedMapelObj?.nama_mapel || 'mapel ini'} Tingkat ${filterKelas} Semester ${filterSemester} (${filterTahun}).`
                  : 'Coba ubah kata kunci pencarian atau pilih status Semua.'}
              </p>
              {dataTP.length === 0 && (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Tambah TP Pertama</span>
                </button>
              )}
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="tabel-tp-caption"
              className={`overflow-x-auto lg:overflow-visible transition-opacity focus-visible:outline-2 focus-visible:outline-primary ${
                isRefreshing ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              <table className="w-full border-separate border-spacing-0 text-left">
                <caption id="tabel-tp-caption" className="sr-only">
                  Daftar tujuan pembelajaran {selectedMapelObj?.nama_mapel || ''} tingkat{' '}
                  {filterKelas} semester {filterSemester} tahun pelajaran {filterTahun}
                </caption>
                <thead className="sticky-page-thead bg-primary text-white">
                  <tr>
                    <th
                      scope="col"
                      className="px-3 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40 w-16"
                    >
                      No
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-left text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40"
                    >
                      Deskripsi Tujuan Pembelajaran
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40 w-40"
                    >
                      Status Rapor
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40 w-32"
                    >
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTP.map((item, idx) => {
                    const isBusy = busyRowId === item.id;
                    const switchId = `tp-status-${item.id}`;
                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          idx % 2 === 1 ? 'bg-slate-50/70 hover:bg-gray-50' : 'bg-white hover:bg-gray-50'
                        }`}
                      >
                        <td className="px-3 py-4 text-center text-xs font-bold text-gray-600 tabular-nums border-b border-gray-100 align-top">
                          {idx + 1}
                        </td>
                        <th
                          scope="row"
                          className="px-4 py-4 text-left font-normal border-b border-gray-100 align-top"
                        >
                          <p className="text-sm text-gray-900 leading-relaxed max-w-[68ch]">
                            {item.tujuan_pembelajaran}
                          </p>
                        </th>
                        <td className="px-4 py-4 text-center border-b border-gray-100 align-top">
                          <div className="inline-flex items-center justify-center gap-2.5">
                            <input
                              id={switchId}
                              type="checkbox"
                              role="switch"
                              aria-checked={Boolean(item.status)}
                              aria-label={`Status aktif TP ${idx + 1}`}
                              {...{ switch: '' }}
                              disabled={isBusy}
                              checked={Boolean(item.status)}
                              onChange={() => handleToggleStatus(item)}
                              className="smp-switch-input h-4 w-4 rounded disabled:opacity-50"
                            />
                            <label
                              htmlFor={switchId}
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold select-none ${
                                item.status
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-gray-100 text-gray-600 border border-gray-200'
                              }`}
                            >
                              {item.status ? 'Aktif' : 'Nonaktif'}
                            </label>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-center border-b border-gray-100 align-top">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              disabled={isBusy}
                              aria-label={`Edit TP ${idx + 1}`}
                              title="Edit TP"
                              className="p-2 rounded-lg text-primary hover:bg-primaryContainer transition disabled:opacity-50"
                            >
                              <Edit3 className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              disabled={isBusy}
                              aria-label={`Hapus TP ${idx + 1}`}
                              title="Hapus TP"
                              className="p-2 rounded-lg text-red-700 hover:bg-red-50 transition disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Native <dialog> Modal Tambah / Edit TP */}
      <dialog
        ref={dialogRef}
        aria-labelledby="tp-modal-title"
        onCancel={(e) => {
          if (isSaving) {
            e.preventDefault();
            return;
          }
          setIsModalOpen(false);
        }}
        onClose={() => {
          if (isModalOpen && !isSaving) setIsModalOpen(false);
        }}
        onPointerDown={(e) => {
          pressedOutsideRef.current = isPointerOutsideDialog(e);
        }}
        onPointerUp={(e) => {
          if (!isSaving && pressedOutsideRef.current && isPointerOutsideDialog(e)) {
            setIsModalOpen(false);
          }
          pressedOutsideRef.current = false;
        }}
        className="p-0 m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-gray-200 bg-white shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-gray-100 bg-bgSoft flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Target className="w-4 h-4" aria-hidden="true" />
            </div>
            <h1 id="tp-modal-title" className="text-base font-bold text-primary truncate">
              {editingData ? 'Edit Tujuan Pembelajaran' : 'Tambah Tujuan Pembelajaran'}
            </h1>
          </div>
          <button
            type="button"
            onClick={handleRequestCloseModal}
            disabled={isSaving}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-200/70 transition disabled:opacity-40"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSaveTP} className="p-5 space-y-4">
          <div>
            <label htmlFor="tp-mapel-input" className="block text-xs font-bold text-gray-700 mb-1.5">
              Mata Pelajaran <span className="text-red-600">*</span>
            </label>
            <select
              id="tp-mapel-input"
              name="id_mapel"
              required
              disabled={isSaving || isInitialMapelLoading}
              value={formValues.id_mapel}
              onChange={(e) => setFormValues((prev) => ({ ...prev, id_mapel: e.target.value }))}
              className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-60"
            >
              <option value="">-- Pilih Mata Pelajaran --</option>
              {dataMapel.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.nama_mapel}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="tp-tingkat-input" className="block text-xs font-bold text-gray-700 mb-1.5">
                Tingkat Kelas <span className="text-red-600">*</span>
              </label>
              <select
                id="tp-tingkat-input"
                name="id_kelas"
                required
                disabled={isSaving}
                value={formValues.id_kelas}
                onChange={(e) => setFormValues((prev) => ({ ...prev, id_kelas: e.target.value }))}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-60"
              >
                <option value="">-- Pilih --</option>
                {TINGKAT_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tp-semester-input" className="block text-xs font-bold text-gray-700 mb-1.5">
                Semester <span className="text-red-600">*</span>
              </label>
              <select
                id="tp-semester-input"
                name="semester"
                required
                disabled={isSaving}
                value={formValues.semester}
                onChange={(e) => setFormValues((prev) => ({ ...prev, semester: e.target.value }))}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-60"
              >
                <option value="">-- Pilih --</option>
                {SEMESTER_OPTIONS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tp-tahun-input" className="block text-xs font-bold text-gray-700 mb-1.5">
                Tahun Pelajaran <span className="text-red-600">*</span>
              </label>
              <select
                id="tp-tahun-input"
                name="tahun_pelajaran"
                required
                disabled={isSaving}
                value={formValues.tahun_pelajaran}
                onChange={(e) =>
                  setFormValues((prev) => ({ ...prev, tahun_pelajaran: e.target.value }))
                }
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums disabled:opacity-60"
              >
                {tahunOptions.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isMovedInEdit && (
            <div
              role="status"
              className="rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs px-3.5 py-2.5 font-medium"
            >
              Data TP ini akan dipindahkan ke{' '}
              {formMapelName ? (
                <>
                  <strong>{formMapelName}</strong> •{' '}
                </>
              ) : null}
              <strong>Tingkat {formValues.id_kelas}</strong> •{' '}
              <strong>Semester {formValues.semester}</strong> ({formValues.tahun_pelajaran}) setelah
              disimpan.
            </div>
          )}

          <div>
            <label htmlFor="tp-teks-input" className="block text-xs font-bold text-gray-700 mb-1.5">
              Deskripsi Tujuan Pembelajaran <span className="text-red-600">*</span>
            </label>
            <textarea
              id="tp-teks-input"
              name="tujuan_pembelajaran"
              rows={4}
              required
              autoFocus
              disabled={isSaving}
              value={formValues.tujuan_pembelajaran}
              onChange={(e) =>
                setFormValues((prev) => ({ ...prev, tujuan_pembelajaran: e.target.value }))
              }
              className="smp-autosize-textarea px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-sm text-gray-900 leading-relaxed disabled:opacity-60"
              placeholder="Contoh: Peserta didik mampu mengidentifikasi dan menjelaskan materi pokok dengan benar..."
            />
          </div>

          <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleRequestCloseModal}
              disabled={isSaving}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition disabled:opacity-40"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              aria-busy={isSaving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isSaving ? 'Menyimpan...' : editingData ? 'Simpan Perubahan' : 'Simpan TP'}</span>
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
