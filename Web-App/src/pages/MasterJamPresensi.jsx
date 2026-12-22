import { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  Clock,
  Plus,
  RefreshCw,
  Trash2,
  Edit,
  CheckCircle,
  AlertCircle,
  X,
  Check,
  CalendarDays,
  CalendarOff,
  Save,
  Loader2,
  Search,
  RotateCcw,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import {
  HARI_KERJA_ORDER,
  DEFAULT_PENGATURAN_HARI_PRESENSI,
  normalizePengaturanHari,
  fetchPengaturanHariPresensi,
  expandTanggalRange,
  formatTanggalIndoLabel,
  isTableMissingError,
} from '../utils/presensiHariHelper';

const BULAN_LABEL_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const EMPTY_JAM_FORM = {
  tipe_hari: '',
  jam_masuk: '07:00',
  jam_pulang: '13:00',
  keterangan: '',
  is_active: false,
};

export default function MasterJamPresensi() {
  const stickyHeaderRef = useStickyPageHeader();
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const tabRefs = useRef([]);

  const [activeTab, setActiveTab] = useState('jam'); // 'jam' | 'hari'
  const [data, setData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);

  // Pengaturan Hari Berangkat & Hari Libur
  const [pengaturanHari, setPengaturanHari] = useState(DEFAULT_PENGATURAN_HARI_PRESENSI);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(DEFAULT_PENGATURAN_HARI_PRESENSI)
  );
  const [hariTableMissing, setHariTableMissing] = useState(false);
  const [isSavingHari, setIsSavingHari] = useState(false);

  // Form tambah tanggal libur (mendukung 1 tanggal atau rentang Dari-Sampai)
  const [liburStart, setLiburStart] = useState('');
  const [liburEnd, setLiburEnd] = useState('');
  const [liburKet, setLiburKet] = useState('');
  const [liburSearch, setLiburSearch] = useState('');
  const [liburFilterTahun, setLiburFilterTahun] = useState('semua');

  // Modal Tambah/Edit Aturan Jam (<dialog>)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [formData, setFormData] = useState(EMPTY_JAM_FORM);
  const [isSavingJam, setIsSavingJam] = useState(false);
  const [busyRowId, setBusyRowId] = useState(null);

  const isHariDirty = JSON.stringify(pengaturanHari) !== savedSnapshot;

  const loadAllData = async (silent = false) => {
    if (silent) setIsRefreshing(true);
    else setIsLoading(true);

    setTableMissing(false);
    setHariTableMissing(false);

    try {
      const [jamRes, hariRes] = await Promise.all([
        supabase.from('master_jam_presensi').select('*').order('id', { ascending: true }),
        fetchPengaturanHariPresensi(supabase),
      ]);

      if (jamRes.error) {
        if (isTableMissingError(jamRes.error)) {
          setTableMissing(true);
          setData([]);
        } else {
          throw jamRes.error;
        }
      } else {
        setData(jamRes.data || []);
      }

      setPengaturanHari(hariRes.data);
      setSavedSnapshot(JSON.stringify(hariRes.data));
      setHariTableMissing(Boolean(hariRes.tableMissing));
    } catch (err) {
      console.error('Error fetching master presensi:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal mengambil data master jam & hari presensi.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadAllData(false);
  }, []);

  // Sinkronisasi native <dialog> dengan state isModalOpen
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isModalOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isModalOpen]);

  const activePreset = useMemo(
    () => data.find((item) => item.is_active) || data[0] || null,
    [data]
  );

  const hariStats = useMemo(() => {
    const entries = HARI_KERJA_ORDER.map((h) => ({
      ...h,
      cfg: pengaturanHari.jadwal_hari_kerja[h.key],
    }));
    const aktifCount = entries.filter((e) => e.cfg?.aktif).length;
    const liburNames = entries.filter((e) => !e.cfg?.aktif).map((e) => e.label);
    const customJamDays = entries
      .filter((e) => e.cfg?.aktif && e.cfg?.jam_pulang_khusus)
      .map((e) => `${e.short} ${e.cfg.jam_pulang_khusus}`);
    return { aktifCount, liburNames, customJamDays };
  }, [pengaturanHari.jadwal_hari_kerja]);

  const liburYears = useMemo(() => {
    const years = new Set(
      pengaturanHari.hari_libur.map((h) => h.tanggal.slice(0, 4)).filter(Boolean)
    );
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [pengaturanHari.hari_libur]);

  const filteredHariLibur = useMemo(() => {
    const q = liburSearch.trim().toLowerCase();
    return pengaturanHari.hari_libur.filter((item) => {
      if (liburFilterTahun !== 'semua' && !item.tanggal.startsWith(liburFilterTahun)) {
        return false;
      }
      if (!q) return true;
      return (
        item.tanggal.toLowerCase().includes(q) ||
        item.keterangan.toLowerCase().includes(q) ||
        formatTanggalIndoLabel(item.tanggal).toLowerCase().includes(q)
      );
    });
  }, [pengaturanHari.hari_libur, liburSearch, liburFilterTahun]);

  const groupedHariLibur = useMemo(() => {
    const groups = new Map();
    filteredHariLibur.forEach((item) => {
      const ym = item.tanggal.slice(0, 7);
      if (!groups.has(ym)) {
        const [y, m] = ym.split('-').map(Number);
        groups.set(ym, {
          key: ym,
          label: `${BULAN_LABEL_ID[(m || 1) - 1] || ''} ${y}`,
          items: [],
        });
      }
      groups.get(ym).items.push(item);
    });
    return Array.from(groups.values());
  }, [filteredHariLibur]);

  const previewRangeCount = useMemo(() => {
    if (!liburStart) return 0;
    return expandTanggalRange(liburStart, liburEnd || liburStart).length;
  }, [liburStart, liburEnd]);

  // --- Handler Tab Keyboard (ArrowLeft / ArrowRight / Home / End) ---
  const handleTabKeyDown = (e, idx) => {
    const tabs = ['jam', 'hari'];
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    setActiveTab(tabs[nextIdx]);
    tabRefs.current[nextIdx]?.focus();
  };

  // --- CRUD Master Jam Presensi ---
  const handleOpenAdd = () => {
    setSelectedItem(null);
    setFormData({
      ...EMPTY_JAM_FORM,
      is_active: data.length === 0,
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    setSelectedItem(item);
    setFormData({
      tipe_hari: item.tipe_hari || '',
      jam_masuk: (item.jam_masuk || '07:00').substring(0, 5),
      jam_pulang: (item.jam_pulang || '13:00').substring(0, 5),
      keterangan: item.keterangan || '',
      is_active: Boolean(item.is_active),
    });
    setIsModalOpen(true);
  };

  const handleRequestCloseModal = () => {
    if (isSavingJam) return;
    setIsModalOpen(false);
  };

  const isPointerOutsideDialog = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  const handleSaveJam = async (e) => {
    e.preventDefault();
    const tipeHari = formData.tipe_hari.trim();
    if (!tipeHari || !formData.jam_masuk || !formData.jam_pulang) {
      Swal.fire({
        icon: 'warning',
        title: 'Data Kurang Lengkap',
        text: 'Tipe hari, jam masuk, dan jam pulang wajib diisi.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    setIsSavingJam(true);
    try {
      if (formData.is_active) {
        const { error: resetErr } = await supabase
          .from('master_jam_presensi')
          .update({ is_active: false })
          .neq('id', 0);
        if (resetErr) throw resetErr;
      }

      const payload = {
        tipe_hari: tipeHari,
        jam_masuk: formData.jam_masuk.slice(0, 5),
        jam_pulang: formData.jam_pulang.slice(0, 5),
        keterangan: formData.keterangan.trim(),
        is_active: Boolean(formData.is_active),
      };

      if (selectedItem?.id) {
        const { error } = await supabase
          .from('master_jam_presensi')
          .update(payload)
          .eq('id', selectedItem.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('master_jam_presensi').insert([payload]);
        if (error) throw error;
      }

      setIsModalOpen(false);
      await loadAllData(true);
      Swal.fire({
        icon: 'success',
        title: 'Berhasil Disimpan',
        text: 'Aturan jam presensi berhasil diperbarui.',
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Gagal menyimpan master_jam_presensi:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Terjadi kesalahan saat menyimpan aturan jam.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSavingJam(false);
    }
  };

  const handleSetActive = async (item) => {
    setBusyRowId(item.id);
    try {
      const { error: resetErr } = await supabase
        .from('master_jam_presensi')
        .update({ is_active: false })
        .neq('id', 0);
      if (resetErr) throw resetErr;

      const { error } = await supabase
        .from('master_jam_presensi')
        .update({ is_active: true })
        .eq('id', item.id);
      if (error) throw error;

      await loadAllData(true);
      Swal.fire({
        icon: 'success',
        title: 'Jadwal Diaktifkan',
        text: `"${item.tipe_hari}" sekarang berlaku sebagai jadwal presensi siswa.`,
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Gagal mengaktifkan jadwal:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mengaktifkan',
        text: err?.message || 'Gagal mengganti jadwal aktif.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDeleteJam = async (item) => {
    const confirm = await Swal.fire({
      title: 'Hapus Aturan Jam?',
      text: `Aturan "${item.tipe_hari}" akan dihapus secara permanen.`,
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
      const { error } = await supabase.from('master_jam_presensi').delete().eq('id', item.id);
      if (error) throw error;
      await loadAllData(true);
      Swal.fire({
        icon: 'success',
        title: 'Terhapus',
        text: 'Aturan jam presensi berhasil dihapus.',
        timer: 1400,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Gagal menghapus aturan jam:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menghapus',
        text: err?.message || 'Tidak dapat menghapus data.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  // --- Handler Pengaturan Hari Berangkat & Hari Libur ---
  const handleToggleHariAktif = (dayKey, aktif) => {
    setPengaturanHari((prev) => ({
      ...prev,
      jadwal_hari_kerja: {
        ...prev.jadwal_hari_kerja,
        [dayKey]: {
          ...prev.jadwal_hari_kerja[dayKey],
          aktif,
        },
      },
    }));
  };

  const handleChangeJamPulangKhusus = (dayKey, value) => {
    setPengaturanHari((prev) => ({
      ...prev,
      jadwal_hari_kerja: {
        ...prev.jadwal_hari_kerja,
        [dayKey]: {
          ...prev.jadwal_hari_kerja[dayKey],
          jam_pulang_khusus: value ? value.slice(0, 5) : '',
        },
      },
    }));
  };

  const handleAddHariLibur = (e) => {
    e.preventDefault();
    if (!liburStart) {
      Swal.fire({
        icon: 'warning',
        title: 'Pilih Tanggal',
        text: 'Tanggal mulai hari libur wajib diisi.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    const endDate = liburEnd || liburStart;
    if (endDate < liburStart) {
      Swal.fire({
        icon: 'warning',
        title: 'Rentang Tanggal Tidak Valid',
        text: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    const expanded = expandTanggalRange(liburStart, endDate);
    if (expanded.length === 0) return;

    const keterangan = liburKet.trim() || 'Hari Libur Sekolah';
    setPengaturanHari((prev) => {
      const merged = new Map(prev.hari_libur.map((h) => [h.tanggal, h]));
      expanded.forEach((tgl) => {
        merged.set(tgl, { tanggal: tgl, keterangan });
      });
      return normalizePengaturanHari({
        ...prev,
        hari_libur: Array.from(merged.values()),
      });
    });

    setLiburStart('');
    setLiburEnd('');
    setLiburKet('');
  };

  const handleRemoveHariLibur = (tanggal) => {
    setPengaturanHari((prev) => ({
      ...prev,
      hari_libur: prev.hari_libur.filter((h) => h.tanggal !== tanggal),
    }));
  };

  const handleResetUnsavedHari = () => {
    setPengaturanHari(normalizePengaturanHari(JSON.parse(savedSnapshot)));
  };

  const handleSavePengaturanHari = async () => {
    setIsSavingHari(true);
    try {
      const normalized = normalizePengaturanHari(pengaturanHari);
      const { error } = await supabase.from('pengaturan_hari_presensi').upsert(
        {
          id: 1,
          jadwal_hari_kerja: normalized.jadwal_hari_kerja,
          hari_libur: normalized.hari_libur,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

      if (error) {
        if (isTableMissingError(error)) {
          setHariTableMissing(true);
          Swal.fire({
            icon: 'warning',
            title: 'Tabel Pengaturan Belum Dibuat',
            html: 'Jalankan file <code>Backend/setup_pengaturan_hari_presensi.sql</code> di SQL Editor Supabase terlebih dahulu agar perubahan dapat disimpan.',
            confirmButtonColor: '#1E257F',
          });
          return;
        }
        throw error;
      }

      setPengaturanHari(normalized);
      setSavedSnapshot(JSON.stringify(normalized));
      setHariTableMissing(false);
      Swal.fire({
        icon: 'success',
        title: 'Pengaturan Disimpan',
        text: 'Jadwal hari berangkat dan daftar hari libur presensi siswa berhasil diperbarui.',
        timer: 1700,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Gagal menyimpan pengaturan_hari_presensi:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Terjadi kesalahan saat menyimpan pengaturan hari libur.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSavingHari(false);
    }
  };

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
              <Clock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Master Jam &amp; Hari Presensi
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Atur jadwal jam masuk/pulang, hari berangkat mingguan, dan daftar hari libur siswa.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadAllData(true)}
              disabled={isRefreshing || isLoading}
              aria-busy={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition disabled:opacity-60"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Memuat...' : 'Muat Ulang'}</span>
            </button>

            {activeTab === 'jam' ? (
              <button
                type="button"
                onClick={handleOpenAdd}
                disabled={tableMissing}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Tambah Aturan Jam</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSavePengaturanHari}
                disabled={isSavingHari}
                aria-busy={isSavingHari}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
              >
                {isSavingHari ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isSavingHari ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="space-y-6 pb-8">
        {/* Ringkasan KPI Seragam Putih (Standar 4C & Golden Ratio) */}
        <section
          aria-label="Ringkasan pengaturan presensi"
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Aturan Jam Aktif
            </p>
            {isLoading ? (
              <div className="mt-2 space-y-2 animate-pulse">
                <div className="h-7 w-40 bg-gray-200 rounded-lg" />
                <div className="h-4 w-32 bg-gray-200 rounded-md" />
              </div>
            ) : (
              <>
                <p className="mt-1.5 text-lg sm:text-xl font-extrabold text-primary truncate">
                  {activePreset ? activePreset.tipe_hari : 'Belum diatur'}
                </p>
                <p className="mt-1 text-xs text-gray-600 tabular-nums">
                  {activePreset
                    ? `Masuk ${(activePreset.jam_masuk || '07:00').slice(0, 5)} WIB • Pulang ${(activePreset.jam_pulang || '13:00').slice(0, 5)} WIB`
                    : 'Tambahkan minimal 1 aturan jam.'}
                </p>
              </>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Hari Berangkat Mingguan
            </p>
            {isLoading ? (
              <div className="mt-2 space-y-2 animate-pulse">
                <div className="h-7 w-28 bg-gray-200 rounded-lg" />
                <div className="h-4 w-44 bg-gray-200 rounded-md" />
              </div>
            ) : (
              <>
                <p className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
                  {hariStats.aktifCount} / 7 Hari
                </p>
                <p className="mt-1 text-xs text-gray-600 truncate">
                  {hariStats.liburNames.length > 0
                    ? `Libur: ${hariStats.liburNames.join(', ')}`
                    : 'Semua hari aktif berangkat'}
                  {hariStats.customJamDays.length > 0
                    ? ` • Khusus: ${hariStats.customJamDays.join(', ')}`
                    : ''}
                </p>
              </>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Tanggal Libur Khusus
            </p>
            {isLoading ? (
              <div className="mt-2 space-y-2 animate-pulse">
                <div className="h-7 w-24 bg-gray-200 rounded-lg" />
                <div className="h-4 w-40 bg-gray-200 rounded-md" />
              </div>
            ) : (
              <>
                <p className="mt-1.5 text-2xl font-extrabold text-red-700 tabular-nums">
                  {pengaturanHari.hari_libur.length} Hari
                </p>
                <p className="mt-1 text-xs text-gray-600 truncate">
                  {pengaturanHari.hari_libur.length > 0
                    ? 'Otomatis merah di Excel & memblokir presensi'
                    : 'Belum ada tanggal merah khusus terdaftar'}
                </p>
              </>
            )}
          </div>
        </section>

        {/* Tab Bar Aksesibel (modern-web-guidance: tabs) */}
        <div className="rounded-2xl bg-white border border-gray-200 shadow-sm overflow-clip">
          <div
            role="tablist"
            aria-label="Kategori pengaturan presensi siswa"
            {...{ focusgroup: 'tablist nomemory' }}
            className="flex overflow-x-auto border-b border-gray-200 px-3 sm:px-5 bg-white"
          >
            <button
              ref={(el) => {
                tabRefs.current[0] = el;
              }}
              id="tab-jam"
              type="button"
              role="tab"
              aria-selected={activeTab === 'jam'}
              tabIndex={activeTab === 'jam' ? 0 : -1}
              {...(activeTab === 'jam' ? { focusgroupstart: '' } : {})}
              onClick={() => setActiveTab('jam')}
              onKeyDown={(e) => handleTabKeyDown(e, 0)}
              className="smp-tab relative flex-none inline-flex items-center gap-2 px-4 py-3.5 text-xs sm:text-sm font-bold text-gray-600 hover:text-primary whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
            >
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Aturan Jam Masuk &amp; Pulang</span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-primaryContainer text-primary tabular-nums">
                {data.length}
              </span>
            </button>

            <button
              ref={(el) => {
                tabRefs.current[1] = el;
              }}
              id="tab-hari"
              type="button"
              role="tab"
              aria-selected={activeTab === 'hari'}
              tabIndex={activeTab === 'hari' ? 0 : -1}
              {...(activeTab === 'hari' ? { focusgroupstart: '' } : {})}
              onClick={() => setActiveTab('hari')}
              onKeyDown={(e) => handleTabKeyDown(e, 1)}
              className="smp-tab relative flex-none inline-flex items-center gap-2 px-4 py-3.5 text-xs sm:text-sm font-bold text-gray-600 hover:text-primary whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
            >
              <CalendarDays className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Hari Berangkat &amp; Hari Libur</span>
              {isHariDirty && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                  Belum Disimpan
                </span>
              )}
            </button>
          </div>

          {/* ================= TAB 1: ATURAN JAM MASUK & PULANG ================= */}
          <div role="tabpanel" aria-labelledby="tab-jam" hidden={activeTab !== 'jam'}>
            <div className={`p-4 sm:p-6 space-y-4 ${isRefreshing ? 'opacity-60 pointer-events-none' : ''}`}>
              {tableMissing && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3"
                >
                  <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs sm:text-sm text-amber-900">
                    <p className="font-bold">Tabel Database Master Jam Belum Tersedia</p>
                    <p className="mt-1 leading-relaxed">
                      Silakan jalankan skrip{' '}
                      <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono font-bold text-amber-950">
                        Backend/setup_master_jam_presensi.sql
                      </code>{' '}
                      di SQL Editor Supabase {getSapaanPegawai()}.
                    </p>
                  </div>
                </div>
              )}

              {isLoading ? (
                <div className="space-y-3 animate-pulse" role="status" aria-live="polite">
                  <span className="sr-only">Memuat data aturan jam presensi...</span>
                  <div className="h-11 bg-gray-200 rounded-xl" />
                  <div className="h-14 bg-gray-100 rounded-xl" />
                  <div className="h-14 bg-gray-100 rounded-xl" />
                  <div className="h-14 bg-gray-100 rounded-xl" />
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 overflow-clip bg-white">
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby="tabel-master-jam-caption"
                    className="overflow-x-auto lg:overflow-visible focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <table className="w-full border-separate border-spacing-0 text-left">
                      <caption id="tabel-master-jam-caption" className="sr-only">
                        Daftar aturan jam masuk dan pulang presensi siswa
                      </caption>
                      <thead className="sticky-page-thead bg-primary text-white">
                        <tr>
                          <th
                            scope="col"
                            className="px-3 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40 w-14"
                          >
                            No
                          </th>
                          <th
                            scope="col"
                            className="px-4 py-3 text-left text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40"
                          >
                            Tipe Hari &amp; Keterangan
                          </th>
                          <th
                            scope="col"
                            className="px-3 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40"
                          >
                            Jam Masuk
                          </th>
                          <th
                            scope="col"
                            className="px-3 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40"
                          >
                            Jam Pulang
                          </th>
                          <th
                            scope="col"
                            className="px-3 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40"
                          >
                            Status
                          </th>
                          <th
                            scope="col"
                            className="px-4 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b border-indigo-900/40"
                          >
                            Aksi
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {data.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-12 text-center">
                              <Clock className="w-10 h-10 text-gray-300 mx-auto mb-2" aria-hidden="true" />
                              <p className="text-sm font-bold text-gray-700">
                                Belum Ada Aturan Jam Presensi
                              </p>
                              <p className="text-xs text-gray-500 mt-1">
                                Klik tombol &ldquo;Tambah Aturan Jam&rdquo; untuk menambahkan jadwal baru.
                              </p>
                            </td>
                          </tr>
                        ) : (
                          data.map((item, idx) => {
                            const isBusy = busyRowId === item.id;
                            return (
                              <tr
                                key={item.id}
                                className={`transition-colors ${
                                  item.is_active
                                    ? 'bg-secondaryContainer/45 hover:bg-secondaryContainer/70'
                                    : idx % 2 === 1
                                      ? 'bg-slate-50/70 hover:bg-gray-50'
                                      : 'bg-white hover:bg-gray-50'
                                }`}
                              >
                                <td className="px-3 py-3.5 text-center text-xs font-bold text-gray-600 tabular-nums border-b border-gray-100">
                                  {idx + 1}
                                </td>
                                <th
                                  scope="row"
                                  className="px-4 py-3.5 text-left font-normal border-b border-gray-100"
                                >
                                  <div className="font-bold text-sm text-gray-900">{item.tipe_hari}</div>
                                  <div className="text-xs text-gray-600 mt-0.5">
                                    {item.keterangan || 'Tanpa keterangan tambahan'}
                                  </div>
                                </th>
                                <td className="px-3 py-3.5 text-center border-b border-gray-100">
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-primaryContainer text-primary font-mono text-xs font-bold tabular-nums">
                                    {(item.jam_masuk || '07:00').slice(0, 5)} WIB
                                  </span>
                                </td>
                                <td className="px-3 py-3.5 text-center border-b border-gray-100">
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-mono text-xs font-bold tabular-nums">
                                    {(item.jam_pulang || '13:00').slice(0, 5)} WIB
                                  </span>
                                </td>
                                <td className="px-3 py-3.5 text-center border-b border-gray-100">
                                  {item.is_active ? (
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondaryContainer text-emerald-800 border border-emerald-200 text-xs font-bold">
                                      <CheckCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Aktif</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-3 py-1 rounded-full bg-gray-100 text-gray-600 text-xs font-semibold">
                                      Nonaktif
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 text-center border-b border-gray-100">
                                  <div className="inline-flex items-center justify-center gap-1.5">
                                    {!item.is_active && (
                                      <button
                                        type="button"
                                        onClick={() => handleSetActive(item)}
                                        disabled={isBusy}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition disabled:opacity-50"
                                      >
                                        {isBusy ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                        ) : (
                                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                        )}
                                        <span>Aktifkan</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEdit(item)}
                                      disabled={isBusy}
                                      aria-label={`Edit aturan ${item.tipe_hari}`}
                                      title="Edit aturan jam"
                                      className="p-2 rounded-lg text-primary hover:bg-primaryContainer transition disabled:opacity-50"
                                    >
                                      <Edit className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteJam(item)}
                                      disabled={isBusy}
                                      aria-label={`Hapus aturan ${item.tipe_hari}`}
                                      title="Hapus aturan jam"
                                      className="p-2 rounded-lg text-red-700 hover:bg-red-50 transition disabled:opacity-50"
                                    >
                                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <p className="text-xs text-gray-600">
                Catatan: Jam pulang bawaan di atas akan otomatis ditimpa oleh{' '}
                <strong className="text-gray-800">Jam Pulang Khusus</strong> per hari (misalnya hari
                Jumat 10:40) yang diatur pada tab <strong className="text-primary">Hari Berangkat &amp; Hari Libur</strong>.
              </p>
            </div>
          </div>

          {/* ================= TAB 2: HARI BERANGKAT & HARI LIBUR ================= */}
          <div role="tabpanel" aria-labelledby="tab-hari" hidden={activeTab !== 'hari'}>
            <div className={`p-4 sm:p-6 space-y-6 ${isRefreshing ? 'opacity-60 pointer-events-none' : ''}`}>
              {hariTableMissing && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3"
                >
                  <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs sm:text-sm text-amber-900">
                    <p className="font-bold">Tabel Pengaturan Hari Libur Belum Dibuat di Supabase</p>
                    <p className="mt-1 leading-relaxed">
                      Aplikasi sementara memakai pengaturan bawaan (Senin–Sabtu berangkat, Jumat pulang
                      10:40, Minggu libur). Jalankan skrip{' '}
                      <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono font-bold text-amber-950">
                        Backend/setup_pengaturan_hari_presensi.sql
                      </code>{' '}
                      di SQL Editor Supabase agar perubahan dapat disimpan permanen.
                    </p>
                  </div>
                </div>
              )}

              {/* Bagian 1: Hari Berangkat Mingguan (Senin-Minggu) */}
              <section aria-labelledby="heading-hari-berangkat" className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <CalendarDays className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 id="heading-hari-berangkat" className="text-base font-bold text-gray-900">
                        Hari Berangkat Mingguan &amp; Jam Pulang Khusus
                      </h3>
                      <p className="text-xs text-gray-600 mt-0.5">
                        Hari berstatus <strong>Libur</strong> otomatis berwarna merah di rekap Excel dan
                        memblokir presensi siswa.
                      </p>
                    </div>
                  </div>
                </div>

                {isLoading ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 animate-pulse">
                    {Array.from({ length: 7 }).map((_, i) => (
                      <div key={i} className="h-32 rounded-xl bg-gray-100" />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {HARI_KERJA_ORDER.map((hari) => {
                      const cfg = pengaturanHari.jadwal_hari_kerja[hari.key];
                      const aktif = Boolean(cfg?.aktif);
                      const switchId = `hari-aktif-${hari.key}`;
                      const timeId = `jam-pulang-khusus-${hari.key}`;

                      return (
                        <div
                          key={hari.key}
                          className={`rounded-xl border p-4 transition-colors ${
                            aktif
                              ? 'border-gray-200 bg-white'
                              : 'border-red-200 bg-red-50/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm font-bold text-gray-900">{hari.label}</span>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  aktif
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-red-100 text-red-800 border border-red-200'
                                }`}
                              >
                                {aktif ? 'Berangkat' : 'Libur'}
                              </span>
                            </div>

                            <label
                              htmlFor={switchId}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 select-none"
                            >
                              <input
                                id={switchId}
                                name={switchId}
                                type="checkbox"
                                role="switch"
                                aria-checked={aktif}
                                aria-label={`Status berangkat hari ${hari.label}`}
                                {...{ switch: '' }}
                                checked={aktif}
                                onChange={(e) => handleToggleHariAktif(hari.key, e.target.checked)}
                                className="smp-switch-input h-4 w-4 rounded"
                              />
                            </label>
                          </div>

                          <div className="mt-3.5">
                            <div className="flex items-center justify-between mb-1">
                              <label
                                htmlFor={timeId}
                                className="text-[11px] font-semibold text-gray-600"
                              >
                                Jam Pulang Khusus
                              </label>
                              {aktif && cfg?.jam_pulang_khusus && (
                                <button
                                  type="button"
                                  onClick={() => handleChangeJamPulangKhusus(hari.key, '')}
                                  className="text-[11px] font-semibold text-primary hover:underline"
                                >
                                  Ikut Preset
                                </button>
                              )}
                            </div>
                            <input
                              id={timeId}
                              name={timeId}
                              type="time"
                              disabled={!aktif}
                              value={cfg?.jam_pulang_khusus || ''}
                              onChange={(e) => handleChangeJamPulangKhusus(hari.key, e.target.value)}
                              className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-bold text-gray-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
                            />
                            <p className="mt-1 text-[11px] text-gray-500">
                              {!aktif
                                ? 'Hari libur mingguan (merah di Excel)'
                                : cfg?.jam_pulang_khusus
                                  ? `Berlaku pulang ${cfg.jam_pulang_khusus} WIB`
                                  : `Ikut preset aktif (${(activePreset?.jam_pulang || '13:00').slice(0, 5)} WIB)`}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <hr className="border-gray-200" />

              {/* Bagian 2: Daftar Tanggal Merah / Hari Libur Khusus */}
              <section aria-labelledby="heading-hari-libur" className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                    <CalendarOff className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 id="heading-hari-libur" className="text-base font-bold text-gray-900">
                      Daftar Tanggal Libur Khusus / Tanggal Merah
                    </h3>
                    <p className="text-xs text-gray-600 mt-0.5">
                      Tambahkan 1 tanggal atau rentang tanggal sekaligus (misalnya Libur Semester atau
                      Hari Raya). Kolom tanggal ini akan berwarna merah di ekspor Excel.
                    </p>
                  </div>
                </div>

                {/* Form Tambah Tanggal Libur */}
                <form
                  onSubmit={handleAddHariLibur}
                  aria-labelledby="heading-hari-libur"
                  className="rounded-xl border border-gray-200 bg-bgSoft p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                    <div className="lg:col-span-3">
                      <label
                        htmlFor="libur-start"
                        className="block text-xs font-bold text-gray-700 mb-1.5"
                      >
                        Tanggal Mulai <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="libur-start"
                        name="libur_start"
                        type="date"
                        required
                        value={liburStart}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLiburStart(val);
                          if (liburEnd && val && liburEnd < val) setLiburEnd(val);
                        }}
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>

                    <div className="lg:col-span-3">
                      <label
                        htmlFor="libur-end"
                        className="block text-xs font-bold text-gray-700 mb-1.5"
                      >
                        Sampai Tanggal <span className="font-normal text-gray-500">(Opsional)</span>
                      </label>
                      <input
                        id="libur-end"
                        name="libur_end"
                        type="date"
                        min={liburStart || undefined}
                        value={liburEnd}
                        onChange={(e) => setLiburEnd(e.target.value)}
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-4">
                      <label
                        htmlFor="libur-ket"
                        className="block text-xs font-bold text-gray-700 mb-1.5"
                      >
                        Keterangan Hari Libur
                      </label>
                      <input
                        id="libur-ket"
                        name="libur_keterangan"
                        type="text"
                        value={liburKet}
                        onChange={(e) => setLiburKet(e.target.value)}
                        placeholder="Contoh: Libur Semester Ganjil / Idul Fitri"
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-2">
                      <button
                        type="submit"
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold transition"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        <span>Tambah</span>
                      </button>
                    </div>
                  </div>

                  {previewRangeCount > 1 && (
                    <p className="text-xs font-medium text-primary">
                      Rentang dipilih: <strong>{previewRangeCount} hari</strong> ({formatTanggalIndoLabel(liburStart)} s.d. {formatTanggalIndoLabel(liburEnd)}) akan ditambahkan sekaligus.
                    </p>
                  )}
                </form>

                {/* Filter & Daftar Tanggal Merah */}
                {pengaturanHari.hari_libur.length > 0 && (
                  <search className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
                    <div className="relative flex-1 max-w-md">
                      <Search
                        className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <label htmlFor="cari-hari-libur" className="sr-only">
                        Cari tanggal atau keterangan hari libur
                      </label>
                      <input
                        id="cari-hari-libur"
                        type="search"
                        value={liburSearch}
                        onChange={(e) => setLiburSearch(e.target.value)}
                        placeholder="Cari tanggal atau keterangan libur..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <label htmlFor="filter-tahun-libur" className="text-xs font-semibold text-gray-600">
                        Tahun:
                      </label>
                      <select
                        id="filter-tahun-libur"
                        value={liburFilterTahun}
                        onChange={(e) => setLiburFilterTahun(e.target.value)}
                        className="rounded-xl border border-gray-200 bg-gray-50 focus:bg-white px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary"
                      >
                        <option value="semua">Semua ({pengaturanHari.hari_libur.length})</option>
                        {liburYears.map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                      </select>
                    </div>
                  </search>
                )}

                {groupedHariLibur.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-gray-300 bg-bgSoft/70 py-10 px-4 text-center">
                    <CalendarOff className="w-9 h-9 text-gray-300 mx-auto mb-2" aria-hidden="true" />
                    <p className="text-sm font-bold text-gray-700">
                      {pengaturanHari.hari_libur.length === 0
                        ? 'Belum Ada Tanggal Libur Khusus'
                        : 'Tidak Ada Tanggal Libur yang Cocok'}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {pengaturanHari.hari_libur.length === 0
                        ? 'Tambahkan tanggal merah atau libur semester melalui formulir di atas.'
                        : 'Coba ubah kata kunci pencarian atau filter tahun.'}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-gray-200 bg-white overflow-hidden divide-y divide-gray-200">
                    {groupedHariLibur.map((group) => (
                      <div key={group.key}>
                        <div className="px-4 py-2 bg-bgSoft flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-primary">
                            {group.label}
                          </span>
                          <span className="text-[11px] font-semibold text-gray-600">
                            {group.items.length} hari libur
                          </span>
                        </div>
                        <ul className="divide-y divide-gray-100">
                          {group.items.map((hl) => (
                            <li
                              key={hl.tanggal}
                              className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-gray-50/70 transition-colors"
                            >
                              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-red-50 text-red-700 border border-red-200 text-xs font-bold tabular-nums shrink-0">
                                  {formatTanggalIndoLabel(hl.tanggal)}
                                </span>
                                <span className="text-xs sm:text-sm font-medium text-gray-800 truncate">
                                  {hl.keterangan}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveHariLibur(hl.tanggal)}
                                aria-label={`Hapus hari libur ${hl.tanggal} ${hl.keterangan}`}
                                title="Hapus tanggal libur"
                                className="p-2 rounded-lg text-red-700 hover:bg-red-50 transition shrink-0"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}

                {/* Bar Simpan Perubahan */}
                <div className="pt-4 border-t border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div role="status" aria-live="polite" className="text-xs text-gray-600">
                    {isHariDirty ? (
                      <span className="font-semibold text-amber-800">
                        Ada perubahan belum disimpan. Klik &ldquo;Simpan Pengaturan&rdquo; untuk menerapkan ke
                        Presensi Siswa &amp; Ekspor Excel.
                      </span>
                    ) : (
                      <span>Seluruh pengaturan hari berangkat &amp; hari libur sudah tersinkronisasi.</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    {isHariDirty && (
                      <button
                        type="button"
                        onClick={handleResetUnsavedHari}
                        disabled={isSavingHari}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 transition disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Batalkan</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSavePengaturanHari}
                      disabled={isSavingHari}
                      aria-busy={isSavingHari}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
                    >
                      {isSavingHari ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{isSavingHari ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>

      {/* Native <dialog> Modal Tambah / Edit Aturan Jam (modern-web-guidance: dialog) */}
      <dialog
        ref={dialogRef}
        aria-labelledby="jam-modal-title"
        onCancel={(e) => {
          if (isSavingJam) {
            e.preventDefault();
            return;
          }
          setIsModalOpen(false);
        }}
        onClose={() => {
          if (isModalOpen && !isSavingJam) setIsModalOpen(false);
        }}
        onPointerDown={(e) => {
          pressedOutsideRef.current = isPointerOutsideDialog(e);
        }}
        onPointerUp={(e) => {
          if (!isSavingJam && pressedOutsideRef.current && isPointerOutsideDialog(e)) {
            setIsModalOpen(false);
          }
          pressedOutsideRef.current = false;
        }}
        className="p-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-gray-200 bg-white shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-bgSoft">
          <h1 id="jam-modal-title" className="text-base font-bold text-primary">
            {selectedItem ? 'Edit Aturan Jam Presensi' : 'Tambah Aturan Jam Presensi'}
          </h1>
          <button
            type="button"
            onClick={handleRequestCloseModal}
            disabled={isSavingJam}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-200/70 transition disabled:opacity-40"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSaveJam} className="p-5 space-y-4">
          <div>
            <label htmlFor="jam-tipe-hari" className="block text-xs font-bold text-gray-700 mb-1.5">
              Nama Tipe Hari / Jadwal <span className="text-red-600">*</span>
            </label>
            <input
              id="jam-tipe-hari"
              name="tipe_hari"
              type="text"
              required
              autoFocus
              disabled={isSavingJam}
              placeholder="Contoh: Hari Reguler, Bulan Ramadhan, Ujian"
              value={formData.tipe_hari}
              onChange={(e) => setFormData({ ...formData, tipe_hari: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
            />
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="jam-masuk" className="block text-xs font-bold text-gray-700 mb-1.5">
                Jam Masuk (WIB) <span className="text-red-600">*</span>
              </label>
              <input
                id="jam-masuk"
                name="jam_masuk"
                type="time"
                required
                disabled={isSavingJam}
                value={formData.jam_masuk}
                onChange={(e) => setFormData({ ...formData, jam_masuk: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
              />
            </div>

            <div>
              <label htmlFor="jam-pulang" className="block text-xs font-bold text-gray-700 mb-1.5">
                Jam Pulang (WIB) <span className="text-red-600">*</span>
              </label>
              <input
                id="jam-pulang"
                name="jam_pulang"
                type="time"
                required
                disabled={isSavingJam}
                value={formData.jam_pulang}
                onChange={(e) => setFormData({ ...formData, jam_pulang: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label htmlFor="jam-keterangan" className="block text-xs font-bold text-gray-700 mb-1.5">
              Keterangan Singkat
            </label>
            <textarea
              id="jam-keterangan"
              name="keterangan"
              rows={2}
              disabled={isSavingJam}
              placeholder="Catatan operasional jadwal ini..."
              value={formData.keterangan}
              onChange={(e) => setFormData({ ...formData, keterangan: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
            />
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-gray-200 bg-bgSoft p-3">
            <input
              id="jam-is-active"
              name="is_active"
              type="checkbox"
              disabled={isSavingJam}
              checked={formData.is_active}
              onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
              className="smp-switch-input mt-0.5 h-4 w-4 rounded"
            />
            <label htmlFor="jam-is-active" className="text-xs font-semibold text-gray-800 leading-relaxed">
              Jadikan aturan jadwal aktif utama (otomatis menonaktifkan jadwal lainnya)
            </label>
          </div>

          <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleRequestCloseModal}
              disabled={isSavingJam}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition disabled:opacity-40"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSavingJam}
              aria-busy={isSavingJam}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
            >
              {isSavingJam ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isSavingJam ? 'Menyimpan...' : 'Simpan Jadwal'}</span>
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
