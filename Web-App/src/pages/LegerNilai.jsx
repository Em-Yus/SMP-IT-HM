import { useState, useEffect, useMemo } from 'react';
import {
  TableProperties,
  RefreshCw,
  Download,
  Printer,
  Search,
  X,
  School,
  Lock,
  RotateCcw,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { supabase } from '../services/supabaseClient';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchAllNilaiForRapor,
} from '../utils/nilaiHelper';
import {
  getLegerJenisOptions,
  getLegerJenisLabel,
  resolveLegerAccess,
  buildLegerMatrix,
} from '../utils/legerNilaiHelper';
import { downloadLegerNilaiExcel } from '../utils/legerNilaiExcel';

export default function LegerNilai() {
  const stickyHeaderRef = useStickyPageHeader();

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [jenisNilai, setJenisNilai] = useState('akhir');
  const [sortBy, setSortBy] = useState('nama');
  const [searchQuery, setSearchQuery] = useState('');

  const [schoolName, setSchoolName] = useState('SMP IT Hidayatul Mubtadi-ien');
  const [accessInfo, setAccessInfo] = useState({
    hasAccess: true,
    canViewAllRombel: false,
    scopeMode: 'loading',
    allowedKelas: [],
  });
  const [selectedKelas, setSelectedKelas] = useState('');

  const [mapelList, setMapelList] = useState([]);
  const [siswaList, setSiswaList] = useState([]);
  const [nilaiRows, setNilaiRows] = useState([]);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const jenisOptions = useMemo(() => getLegerJenisOptions(filterSemester), [filterSemester]);
  const jenisLabel = useMemo(
    () => getLegerJenisLabel(jenisNilai, filterSemester),
    [jenisNilai, filterSemester]
  );

  // Jaga konsistensi nilai dropdown jenis saat berganti Ganjil <-> Genap
  useEffect(() => {
    const validValues = jenisOptions.map((o) => o.value);
    if (!validValues.includes(jenisNilai)) {
      if (filterSemester === 'Genap' && jenisNilai === 'psas') {
        setJenisNilai('psat_psaj');
      } else if (
        filterSemester === 'Ganjil' &&
        ['psat_psaj', 'psat', 'psaj'].includes(jenisNilai)
      ) {
        setJenisNilai('psas');
      } else {
        setJenisNilai('akhir');
      }
    }
  }, [filterSemester, jenisOptions, jenisNilai]);

  // 1. Inisialisasi akses peran, daftar rombel, mapel (+KKM), dan identitas lembaga
  useEffect(() => {
    const init = async () => {
      setIsInitializing(true);
      try {
        const userSession = localStorage.getItem('user_guru');
        const userObj = userSession ? JSON.parse(userSession) : null;
        const storedRoles = localStorage.getItem('user_roles');
        const userRoles = storedRoles ? JSON.parse(storedRoles) : [];
        const storedPerms = localStorage.getItem('user_permissions');
        const permissions = storedPerms ? JSON.parse(storedPerms) : [];

        const [kelasRes, mapelRes, lembagaRes] = await Promise.all([
          supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true }),
          supabase
            .from('data_mapel')
            .select('*, kkm_mapel(kkm_akademik)')
            .not('urutan', 'is', null)
            .order('urutan', { ascending: true }),
          supabase.from('data_lembaga').select('nama_lembaga').limit(1).maybeSingle(),
        ]);

        if (kelasRes.error) throw kelasRes.error;
        if (mapelRes.error) throw mapelRes.error;

        if (lembagaRes?.data?.nama_lembaga) {
          setSchoolName(lembagaRes.data.nama_lembaga);
        }

        const resolved = resolveLegerAccess({
          userObj,
          userRoles,
          permissions,
          allKelas: kelasRes.data || [],
        });

        setAccessInfo(resolved);
        setMapelList(mapelRes.data || []);

        if (resolved.allowedKelas.length > 0) {
          setSelectedKelas(resolved.allowedKelas[0].nama_kelas);
        }
      } catch (err) {
        console.error(err);
        Swal.fire({
          icon: 'error',
          title: 'Gagal Memuat Master',
          text: err?.message || 'Gagal memuat master Leger Nilai.',
          confirmButtonColor: '#1E257F',
        });
      } finally {
        setIsInitializing(false);
      }
    };

    init();
  }, []);

  // 2. Muat siswa & nilai hanya untuk 1 kelas terpilih agar ringan dan cepat
  const fetchLegerData = async ({ silent = false } = {}) => {
    if (!selectedKelas) {
      setSiswaList([]);
      setNilaiRows([]);
      return;
    }

    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoadingData(true);
    }

    try {
      const { data: siswaData, error: sErr } = await supabase
        .from('data_siswa')
        .select('id, nipd, nisn, nama, kelas, status_keaktifan')
        .eq('kelas', selectedKelas)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (sErr) throw sErr;

      const cleanSiswa = siswaData || [];
      const nipds = cleanSiswa.map((s) => String(s.nipd || '').trim()).filter(Boolean);

      const allNilai = await fetchAllNilaiForRapor(supabase, {
        nipds,
        tahunAjaran: filterTahun,
        semester: filterSemester,
      });

      setSiswaList(cleanSiswa);
      setNilaiRows(allNilai || []);
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal memuat nilai leger.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoadingData(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (!isInitializing && accessInfo.hasAccess) {
      fetchLegerData({ silent: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInitializing, accessInfo.hasAccess, filterTahun, filterSemester, selectedKelas]);

  const matrix = useMemo(
    () =>
      buildLegerMatrix({
        siswaList,
        mapelList,
        nilaiRows,
        jenisKey: jenisNilai,
        sortBy,
      }),
    [siswaList, mapelList, nilaiRows, jenisNilai, sortBy]
  );

  // Pencarian siswa tanpa mengubah angka peringkat
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return matrix.rows;
    return matrix.rows.filter(
      (r) =>
        r.nama.toLowerCase().includes(q) ||
        r.nipd.toLowerCase().includes(q) ||
        r.nisn.toLowerCase().includes(q) ||
        r.kelas.toLowerCase().includes(q)
    );
  }, [matrix.rows, searchQuery]);

  const rombelSummaryLabel = selectedKelas ? `Kelas ${selectedKelas}` : '-';

  const isFilterModified =
    filterTahun !== defaultTahun ||
    filterSemester !== defaultSemester ||
    jenisNilai !== 'akhir' ||
    sortBy !== 'nama' ||
    Boolean(searchQuery.trim());

  const handleResetFilter = () => {
    setFilterTahun(defaultTahun);
    setFilterSemester(defaultSemester);
    setJenisNilai('akhir');
    setSortBy('nama');
    setSearchQuery('');
  };

  const handleExportExcel = () => {
    if (matrix.rows.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Perhatian',
        text: 'Tidak ada data siswa untuk diekspor.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    downloadLegerNilaiExcel({
      matrix,
      schoolName,
      tahunAjaran: filterTahun,
      semester: filterSemester,
      jenisLabel,
      rombelLabel: rombelSummaryLabel,
    });
  };

  const handlePrint = () => {
    if (matrix.rows.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Perhatian',
        text: 'Tidak ada data siswa untuk dicetak.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    window.print();
  };

  if (!isInitializing && !accessInfo.hasAccess) {
    return (
      <div className="min-h-full bg-bgSoft py-10 px-4">
        <div className="bg-white p-10 rounded-2xl border border-gray-200 shadow-sm text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-gray-100 text-gray-500 flex items-center justify-center mx-auto mb-3">
            <Lock className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-gray-900">Akses Terbatas</h2>
          <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">
            Halaman Leger Nilai hanya dapat diakses oleh Wali Kelas (untuk rombel walinya) serta
            Operator, Kepala Sekolah, Waka Kurikulum, atau Admin.
          </p>
        </div>
      </div>
    );
  }

  const showTableSkeleton = isInitializing || isLoadingData;

  return (
    <div className="min-h-full bg-bgSoft">
      {/* Sticky Page Header (Standar SMP IT HM 4B) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 no-print"
      >
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 lg:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <TableProperties className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Leger Nilai Semester
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                {accessInfo.canViewAllRombel
                  ? 'Mode Operator/Admin • rekap nilai seluruh kelas per semester'
                  : 'Mode Wali Kelas • rekap nilai kelas wali Bapak/Ibu'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => fetchLegerData({ silent: true })}
              disabled={showTableSkeleton || isRefreshing || !selectedKelas}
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
              onClick={handleExportExcel}
              disabled={showTableSkeleton || matrix.rows.length === 0}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Ekspor Excel</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={showTableSkeleton || matrix.rows.length === 0}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>Cetak A4</span>
            </button>
          </div>
        </div>
      </header>

      <div className="space-y-6 pb-8">
        {/* KPI Seragam Putih (Standar 4C & Golden Ratio) */}
        <section
          aria-label="Ringkasan leger nilai"
          className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Total Siswa
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-gray-900 tabular-nums">
              {showTableSkeleton ? '—' : matrix.summary.totalSiswa}
            </p>
            <p className="mt-1 text-xs text-gray-600 truncate">
              {selectedKelas ? `Rombel ${rombelSummaryLabel}` : 'Belum ada kelas dipilih'}
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Rata-Rata Leger
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-primary tabular-nums">
              {showTableSkeleton
                ? '—'
                : matrix.summary.avgKeseluruhan !== null
                  ? matrix.summary.avgKeseluruhan.toFixed(1)
                  : '-'}
            </p>
            <p className="mt-1 text-xs text-gray-600 truncate">{jenisLabel}</p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Tuntas Semua Mapel
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
              {showTableSkeleton ? '—' : matrix.summary.siswaTuntasSemua}
              {!showTableSkeleton && (
                <span className="text-xs font-semibold text-gray-500 ml-1">
                  / {matrix.summary.countSiswaDenganNilai}
                </span>
              )}
            </p>
            <p className="mt-1 text-xs text-gray-600">Dari siswa yang sudah bernilai</p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Sel Di Bawah KKM
            </p>
            <p
              className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
                matrix.summary.totalSelBelowKkm > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {showTableSkeleton ? '—' : matrix.summary.totalSelBelowKkm}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              {matrix.summary.totalSelBelowKkm > 0
                ? 'Ditandai warna merah pada tabel'
                : 'Seluruh nilai memenuhi KKM'}
            </p>
          </div>
        </section>

        {/* Kartu Filter */}
        <section
          aria-label="Filter leger nilai"
          className="no-print rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-600">
              Filter Leger Kelas
            </p>
            {isFilterModified && (
              <button
                type="button"
                onClick={handleResetFilter}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset ke Periode Berjalan</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
            <div className="lg:col-span-2">
              <label
                htmlFor="leger-filter-tahun"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Tahun Pelajaran
              </label>
              <select
                id="leger-filter-tahun"
                value={filterTahun}
                onChange={(e) => setFilterTahun(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums"
              >
                {tahunOptions.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="leger-filter-semester"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Semester
              </label>
              <select
                id="leger-filter-semester"
                value={filterSemester}
                onChange={(e) => setFilterSemester(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="leger-filter-kelas"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Filter Kelas
              </label>
              {!accessInfo.canViewAllRombel && accessInfo.allowedKelas.length === 1 ? (
                <div className="w-full min-h-[42px] px-3.5 py-2 bg-primaryContainer/70 border border-primary/20 rounded-xl text-xs sm:text-sm font-bold text-primary flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Kelas {accessInfo.allowedKelas[0].nama_kelas} (Wali Kelas)
                  </span>
                </div>
              ) : (
                <select
                  id="leger-filter-kelas"
                  value={selectedKelas}
                  onChange={(e) => setSelectedKelas(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
                >
                  {accessInfo.allowedKelas.length === 0 && (
                    <option value="">-- Tidak ada kelas --</option>
                  )}
                  {accessInfo.allowedKelas.map((k) => (
                    <option key={k.id} value={k.nama_kelas}>
                      Kelas {k.nama_kelas}
                      {k.wali_kelas_nama ? ` — ${k.wali_kelas_nama}` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="leger-filter-jenis"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Jenis Nilai
              </label>
              <select
                id="leger-filter-jenis"
                value={jenisNilai}
                onChange={(e) => setJenisNilai(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-primaryContainer/60 focus:bg-white border border-primary/25 text-primary rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-bold"
              >
                {jenisOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="leger-filter-sort"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Urutkan
              </label>
              <select
                id="leger-filter-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                <option value="nama">Abjad Nama</option>
                <option value="peringkat">Peringkat Tertinggi</option>
              </select>
            </div>
          </div>
        </section>

        {/* KOP KHUSUS CETAK A4 LANDSCAPE */}
        <div className="hidden print:block mb-3 text-center">
          <h1 className="text-base font-bold uppercase text-black">
            LEGER NILAI SEMESTER — {jenisLabel.toUpperCase()}
          </h1>
          <p className="text-xs text-black mt-0.5">
            {schoolName} &bull; Tahun Pelajaran {filterTahun} &bull; Semester {filterSemester}{' '}
            &bull; Rombel: {rombelSummaryLabel}
          </p>
        </div>

        {/* TABEL MATRIKS LEGER NILAI (Standar 4G #2: Wide Table Scroll Internal) */}
        <section
          id="legerPrintArea"
          aria-label="Tabel leger nilai siswa"
          className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden print:border-none print:shadow-none print:rounded-none"
        >
          <div className="no-print px-4 sm:px-5 py-3.5 border-b border-gray-100 bg-bgSoft/70 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-gray-800 flex items-center gap-1.5">
                <School className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>{rombelSummaryLabel}</span>
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-primaryContainer text-primary font-bold">
                {jenisLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 font-semibold">
                <span className="w-2.5 h-2.5 rounded-sm bg-red-200 border border-red-400 inline-block" />
                <span>Merah = Di bawah KKM</span>
              </span>
            </div>

            <search className="relative w-full sm:w-64">
              <Search
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Cari siswa pada leger nilai"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama / NIPD..."
                className="w-full min-h-[38px] pl-9 pr-8 py-1.5 bg-white border border-gray-200 rounded-xl text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </search>
          </div>

          {showTableSkeleton ? (
            <div className="p-5 space-y-3" aria-busy="true" aria-label="Memuat data leger nilai">
              <div className="h-10 rounded-xl bg-gray-200/80 animate-pulse" />
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-11 rounded-xl bg-gray-100 animate-pulse" />
              ))}
            </div>
          ) : !selectedKelas ? (
            <div className="p-14 text-center text-gray-500">
              <School className="w-10 h-10 mx-auto text-gray-300 mb-2" aria-hidden="true" />
              <p className="text-sm font-bold text-gray-700">Belum ada kelas yang dipilih</p>
              <p className="text-xs text-gray-500 mt-1">
                Pilih salah satu kelas pada filter di atas untuk menampilkan leger nilai.
              </p>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="p-14 text-center text-gray-500">
              <Search className="w-9 h-9 mx-auto text-gray-300 mb-2" aria-hidden="true" />
              <p className="text-sm font-bold text-gray-700">Data siswa tidak ditemukan</p>
              <p className="text-xs text-gray-500 mt-1">
                Coba ubah kata kunci pencarian atau pilih kelas lainnya.
              </p>
            </div>
          ) : (
            <div className="overflow-auto max-h-[68vh] print:max-h-none print:overflow-visible">
              <table className="w-full border-separate border-spacing-0 text-xs leger-print-table">
                <thead className="sticky top-0 z-20">
                  <tr>
                    <th
                      scope="col"
                      className="bg-primary text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 w-10 min-w-[40px] sticky left-0 z-[25]"
                    >
                      No
                    </th>
                    <th
                      scope="col"
                      className="bg-primary text-white px-3 py-2.5 text-left border-b border-r border-indigo-900/40 min-w-[196px] sticky left-10 z-[25] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.22)]"
                    >
                      Nama Siswa
                    </th>
                    <th
                      scope="col"
                      className="bg-primary text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 w-16"
                    >
                      Kelas
                    </th>
                    {matrix.mapelColumns.map((col) => (
                      <th
                        key={col.id}
                        scope="col"
                        title={`${col.nama_mapel} (KKM ${col.kkm})`}
                        className="bg-[#273096] text-white px-2 py-2 text-center border-b border-r border-indigo-900/40 min-w-[66px]"
                      >
                        <div className="font-bold leading-tight">{col.kode_mapel}</div>
                        <div className="text-[9px] font-medium text-indigo-200 mt-0.5 tabular-nums">
                          KKM {col.kkm}
                        </div>
                      </th>
                    ))}
                    <th
                      scope="col"
                      className="bg-primary text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 min-w-[64px]"
                    >
                      Jumlah
                    </th>
                    <th
                      scope="col"
                      className="bg-primary text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 min-w-[68px]"
                    >
                      Rata-rata
                    </th>
                    <th
                      scope="col"
                      className="bg-primary text-white px-2.5 py-2.5 text-center border-b border-indigo-900/40 min-w-[74px]"
                    >
                      Rank Rombel
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row, idx) => {
                    const rowSolidBg = idx % 2 === 1 ? 'bg-slate-50' : 'bg-white';
                    return (
                      <tr
                        key={row.id || row.nipd}
                        className={`${rowSolidBg} hover:bg-indigo-50/40 transition-colors`}
                      >
                        <td
                          className={`px-2.5 py-2 text-center text-gray-500 font-medium tabular-nums border-b border-r border-gray-200 sticky left-0 z-10 ${rowSolidBg}`}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className={`px-3 py-2 border-b border-r border-gray-200 sticky left-10 z-10 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] ${rowSolidBg}`}
                        >
                          <div className="font-bold text-gray-900 whitespace-nowrap">
                            {row.nama}
                          </div>
                          <div className="text-[10px] text-gray-500 tabular-nums print:hidden">
                            {row.nipd || '-'}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-center font-semibold text-gray-700 border-b border-r border-gray-200 whitespace-nowrap">
                          {row.kelas}
                        </td>
                        {matrix.mapelColumns.map((col) => {
                          const cell = row.scoresByMapel[col.id];
                          const val = cell?.value;
                          const below = Boolean(cell?.belowKkm);
                          return (
                            <td
                              key={col.id}
                              title={`${row.nama} • ${col.nama_mapel}: ${val ?? '-'} (KKM ${col.kkm})`}
                              className={`px-2 py-2 text-center tabular-nums border-b border-r border-gray-200 ${
                                below
                                  ? 'bg-red-100 text-red-700 font-bold leger-cell-below-kkm'
                                  : val !== null && val !== undefined
                                    ? 'text-gray-800 font-semibold'
                                    : 'text-gray-300'
                              }`}
                            >
                              {val !== null && val !== undefined ? val : '-'}
                            </td>
                          );
                        })}
                        <td className="px-2 py-2 text-center font-bold tabular-nums text-primary bg-indigo-50/40 border-b border-r border-gray-200">
                          {row.jumlah !== null ? row.jumlah : '-'}
                        </td>
                        <td className="px-2 py-2 text-center font-extrabold tabular-nums text-primary bg-indigo-50/60 border-b border-r border-gray-200">
                          {row.rataRata !== null ? row.rataRata.toFixed(1) : '-'}
                        </td>
                        <td className="px-2 py-2 text-center border-b border-gray-200">
                          {row.rankRombel !== null ? (
                            <span className="inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold tabular-nums">
                              #{row.rankRombel}
                            </span>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-primaryContainer font-bold text-primary">
                    <td
                      colSpan={3}
                      className="px-3 py-2.5 text-left border-t-2 border-r border-primary/30 sticky left-0 z-10 bg-primaryContainer"
                    >
                      RATA-RATA PER MATA PELAJARAN
                    </td>
                    {matrix.mapelColumns.map((col) => {
                      const avg = matrix.mapelAverages[col.id]?.avg;
                      return (
                        <td
                          key={col.id}
                          className="px-2 py-2.5 text-center tabular-nums border-t-2 border-r border-primary/30"
                        >
                          {avg !== null && avg !== undefined ? avg.toFixed(1) : '-'}
                        </td>
                      );
                    })}
                    <td className="px-2 py-2.5 text-center border-t-2 border-r border-primary/30">
                      -
                    </td>
                    <td className="px-2 py-2.5 text-center tabular-nums border-t-2 border-r border-primary/30">
                      {matrix.summary.avgKeseluruhan !== null
                        ? matrix.summary.avgKeseluruhan.toFixed(1)
                        : '-'}
                    </td>
                    <td className="px-2 py-2.5 border-t-2 border-primary/30" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>

        {/* LEGENDA KODE MAPEL (Layar & Cetak) */}
        {matrix.mapelColumns.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-200 p-4 text-[11px] text-gray-600 leading-relaxed print:border-black print:rounded-none print:mt-2 print:p-2">
            <span className="font-bold text-gray-800 mr-2">Keterangan Kode Mapel:</span>
            {matrix.mapelColumns.map((col, idx) => (
              <span key={col.id} className="inline-block mr-3">
                <strong>{col.kode_mapel}</strong> = {col.nama_mapel} (KKM {col.kkm})
                {idx < matrix.mapelColumns.length - 1 ? ';' : ''}
              </span>
            ))}
          </div>
        )}
      </div>

      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 10mm;
          }
          html,
          body,
          #root,
          #root > div,
          #root > div > div,
          main {
            display: block !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print,
          .no-print * {
            display: none !important;
          }
          .leger-print-table {
            font-size: 8.5pt !important;
            border-collapse: collapse !important;
          }
          .leger-print-table th,
          .leger-print-table td {
            position: static !important;
            box-shadow: none !important;
            padding: 3px 4px !important;
            border: 1px solid #334155 !important;
          }
          .leger-print-table thead {
            display: table-header-group;
          }
          .leger-print-table tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .leger-cell-below-kkm {
            background-color: #fee2e2 !important;
            color: #b91c1c !important;
            font-weight: 700 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
    </div>
  );
}
