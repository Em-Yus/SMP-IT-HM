import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import {
  BookOpen,
  Plus,
  RefreshCw,
  Trash2,
  Edit,
  Users,
  Printer,
  Search,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import Swal from 'sweetalert2';
import KelasMengajiFormModal from '../components/KelasMengajiFormModal';
import AnggotaKelasMengajiModal from '../components/AnggotaKelasMengajiModal';
import KopSurat from '../components/KopSurat';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { getOperationalDate } from '../utils/dateUtils';

function getActiveTahunPelajaran() {
  const now = getOperationalDate();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 6 ? y : y - 1;
  return `${startYear}/${startYear + 1}`;
}

function formatJkShort(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.startsWith('l')) return 'L';
  if (s.startsWith('p')) return 'P';
  return '-';
}

export default function KelasMengaji() {
  const stickyHeaderRef = useStickyPageHeader();
  const navigate = useNavigate();

  const [dataKelas, setDataKelas] = useState([]);
  const [activeSiswaSummary, setActiveSiswaSummary] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterTingkat, setFilterTingkat] = useState('semua');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAnggotaModalOpen, setIsAnggotaModalOpen] = useState(false);
  const [selectedKelas, setSelectedKelas] = useState(null);
  const [busyDeleteId, setBusyDeleteId] = useState(null);

  const [printData, setPrintData] = useState(null);
  const [isPrinting, setIsPrinting] = useState(false);

  const tahunPelajaranAktif = useMemo(() => getActiveTahunPelajaran(), []);

  const fetchData = async (silent = false) => {
    if (silent) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const [kelasRes, siswaRes] = await Promise.all([
        supabase
          .from('data_kelas_mengaji')
          .select('*, data_ruang(nama_ruang)')
          .order('nama_kelas', { ascending: true }),
        supabase
          .from('data_siswa')
          .select('id, kelas_mengaji')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa'),
      ]);

      if (kelasRes.error) throw kelasRes.error;
      setDataKelas(kelasRes.data || []);

      if (!siswaRes.error && Array.isArray(siswaRes.data)) {
        setActiveSiswaSummary(siswaRes.data);
      }
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal mengambil data kelas mengaji.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, []);

  const memberCountByKelas = useMemo(() => {
    const map = new Map();
    activeSiswaSummary.forEach((s) => {
      const key = String(s.kelas_mengaji || '').trim();
      if (!key) return;
      map.set(key, (map.get(key) || 0) + 1);
    });
    return map;
  }, [activeSiswaSummary]);

  const kpiStats = useMemo(() => {
    const assigned = activeSiswaSummary.filter((s) => Boolean(String(s.kelas_mengaji || '').trim())).length;
    const unassigned = Math.max(0, activeSiswaSummary.length - assigned);
    const pengajarSet = new Set(
      dataKelas.map((k) => String(k.guru_pengajar || '').trim()).filter(Boolean)
    );
    return {
      totalKelas: dataKelas.length,
      totalPengajar: pengajarSet.size,
      assigned,
      unassigned,
      totalAktif: activeSiswaSummary.length,
    };
  }, [dataKelas, activeSiswaSummary]);

  const tingkatOptions = useMemo(() => {
    const vals = new Set(
      dataKelas
        .map((k) => k.tingkat)
        .filter((t) => t !== null && t !== undefined && String(t) !== '')
        .map(String)
    );
    return Array.from(vals).sort((a, b) => Number(a) - Number(b));
  }, [dataKelas]);

  const filteredKelas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataKelas.filter((item) => {
      if (filterTingkat !== 'semua' && String(item.tingkat ?? '') !== filterTingkat) {
        return false;
      }
      if (!q) return true;
      return (
        String(item.nama_kelas || '').toLowerCase().includes(q) ||
        String(item.guru_pengajar || '').toLowerCase().includes(q) ||
        String(item.data_ruang?.nama_ruang || '').toLowerCase().includes(q)
      );
    });
  }, [dataKelas, searchQuery, filterTingkat]);

  const hasActiveFilter = Boolean(searchQuery.trim() || filterTingkat !== 'semua');

  const handleAdd = () => {
    setSelectedKelas(null);
    setIsModalOpen(true);
  };

  const handleEdit = (kelas) => {
    setSelectedKelas(kelas);
    setIsModalOpen(true);
  };

  const handleAnggota = (kelas) => {
    setSelectedKelas(kelas);
    setIsAnggotaModalOpen(true);
  };

  const handleDelete = async (item) => {
    if (!item?.nama_kelas) {
      Swal.fire({ icon: 'error', title: 'Error', text: 'Data kelas tidak valid.', confirmButtonColor: '#1E257F' });
      return;
    }

    const memberCount = memberCountByKelas.get(item.nama_kelas) || 0;
    const warningText =
      memberCount > 0
        ? `${getSapaanPegawai()} yakin ingin menghapus kelas ${item.nama_kelas}? Saat ini terdapat ${memberCount} santri aktif pada kelompok ini.`
        : `${getSapaanPegawai()} yakin ingin menghapus kelas ${item.nama_kelas}?`;

    const result = await Swal.fire({
      title: 'Hapus Kelas Mengaji?',
      text: warningText,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#DC2626',
      cancelButtonColor: '#64748B',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
    });
    if (!result.isConfirmed) return;

    setBusyDeleteId(item.id);
    try {
      let query = supabase.from('data_kelas_mengaji').delete();
      if (item.id) query = query.eq('id', item.id);
      else query = query.eq('nama_kelas', item.nama_kelas);

      const { data, error } = await query.select();
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('Izin akses ditolak oleh RLS Supabase. Data tidak terhapus.');
      }

      Swal.fire({
        icon: 'success',
        title: 'Terhapus',
        text: 'Kelas mengaji berhasil dihapus.',
        timer: 1400,
        showConfirmButton: false,
      });
      fetchData(true);
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menghapus',
        text: `Pastikan kelas ini tidak sedang digunakan oleh data siswa. Detail: ${err?.message || err}`,
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setBusyDeleteId(null);
    }
  };

  const triggerPrintWithCleanup = () => {
    const done = () => {
      setIsPrinting(false);
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    setTimeout(() => {
      window.print();
      setTimeout(done, 800);
    }, 250);
  };

  const handlePrint = async (kelas) => {
    setIsPrinting(true);
    try {
      const [lembagaRes, siswaRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase
          .from('data_siswa')
          .select('nama, nipd, nisn, jenis_kelamin')
          .eq('kelas_mengaji', kelas.nama_kelas)
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
      ]);

      if (siswaRes.error) throw siswaRes.error;

      setPrintData([
        {
          kelas,
          lembaga: lembagaRes.data || {},
          siswa: siswaRes.data || [],
        },
      ]);
      triggerPrintWithCleanup();
    } catch (err) {
      console.error(err);
      setIsPrinting(false);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mencetak',
        text: 'Gagal memuat data untuk dicetak.',
        confirmButtonColor: '#1E257F',
      });
    }
  };

  const handlePrintAll = async () => {
    if (dataKelas.length === 0) {
      Swal.fire({
        icon: 'info',
        title: 'Informasi',
        text: 'Tidak ada kelas mengaji untuk dicetak.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    setIsPrinting(true);
    try {
      const [lembagaRes, siswaRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase
          .from('data_siswa')
          .select('nama, nipd, nisn, jenis_kelamin, kelas_mengaji')
          .not('kelas_mengaji', 'is', null)
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
      ]);

      if (siswaRes.error) throw siswaRes.error;

      const allSiswa = siswaRes.data || [];
      setPrintData(
        dataKelas.map((kelas) => ({
          kelas,
          lembaga: lembagaRes.data || {},
          siswa: allSiswa.filter((s) => s.kelas_mengaji === kelas.nama_kelas),
        }))
      );
      triggerPrintWithCleanup();
    } catch (err) {
      console.error(err);
      setIsPrinting(false);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mencetak',
        text: 'Gagal memuat data untuk dicetak secara kolektif.',
        confirmButtonColor: '#1E257F',
      });
    }
  };

  return (
    <div className="min-h-full bg-bgSoft">
      {/* Container Layar Utama (disembunyikan saat cetak) */}
      <div className="print:hidden">
        {/* Sticky Page Header (Standar 4B) */}
        <header
          ref={stickyHeaderRef}
          className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
        >
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                  Kelas Mengaji
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                  Kelola kelompok belajar mengaji, guru pengajar, dan penempatan santri aktif.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => fetchData(true)}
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

              <button
                type="button"
                onClick={() => navigate('/kelas-mengaji/cetak-presensi')}
                disabled={isLoading || dataKelas.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-primary text-xs font-bold shadow-sm transition disabled:opacity-50"
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>Cetak Buku Presensi</span>
              </button>

              <button
                type="button"
                onClick={handlePrintAll}
                disabled={isPrinting || isLoading || dataKelas.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Cetak Semua</span>
              </button>

              <button
                type="button"
                onClick={handleAdd}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Tambah Kelas</span>
              </button>
            </div>
          </div>
        </header>

        <div className="space-y-6 pb-8">
          {/* 3 KPI Seragam Putih (Standar 4C & Golden Ratio) */}
          <section
            aria-label="Ringkasan kelas mengaji"
            className="grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Kelompok Mengaji
              </p>
              {isLoading ? (
                <div className="mt-2 space-y-2 animate-pulse">
                  <div className="h-7 w-24 bg-gray-200 rounded-lg" />
                  <div className="h-4 w-36 bg-gray-200 rounded-md" />
                </div>
              ) : (
                <>
                  <p className="mt-1.5 text-2xl font-extrabold text-primary tabular-nums">
                    {kpiStats.totalKelas} Kelompok
                  </p>
                  <p className="mt-1 text-xs text-gray-600 tabular-nums">
                    {kpiStats.totalPengajar} guru pengajar terdaftar
                  </p>
                </>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Santri Ditempatkan
              </p>
              {isLoading ? (
                <div className="mt-2 space-y-2 animate-pulse">
                  <div className="h-7 w-24 bg-gray-200 rounded-lg" />
                  <div className="h-4 w-36 bg-gray-200 rounded-md" />
                </div>
              ) : (
                <>
                  <p className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
                    {kpiStats.assigned} Santri
                  </p>
                  <p className="mt-1 text-xs text-gray-600 tabular-nums">
                    Dari {kpiStats.totalAktif} santri aktif
                  </p>
                </>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Belum Ditempatkan
              </p>
              {isLoading ? (
                <div className="mt-2 space-y-2 animate-pulse">
                  <div className="h-7 w-24 bg-gray-200 rounded-lg" />
                  <div className="h-4 w-36 bg-gray-200 rounded-md" />
                </div>
              ) : (
                <>
                  <p
                    className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
                      kpiStats.unassigned > 0 ? 'text-amber-800' : 'text-gray-900'
                    }`}
                  >
                    {kpiStats.unassigned} Santri
                  </p>
                  <p className="mt-1 text-xs text-gray-600">
                    {kpiStats.unassigned > 0
                      ? 'Perlu dimasukkan lewat tombol Anggota'
                      : 'Semua santri aktif sudah memiliki kelompok'}
                  </p>
                </>
              )}
            </div>
          </section>

          {/* Kartu Filter & Pencarian */}
          <search
            aria-label="Cari dan filter kelas mengaji"
            className="rounded-2xl bg-white border border-gray-200 p-4 shadow-sm flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="flex-1 min-w-0">
              <label htmlFor="km-search" className="block text-xs font-bold text-gray-700 mb-1.5">
                Cari Kelas / Pengajar / Ruang
              </label>
              <div className="relative">
                <Search
                  className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="km-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Contoh: Iqro, Ustadz Ahmad, Masjid..."
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-xs sm:text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            <div className="sm:w-44">
              <label htmlFor="km-filter-tingkat" className="block text-xs font-bold text-gray-700 mb-1.5">
                Tingkat
              </label>
              <select
                id="km-filter-tingkat"
                value={filterTingkat}
                onChange={(e) => setFilterTingkat(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-xs sm:text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="semua">Semua Tingkat</option>
                {tingkatOptions.map((t) => (
                  <option key={t} value={t}>
                    Tingkat {t}
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFilterTingkat('semua');
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-primary transition shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </search>

          {/* Tabel Data (Standar 4G: overflow-clip + overflow-x-auto lg:overflow-visible + sticky-page-thead) */}
          <section className="rounded-2xl bg-white border border-gray-200 shadow-sm overflow-clip">
            {isLoading ? (
              <div className="p-5 space-y-3 animate-pulse" role="status" aria-live="polite">
                <span className="sr-only">Memuat data kelas mengaji...</span>
                <div className="h-11 bg-gray-200 rounded-xl" />
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-14 bg-gray-100 rounded-xl" />
                ))}
              </div>
            ) : filteredKelas.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <BookOpen className="w-11 h-11 text-gray-300 mx-auto mb-3" aria-hidden="true" />
                <p className="text-sm sm:text-base font-bold text-gray-800">
                  {dataKelas.length === 0
                    ? 'Belum Ada Kelas Mengaji'
                    : 'Tidak Ada Kelas yang Cocok'}
                </p>
                <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-md mx-auto">
                  {dataKelas.length === 0
                    ? 'Klik tombol "Tambah Kelas" untuk membuat kelompok belajar mengaji baru.'
                    : 'Coba ubah kata kunci pencarian atau pilih tingkat lain.'}
                </p>
                {dataKelas.length === 0 && (
                  <button
                    type="button"
                    onClick={handleAdd}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Tambah Kelas Pertama</span>
                  </button>
                )}
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="tabel-kelas-mengaji-caption"
                className={`overflow-x-auto lg:overflow-visible transition-opacity focus-visible:outline-2 focus-visible:outline-primary ${
                  isRefreshing ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                <table className="w-full text-left border-separate border-spacing-0 whitespace-nowrap">
                  <caption id="tabel-kelas-mengaji-caption" className="sr-only">
                    Daftar kelompok belajar kelas mengaji SMP IT HM
                  </caption>
                  <thead className="sticky-page-thead bg-primary text-white">
                    <tr>
                      <th
                        scope="col"
                        className="px-3 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40 w-14"
                      >
                        No
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-left text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                      >
                        Nama Kelas
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                      >
                        Tingkat
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-left text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                      >
                        Ruang
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-left text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                      >
                        Guru Pengajar
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                      >
                        Santri
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                      >
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredKelas.map((item, idx) => {
                      const count = memberCountByKelas.get(item.nama_kelas) || 0;
                      const isDeleting = busyDeleteId === item.id;
                      return (
                        <tr
                          key={item.id ?? item.nama_kelas}
                          className={`transition-colors ${
                            idx % 2 === 1 ? 'bg-slate-50/70 hover:bg-gray-50' : 'bg-white hover:bg-gray-50'
                          }`}
                        >
                          <td className="px-3 py-3.5 text-center text-xs font-bold text-gray-600 tabular-nums border-b border-gray-100">
                            {idx + 1}
                          </td>
                          <th
                            scope="row"
                            className="px-4 py-3.5 text-left font-bold text-sm text-primary border-b border-gray-100"
                          >
                            {item.nama_kelas}
                          </th>
                          <td className="px-3 py-3.5 text-center text-xs font-semibold text-gray-700 border-b border-gray-100">
                            {item.tingkat ? `Tingkat ${item.tingkat}` : '-'}
                          </td>
                          <td className="px-4 py-3.5 text-xs sm:text-sm text-gray-700 border-b border-gray-100">
                            {item.data_ruang?.nama_ruang || (
                              <span className="text-gray-400 italic">Belum diatur</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs sm:text-sm text-gray-700 border-b border-gray-100">
                            {item.guru_pengajar || (
                              <span className="text-gray-400 italic">Belum diatur</span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-center border-b border-gray-100">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-primaryContainer text-primary text-xs font-bold tabular-nums">
                              {count} Santri
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-center border-b border-gray-100">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleAnggota(item)}
                                disabled={isDeleting}
                                aria-label={`Atur anggota kelas ${item.nama_kelas}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-primaryContainer hover:bg-primary/15 text-primary text-xs font-bold transition disabled:opacity-50"
                              >
                                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Anggota</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEdit(item)}
                                disabled={isDeleting}
                                aria-label={`Edit kelas ${item.nama_kelas}`}
                                title="Edit kelas"
                                className="p-2 rounded-lg text-primary hover:bg-primaryContainer transition disabled:opacity-50"
                              >
                                <Edit className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePrint(item)}
                                disabled={isPrinting || isDeleting}
                                aria-label={`Cetak daftar anggota ${item.nama_kelas}`}
                                title="Cetak daftar anggota"
                                className="p-2 rounded-lg text-emerald-700 hover:bg-emerald-50 transition disabled:opacity-50"
                              >
                                <Printer className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(item)}
                                disabled={isDeleting}
                                aria-label={`Hapus kelas ${item.nama_kelas}`}
                                title="Hapus kelas"
                                className="p-2 rounded-lg text-red-700 hover:bg-red-50 transition disabled:opacity-50"
                              >
                                {isDeleting ? (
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

        <KelasMengajiFormModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          kelasData={selectedKelas}
          onSuccess={() => fetchData(true)}
        />

        <AnggotaKelasMengajiModal
          isOpen={isAnggotaModalOpen}
          onClose={() => setIsAnggotaModalOpen(false)}
          kelasData={selectedKelas}
          onSuccess={() => fetchData(true)}
        />
      </div>

      {/* Centered Floating Overlay (Indeterminate) saat menyiapkan dokumen cetak */}
      {isPrinting && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 print:hidden"
        >
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl px-6 py-5 max-w-xs w-full text-center space-y-2.5">
            <Loader2 className="w-7 h-7 text-emerald-600 animate-spin mx-auto" aria-hidden="true" />
            <p className="text-sm font-bold text-gray-900">Menyiapkan Dokumen Cetak</p>
            <p className="text-xs text-gray-600">Mohon tunggu, daftar santri sedang dimuat...</p>
          </div>
        </div>
      )}

      {/* Template Cetak Resmi Hitam-Putih dengan KopSurat */}
      {printData && (
        <div className="hidden print:block w-full bg-white text-black text-sm">
          {printData.map((data, index) => (
            <div
              key={data.kelas.id ?? index}
              style={{
                pageBreakAfter: index === printData.length - 1 ? 'auto' : 'always',
              }}
              className="mb-8 pb-8"
            >
              <KopSurat dataLembaga={data.lembaga} />

              <h3 className="text-base font-bold text-center mb-4 uppercase tracking-wide">
                Daftar Anggota Kelas Mengaji
              </h3>

              <div className="grid grid-cols-2 gap-4 mb-5 text-xs">
                <table className="w-full">
                  <tbody>
                    <tr>
                      <td className="w-32 font-semibold py-0.5">Tahun Pelajaran</td>
                      <td className="w-3">:</td>
                      <td>{tahunPelajaranAktif}</td>
                    </tr>
                    <tr>
                      <td className="font-semibold py-0.5">Nama Kelas</td>
                      <td>:</td>
                      <td className="font-bold">{data.kelas.nama_kelas}</td>
                    </tr>
                    <tr>
                      <td className="font-semibold py-0.5">Tingkat</td>
                      <td>:</td>
                      <td>{data.kelas.tingkat || '-'}</td>
                    </tr>
                  </tbody>
                </table>
                <table className="w-full">
                  <tbody>
                    <tr>
                      <td className="w-32 font-semibold py-0.5">Ruangan</td>
                      <td className="w-3">:</td>
                      <td>{data.kelas.data_ruang?.nama_ruang || '-'}</td>
                    </tr>
                    <tr>
                      <td className="font-semibold py-0.5">Guru Pengajar</td>
                      <td>:</td>
                      <td>{data.kelas.guru_pengajar || '-'}</td>
                    </tr>
                    <tr>
                      <td className="font-semibold py-0.5">Jumlah Santri</td>
                      <td>:</td>
                      <td>{data.siswa.length} siswa</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <table className="w-full border-collapse border border-black mb-8 text-xs">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border border-black px-2 py-2 w-10 text-center">No</th>
                    <th className="border border-black px-3 py-2 text-left">Nama Siswa</th>
                    <th className="border border-black px-3 py-2 w-28 text-center">NIPD</th>
                    <th className="border border-black px-3 py-2 w-28 text-center">NISN</th>
                    <th className="border border-black px-2 py-2 w-14 text-center">L/P</th>
                  </tr>
                </thead>
                <tbody>
                  {data.siswa.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="border border-black px-4 py-8 text-center italic">
                        Tidak ada anggota kelas
                      </td>
                    </tr>
                  ) : (
                    data.siswa.map((s, i) => (
                      <tr key={s.nipd || i} style={{ breakInside: 'avoid' }}>
                        <td className="border border-black px-2 py-1.5 text-center">{i + 1}</td>
                        <td className="border border-black px-3 py-1.5">{s.nama}</td>
                        <td className="border border-black px-3 py-1.5 text-center">
                          {s.nipd || '-'}
                        </td>
                        <td className="border border-black px-3 py-1.5 text-center">
                          {s.nisn || '-'}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-center">
                          {formatJkShort(s.jenis_kelamin)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              <div className="flex justify-end pr-10 mt-10 text-xs" style={{ breakInside: 'avoid' }}>
                <div className="text-center min-w-[180px]">
                  <p className="mb-16">Guru Pengajar,</p>
                  <p className="font-bold underline">
                    {data.kelas.guru_pengajar || '(_____________________)'}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
