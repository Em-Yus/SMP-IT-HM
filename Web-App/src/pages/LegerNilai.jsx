import { useState, useEffect, useMemo, useRef } from 'react';
import {
  TableProperties,
  RefreshCw,
  Download,
  Printer,
  Search,
  ChevronDown,
  Check,
  X,
  Users,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  School,
  Lock,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { supabase } from '../services/supabaseClient';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchAllNilaiForRapor,
  parseTingkatNumber,
} from '../utils/nilaiHelper';
import {
  getLegerJenisOptions,
  getLegerJenisLabel,
  resolveLegerAccess,
  buildLegerMatrix,
} from '../utils/legerNilaiHelper';
import { downloadLegerNilaiExcel } from '../utils/legerNilaiExcel';

function RombelMultiSelect({ allowedKelas, selectedKelasNames, onChange, canViewAllRombel }) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const allNames = useMemo(() => allowedKelas.map((k) => k.nama_kelas), [allowedKelas]);

  const tingkatGroups = useMemo(() => {
    const groups = { 7: [], 8: [], 9: [] };
    allowedKelas.forEach((k) => {
      const t = parseTingkatNumber(k.tingkat, k.nama_kelas);
      if (t && groups[t]) groups[t].push(k.nama_kelas);
    });
    return groups;
  }, [allowedKelas]);

  const toggleOne = (nama) => {
    if (selectedKelasNames.includes(nama)) {
      onChange(selectedKelasNames.filter((n) => n !== nama));
    } else {
      onChange([...selectedKelasNames, nama]);
    }
  };

  const buttonLabel = useMemo(() => {
    if (selectedKelasNames.length === 0) return 'Pilih Rombel...';
    if (selectedKelasNames.length === allNames.length && allNames.length > 1) {
      return `Semua Rombel (${allNames.length})`;
    }
    if (selectedKelasNames.length <= 3) {
      return selectedKelasNames.map((n) => `Kelas ${n}`).join(', ');
    }
    return `${selectedKelasNames.length} Rombel Dipilih`;
  }, [selectedKelasNames, allNames]);

  if (!canViewAllRombel && allowedKelas.length === 1) {
    return (
      <div className="w-full px-3.5 py-2.5 bg-indigo-50 border border-indigo-200 rounded-lg text-sm font-bold text-[#1E257F] flex items-center gap-2">
        <Lock size={14} className="shrink-0" />
        <span>Kelas {allowedKelas[0].nama_kelas} (Wali Kelas)</span>
      </div>
    );
  }

  return (
    <div ref={wrapperRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="w-full px-3.5 py-2.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-lg text-sm font-semibold text-gray-800 flex items-center justify-between gap-2 transition"
      >
        <span className="truncate">{buttonLabel}</span>
        <ChevronDown size={16} className={`shrink-0 text-gray-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 mt-1.5 w-72 sm:w-80 bg-white rounded-xl shadow-xl border border-gray-200 z-40 p-3">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100">
            <span className="text-xs font-bold text-gray-600 uppercase">Pilih Rombel</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChange(allNames)}
                className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[11px] font-bold"
              >
                Semua
              </button>
              <button
                type="button"
                onClick={() => onChange([])}
                className="px-2 py-0.5 rounded bg-gray-100 text-gray-600 hover:bg-gray-200 text-[11px] font-semibold"
              >
                Reset
              </button>
            </div>
          </div>

          {canViewAllRombel && (
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {[7, 8, 9].map((t) =>
                tingkatGroups[t].length > 0 ? (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onChange(tingkatGroups[t])}
                    className="px-2 py-1 rounded-md border border-indigo-200 bg-indigo-50/60 hover:bg-indigo-100 text-[11px] font-bold text-[#1E257F] transition"
                  >
                    Kelas {t} ({tingkatGroups[t].length})
                  </button>
                ) : null
              )}
            </div>
          )}

          <div className="max-h-56 overflow-y-auto space-y-1 scrollbar-custom pr-1">
            {allowedKelas.map((k) => {
              const checked = selectedKelasNames.includes(k.nama_kelas);
              return (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => toggleOne(k.nama_kelas)}
                  className={`w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold flex items-center justify-between gap-2 transition ${
                    checked ? 'bg-indigo-50 text-[#1E257F]' : 'hover:bg-gray-50 text-gray-700'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        checked ? 'bg-[#1E257F] border-[#1E257F] text-white' : 'border-gray-300 bg-white'
                      }`}
                    >
                      {checked && <Check size={11} />}
                    </span>
                    <span className="truncate">Kelas {k.nama_kelas}</span>
                  </div>
                  {k.wali_kelas_nama && (
                    <span className="text-[10px] text-gray-400 truncate max-w-[110px]">
                      {k.wali_kelas_nama}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default function LegerNilai() {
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
  const [selectedKelasNames, setSelectedKelasNames] = useState([]);

  const [mapelList, setMapelList] = useState([]);
  const [siswaList, setSiswaList] = useState([]);
  const [nilaiRows, setNilaiRows] = useState([]);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isLoadingData, setIsLoadingData] = useState(false);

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
      } else if (filterSemester === 'Ganjil' && ['psat_psaj', 'psat', 'psaj'].includes(jenisNilai)) {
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
          // Default: Wali Kelas -> semua rombel walinya; Operator -> semua rombel (atau rombel pertama jika banyak, tampilkan semua agar langsung lengkap)
          setSelectedKelasNames(resolved.allowedKelas.map((k) => k.nama_kelas));
        }
      } catch (err) {
        console.error(err);
        Swal.fire('Error', `Gagal memuat master Leger Nilai: ${err.message}`, 'error');
      } finally {
        setIsInitializing(false);
      }
    };

    init();
  }, []);

  // 2. Muat seluruh siswa & nilai untuk rombel, tahun ajaran, dan semester terpilih
  const fetchLegerData = async () => {
    if (selectedKelasNames.length === 0) {
      setSiswaList([]);
      setNilaiRows([]);
      return;
    }

    setIsLoadingData(true);
    try {
      const { data: siswaData, error: sErr } = await supabase
        .from('data_siswa')
        .select('id, nipd, nisn, nama, kelas, status_keaktifan')
        .in('kelas', selectedKelasNames)
        .eq('status_keaktifan', 'Aktif')
        .order('kelas', { ascending: true })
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
      Swal.fire('Error', `Gagal memuat nilai leger: ${err.message}`, 'error');
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    if (!isInitializing && accessInfo.hasAccess) {
      fetchLegerData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInitializing, accessInfo.hasAccess, filterTahun, filterSemester, selectedKelasNames]);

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

  const showGabunganRank = matrix.selectedRombelCount > 1;

  const rombelSummaryLabel = useMemo(() => {
    if (selectedKelasNames.length === 0) return '-';
    if (
      accessInfo.allowedKelas.length > 1 &&
      selectedKelasNames.length === accessInfo.allowedKelas.length
    ) {
      return `Seluruh Rombel (${selectedKelasNames.length})`;
    }
    return selectedKelasNames.join(', ');
  }, [selectedKelasNames, accessInfo.allowedKelas]);

  const handleExportExcel = () => {
    if (matrix.rows.length === 0) {
      Swal.fire('Perhatian', 'Tidak ada data siswa untuk diekspor.', 'warning');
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
      Swal.fire('Perhatian', 'Tidak ada data siswa untuk dicetak.', 'warning');
      return;
    }
    window.print();
  };

  if (!isInitializing && !accessInfo.hasAccess) {
    return (
      <div className="bg-white p-10 rounded-2xl border border-gray-200 text-center max-w-xl mx-auto mt-10">
        <Lock size={40} className="mx-auto text-gray-300 mb-3" />
        <h3 className="text-lg font-bold text-gray-800">Akses Terbatas</h3>
        <p className="text-sm text-gray-500 mt-1">
          Halaman Leger Nilai hanya dapat diakses oleh Wali Kelas (untuk rombel walinya) serta Operator, Kepala Sekolah, Waka Kurikulum, atau Admin.
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* HEADER & TOMBOL AKSI (Layar) */}
      <div className="no-print">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 gap-4">
          <div>
            <h2 className="text-2xl font-bold text-primary flex items-center gap-2">
              <TableProperties className="text-primary" /> Leger Nilai Semester
            </h2>
            <p className="text-gray-500 text-sm mt-1">
              Rekap seluruh nilai mata pelajaran rapor per semester lintas rombel.{' '}
              <span className="font-semibold text-[#1E257F]">
                {accessInfo.canViewAllRombel
                  ? 'Mode Operator/Admin: dapat memfilter seluruh rombel.'
                  : 'Mode Wali Kelas: menampilkan rombel wali Bapak/Ibu.'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <button
              type="button"
              onClick={fetchLegerData}
              disabled={isLoadingData || selectedKelasNames.length === 0}
              className="px-3.5 py-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold text-sm flex items-center gap-1.5 transition"
            >
              <RefreshCw size={15} className={isLoadingData ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={isLoadingData || matrix.rows.length === 0}
              className="flex-1 sm:flex-none bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white px-4 py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-1.5 shadow-sm transition"
            >
              <Download size={16} /> Ekspor Excel
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={isLoadingData || matrix.rows.length === 0}
              className="flex-1 sm:flex-none bg-primary hover:bg-blue-900 disabled:bg-gray-300 text-white px-4 py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-1.5 shadow-sm transition"
            >
              <Printer size={16} /> Cetak A4
            </button>
          </div>
        </div>

        {/* BAR FILTER */}
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
          <div className="lg:col-span-2">
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Tahun Pelajaran</label>
            <select
              value={filterTahun}
              onChange={(e) => setFilterTahun(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm font-semibold"
            >
              {tahunOptions.map((tp) => (
                <option key={tp} value={tp}>{tp}</option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Semester</label>
            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm font-semibold"
            >
              <option value="Ganjil">Ganjil</option>
              <option value="Genap">Genap</option>
            </select>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Filter Rombel</label>
            <RombelMultiSelect
              allowedKelas={accessInfo.allowedKelas}
              selectedKelasNames={selectedKelasNames}
              onChange={setSelectedKelasNames}
              canViewAllRombel={accessInfo.canViewAllRombel}
            />
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Jenis Nilai</label>
            <select
              value={jenisNilai}
              onChange={(e) => setJenisNilai(e.target.value)}
              className="w-full px-3 py-2.5 bg-indigo-50/70 border border-indigo-200 text-[#1E257F] rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm font-bold"
            >
              {jenisOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Urutkan</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm font-semibold"
            >
              <option value="nama">Abjad per Kelas</option>
              <option value="peringkat">Peringkat Tertinggi</option>
            </select>
          </div>
        </div>

        {/* KARTU STATISTIK RINGKAS */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
          <div className="bg-white rounded-xl p-4 border border-gray-100 shadow-sm flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-[#1E257F] flex items-center justify-center shrink-0">
              <Users size={20} />
            </div>
            <div>
              <div className="text-[11px] font-bold text-gray-400 uppercase">Total Siswa</div>
              <div className="text-xl font-extrabold text-gray-800">{matrix.summary.totalSiswa}</div>
            </div>
          </div>

          <div className="bg-white rounded-xl p-4 border border-gray-100 shadow-sm flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <TrendingUp size={20} />
            </div>
            <div>
              <div className="text-[11px] font-bold text-gray-400 uppercase">Rata-rata Leger</div>
              <div className="text-xl font-extrabold text-[#1E257F]">
                {matrix.summary.avgKeseluruhan !== null ? matrix.summary.avgKeseluruhan.toFixed(1) : '-'}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl p-4 border border-gray-100 shadow-sm flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 size={20} />
            </div>
            <div>
              <div className="text-[11px] font-bold text-gray-400 uppercase">Tuntas Semua Mapel</div>
              <div className="text-xl font-extrabold text-emerald-700">
                {matrix.summary.siswaTuntasSemua}
                <span className="text-xs font-semibold text-gray-400 ml-1">
                  / {matrix.summary.countSiswaDenganNilai}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl p-4 border border-gray-100 shadow-sm flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
              <AlertTriangle size={20} />
            </div>
            <div>
              <div className="text-[11px] font-bold text-gray-400 uppercase">Nilai Di Bawah KKM</div>
              <div className="text-xl font-extrabold text-red-600">{matrix.summary.totalSelBelowKkm}</div>
            </div>
          </div>
        </div>
      </div>

      {/* KOP KHUSUS CETAK A4 LANDSCAPE */}
      <div className="hidden print:block mb-3 text-center">
        <h1 className="text-base font-bold uppercase text-black">
          LEGER NILAI SEMESTER — {jenisLabel.toUpperCase()}
        </h1>
        <p className="text-xs text-black mt-0.5">
          {schoolName} &bull; Tahun Pelajaran {filterTahun} &bull; Semester {filterSemester} &bull; Rombel: {rombelSummaryLabel}
        </p>
      </div>

      {/* TABEL LEGER NILAI */}
      <div id="legerPrintArea" className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="no-print p-4 border-b border-gray-100 bg-gray-50/70 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-gray-700 flex items-center gap-1.5">
              <School size={14} className="text-[#1E257F]" />
              {rombelSummaryLabel}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-[#1E257F] font-bold">
              {jenisLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 font-semibold">
              <span className="w-2.5 h-2.5 rounded-sm bg-red-200 border border-red-400 inline-block" />
              Merah = Di bawah KKM
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama / NIPD / kelas..."
              className="w-full pl-9 pr-8 py-1.5 bg-white border border-gray-200 rounded-lg text-xs focus:ring-2 focus:ring-primary outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {isInitializing || isLoadingData ? (
          <div className="p-14 text-center text-gray-500">
            <RefreshCw size={28} className="animate-spin mx-auto text-primary mb-2" />
            <p className="text-sm font-medium">Memuat seluruh nilai semester...</p>
          </div>
        ) : selectedKelasNames.length === 0 ? (
          <div className="p-14 text-center text-gray-400">
            <School size={40} className="mx-auto opacity-30 mb-2" />
            <p className="text-sm font-semibold text-gray-600">Belum ada rombel yang dipilih.</p>
            <p className="text-xs mt-1">Pilih satu atau beberapa rombel pada filter di atas untuk menampilkan leger nilai.</p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-14 text-center text-gray-400">
            <Search size={36} className="mx-auto opacity-30 mb-2" />
            <p className="text-sm font-semibold text-gray-600">Data siswa tidak ditemukan.</p>
          </div>
        ) : (
          <div className="overflow-auto max-h-[68vh] print:max-h-none print:overflow-visible">
            <table className="w-full border-separate border-spacing-0 text-xs leger-print-table">
              <thead className="sticky top-0 z-20">
                <tr>
                  <th className="bg-[#1E257F] text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 w-10 sticky left-0 z-30">
                    No
                  </th>
                  <th className="bg-[#1E257F] text-white px-3 py-2.5 text-left border-b border-r border-indigo-900/40 min-w-[190px] sticky left-10 z-30 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.2)]">
                    Nama Siswa
                  </th>
                  <th className="bg-[#1E257F] text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 w-16">
                    Kelas
                  </th>
                  {matrix.mapelColumns.map((col) => (
                    <th
                      key={col.id}
                      title={`${col.nama_mapel} (KKM ${col.kkm})`}
                      className="bg-[#273096] text-white px-2 py-2 text-center border-b border-r border-indigo-900/40 min-w-[66px]"
                    >
                      <div className="font-bold leading-tight">{col.kode_mapel}</div>
                      <div className="text-[9px] font-medium text-indigo-200 mt-0.5">
                        KKM {col.kkm}
                      </div>
                    </th>
                  ))}
                  <th className="bg-[#1E257F] text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 min-w-[62px]">
                    Jumlah
                  </th>
                  <th className="bg-[#1E257F] text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 min-w-[66px]">
                    Rata-rata
                  </th>
                  <th className="bg-[#1E257F] text-white px-2.5 py-2.5 text-center border-b border-r border-indigo-900/40 min-w-[70px]">
                    Rank Rombel
                  </th>
                  {showGabunganRank && (
                    <th className="bg-[#14195C] text-white px-2.5 py-2.5 text-center border-b border-indigo-900/40 min-w-[76px]">
                      Rank Gabungan
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, idx) => {
                  const zebraBg = idx % 2 === 1 ? 'bg-slate-50/80' : 'bg-white';
                  return (
                    <tr key={row.id || row.nipd} className={`${zebraBg} hover:bg-indigo-50/40 transition`}>
                      <td
                        className={`px-2.5 py-2 text-center text-gray-500 font-medium border-b border-r border-gray-200 sticky left-0 z-10 ${zebraBg}`}
                      >
                        {idx + 1}
                      </td>
                      <td
                        className={`px-3 py-2 border-b border-r border-gray-200 sticky left-10 z-10 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] ${zebraBg}`}
                      >
                        <div className="font-bold text-gray-800 whitespace-nowrap">{row.nama}</div>
                        <div className="text-[10px] text-gray-400 print:hidden">{row.nipd || '-'}</div>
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
                            className={`px-2 py-2 text-center border-b border-r border-gray-200 ${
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
                      <td className="px-2 py-2 text-center font-bold text-[#1E257F] bg-indigo-50/40 border-b border-r border-gray-200">
                        {row.jumlah !== null ? row.jumlah : '-'}
                      </td>
                      <td className="px-2 py-2 text-center font-extrabold text-[#1E257F] bg-indigo-50/60 border-b border-r border-gray-200">
                        {row.rataRata !== null ? row.rataRata.toFixed(1) : '-'}
                      </td>
                      <td className="px-2 py-2 text-center border-b border-r border-gray-200">
                        {row.rankRombel !== null ? (
                          <span className="inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                            #{row.rankRombel}
                          </span>
                        ) : (
                          <span className="text-gray-300">-</span>
                        )}
                      </td>
                      {showGabunganRank && (
                        <td className="px-2 py-2 text-center border-b border-gray-200">
                          {row.rankGabungan !== null ? (
                            <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-100 text-[#1E257F] font-bold">
                              #{row.rankGabungan}
                            </span>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#ECEEFF] font-bold text-[#1E257F]">
                  <td
                    colSpan={3}
                    className="px-3 py-2.5 text-left border-t-2 border-r border-[#1E257F]/30 sticky left-0 z-10 bg-[#ECEEFF]"
                  >
                    RATA-RATA PER MATA PELAJARAN
                  </td>
                  {matrix.mapelColumns.map((col) => {
                    const avg = matrix.mapelAverages[col.id]?.avg;
                    return (
                      <td
                        key={col.id}
                        className="px-2 py-2.5 text-center border-t-2 border-r border-[#1E257F]/30"
                      >
                        {avg !== null && avg !== undefined ? avg.toFixed(1) : '-'}
                      </td>
                    );
                  })}
                  <td className="px-2 py-2.5 text-center border-t-2 border-r border-[#1E257F]/30">-</td>
                  <td className="px-2 py-2.5 text-center border-t-2 border-r border-[#1E257F]/30">
                    {matrix.summary.avgKeseluruhan !== null
                      ? matrix.summary.avgKeseluruhan.toFixed(1)
                      : '-'}
                  </td>
                  <td className="px-2 py-2.5 border-t-2 border-r border-[#1E257F]/30" />
                  {showGabunganRank && <td className="px-2 py-2.5 border-t-2 border-[#1E257F]/30" />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* LEGENDA KODE MAPEL (Layar & Cetak) */}
      {matrix.mapelColumns.length > 0 && (
        <div className="mt-4 bg-white rounded-xl border border-gray-100 p-3.5 text-[11px] text-gray-600 print:border-black print:rounded-none print:mt-2 print:p-2">
          <span className="font-bold text-gray-800 mr-2">Keterangan Kode Mapel:</span>
          {matrix.mapelColumns.map((col, idx) => (
            <span key={col.id} className="inline-block mr-3">
              <strong>{col.kode_mapel}</strong> = {col.nama_mapel} (KKM {col.kkm})
              {idx < matrix.mapelColumns.length - 1 ? ';' : ''}
            </span>
          ))}
        </div>
      )}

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
