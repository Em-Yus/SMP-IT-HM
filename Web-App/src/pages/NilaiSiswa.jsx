import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  FileText,
  BookOpen,
  Search,
  RefreshCw,
  Info,
  X,
  RotateCcw,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  getKolomUjianAkhirLabel,
  fetchStudentMergedNilai,
  groupStudentNilaiByMapel,
} from '../utils/nilaiHelper';
import { resolveFreshSiswaSession } from '../utils/resolveFreshSiswaSession';
import { autoFinalizeExpiredCbtSessions } from '../services/cbt/cbtAutoFinalizeService';

const PREDIKAT_LEGEND = [
  { huruf: 'A', range: '90–100', cls: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  { huruf: 'B', range: '80–89', cls: 'text-blue-700 bg-blue-50 border-blue-200' },
  { huruf: 'C', range: '70–79', cls: 'text-amber-700 bg-amber-50 border-amber-200' },
  { huruf: 'D', range: '< 70', cls: 'text-red-700 bg-red-50 border-red-200' },
];

export default function NilaiSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const fetchSeqRef = useRef(0);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const baseTahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [rawNilaiRows, setRawNilaiRows] = useState([]);
  const [cbtAddedCount, setCbtAddedCount] = useState(0);
  const [dataMapel, setDataMapel] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [userData, setUserData] = useState(null);

  const [extraTahun, setExtraTahun] = useState([]);
  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [searchTerm, setSearchTerm] = useState('');

  const availableTahun = useMemo(() => {
    const merged = new Set([...baseTahunOptions, ...extraTahun]);
    return Array.from(merged).sort((a, b) => b.localeCompare(a));
  }, [baseTahunOptions, extraTahun]);

  useEffect(() => {
    const fetchMapel = async () => {
      const { data } = await supabase
        .from('data_mapel')
        .select('id, nama_mapel, urutan')
        .order('urutan', { ascending: true });
      if (data) {
        const mapelDict = {};
        data.forEach((m) => {
          mapelDict[String(m.id)] = {
            nama_mapel: m.nama_mapel,
            urutan: m.urutan ?? 999,
          };
        });
        setDataMapel(mapelDict);
      }
    };
    fetchMapel();
  }, []);

  const fetchNilai = async ({ silent = false } = {}) => {
    const seq = ++fetchSeqRef.current;
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      const session = localStorage.getItem('user_siswa');
      if (!session) throw new Error('Sesi tidak ditemukan. Silakan login kembali.');

      const parsed = JSON.parse(session);
      const resolved = await resolveFreshSiswaSession(parsed, { persist: true });
      const activeUser = resolved?.siswa || parsed;
      if (seq !== fetchSeqRef.current) return;
      setUserData(activeUser);

      if (activeUser?.id) {
        await autoFinalizeExpiredCbtSessions(supabase, { siswaId: activeUser.id });
      }

      const {
        rows,
        availableTahun: yearsFromData,
        cbtAddedCount: addedFromCbt,
      } = await fetchStudentMergedNilai(supabase, {
        siswa: activeUser,
        filterTahun,
        filterSemester,
      });

      if (seq !== fetchSeqRef.current) return;

      if (yearsFromData && yearsFromData.length > 0) {
        setExtraTahun((prev) => Array.from(new Set([...prev, ...yearsFromData])));
      }

      setRawNilaiRows(rows || []);
      setCbtAddedCount(addedFromCbt || 0);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      console.error('Error fetching nilai:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Nilai',
        text: err?.message || 'Gagal memuat data nilai akademik.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    fetchNilai({ silent: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterTahun, filterSemester]);

  const getPredikat = (nilai) => {
    const num = parseFloat(nilai) || 0;
    if (num >= 90) return { huruf: 'A', warna: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
    if (num >= 80) return { huruf: 'B', warna: 'text-blue-700 bg-blue-50 border-blue-200' };
    if (num >= 70) return { huruf: 'C', warna: 'text-amber-700 bg-amber-50 border-amber-200' };
    return { huruf: 'D', warna: 'text-red-700 bg-red-50 border-red-200' };
  };

  const getMapelScores = (item) =>
    [item.tugas1, item.tugas2, item.tugas3, item.tugas4, item.pts, item.pas, item.praktik].filter(
      (v) => v !== null && v !== undefined
    );

  const dataNilai = useMemo(
    () => groupStudentNilaiByMapel(rawNilaiRows, dataMapel).list,
    [rawNilaiRows, dataMapel]
  );

  const filteredNilai = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return dataNilai;
    return dataNilai.filter((item) => {
      const mapelName = dataMapel[String(item.id_mapel)]?.nama_mapel || `Mapel #${item.id_mapel}`;
      return mapelName.toLowerCase().includes(q);
    });
  }, [dataNilai, dataMapel, searchTerm]);

  const summary = useMemo(() => {
    let totalSemuaMapel = 0;
    let countMapelWithScores = 0;
    filteredNilai.forEach((item) => {
      const scores = getMapelScores(item);
      if (scores.length > 0) {
        totalSemuaMapel += scores.reduce((sum, val) => sum + val, 0) / scores.length;
        countMapelWithScores++;
      }
    });
    const avgNum = countMapelWithScores > 0 ? totalSemuaMapel / countMapelWithScores : null;
    return {
      avgText: avgNum !== null ? avgNum.toFixed(1) : '-',
      predikat: avgNum !== null ? getPredikat(avgNum) : null,
      countMapelWithScores,
    };
  }, [filteredNilai]);

  const isFilterModified =
    filterTahun !== defaultTahun || filterSemester !== defaultSemester || Boolean(searchTerm.trim());

  const handleResetFilter = () => {
    setFilterTahun(defaultTahun);
    setFilterSemester(defaultSemester);
    setSearchTerm('');
  };

  const akhirLabel = getKolomUjianAkhirLabel(filterSemester, userData?.tingkat, userData?.kelas);

  return (
    <div className="min-h-full bg-bgSoft">
      {/* Sticky Page Header (Standar SMP IT HM 4B) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Nilai Akademik
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                Pantau perkembangan nilai harian, PSTS, ujian akhir, dan praktik per semester
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchNilai({ silent: true })}
            disabled={isLoading || isRefreshing}
            aria-busy={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Memuat...' : 'Muat Ulang'}</span>
          </button>
        </div>
      </header>

      <div className="space-y-6 pb-8">
        {/* KPI Seragam Putih (Standar 4C & Golden Ratio) */}
        <section
          aria-label="Ringkasan nilai akademik"
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              {filterSemester === 'Semua'
                ? 'Rata-Rata Nilai Akademik'
                : `Rata-Rata Semester ${filterSemester}`}
            </p>
            <div className="mt-1.5 flex items-center gap-2.5">
              <p className="text-2xl font-extrabold text-primary tabular-nums">
                {isLoading ? '—' : summary.avgText}
              </p>
              {!isLoading && summary.predikat && (
                <span
                  className={`px-2 py-0.5 rounded-md text-xs font-bold border ${summary.predikat.warna}`}
                >
                  Predikat {summary.predikat.huruf}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-gray-600">
              Periode: {filterTahun === 'Semua' ? 'Semua Tahun' : filterTahun} •{' '}
              {filterSemester === 'Semua' ? 'Semua Semester' : filterSemester}
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Mata Pelajaran Dinilai
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-gray-900 tabular-nums">
              {isLoading ? '—' : summary.countMapelWithScores}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              Dari {filteredNilai.length} mata pelajaran yang ditampilkan
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Integrasi Hasil CBT
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-indigo-700 tabular-nums">
              {isLoading ? '—' : cbtAddedCount}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              {cbtAddedCount > 0
                ? 'Nilai ujian CBT otomatis masuk ke tabel'
                : 'Belum ada nilai CBT baru pada periode ini'}
            </p>
          </div>
        </section>

        {/* Kartu Filter & Pencarian */}
        <section
          aria-label="Filter nilai akademik"
          className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-600">
              Filter Periode &amp; Pencarian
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
            <div className="lg:col-span-3">
              <label
                htmlFor="ns-filter-tahun"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Tahun Pelajaran
              </label>
              <select
                id="ns-filter-tahun"
                value={filterTahun}
                onChange={(e) => setFilterTahun(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums"
              >
                <option value="Semua">Semua Tahun</option>
                {availableTahun.map((thn) => (
                  <option key={thn} value={thn}>
                    {thn}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="ns-filter-semester"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Semester
              </label>
              <select
                id="ns-filter-semester"
                value={filterSemester}
                onChange={(e) => setFilterSemester(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                <option value="Semua">Semua Semester</option>
                <option value="Ganjil">Semester Ganjil</option>
                <option value="Genap">Semester Genap</option>
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-6">
              <label
                htmlFor="ns-search-mapel"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Cari Mata Pelajaran
              </label>
              <search className="relative">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="ns-search-mapel"
                  type="search"
                  placeholder="Ketik nama mata pelajaran..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full min-h-[42px] pl-9 pr-8 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-xs sm:text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </search>
            </div>
          </div>
        </section>

        {/* Tabel Rincian Nilai Mata Pelajaran — Lebar Penuh 100% (Standar 4G #2) */}
        <section
          aria-labelledby="tabel-nilai-siswa-heading"
          className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 bg-bgSoft/70 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
            <div>
              <h3
                id="tabel-nilai-siswa-heading"
                className="font-bold text-gray-900 text-sm flex items-center gap-2"
              >
                <BookOpen className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>Rincian Nilai Mata Pelajaran</span>
              </h3>
              {cbtAddedCount > 0 && (
                <p className="text-xs text-indigo-700 mt-1 flex items-center gap-1">
                  <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Nilai bertanda CBT ditarik otomatis dari hasil Ujian CBT.</span>
                </p>
              )}
            </div>

            {/* Legenda Predikat Ringkas */}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-bold text-gray-500 uppercase tracking-wider mr-0.5">
                Predikat:
              </span>
              {PREDIKAT_LEGEND.map((p) => (
                <span
                  key={p.huruf}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold border ${p.cls}`}
                >
                  <span>{p.huruf}</span>
                  <span className="font-medium opacity-85">({p.range})</span>
                </span>
              ))}
            </div>
          </div>

          {isLoading ? (
            <div className="p-5 space-y-3" aria-busy="true" aria-label="Memuat rincian nilai">
              <div className="h-10 rounded-xl bg-gray-200/80 animate-pulse" />
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-12 rounded-xl bg-gray-100 animate-pulse" />
              ))}
            </div>
          ) : filteredNilai.length === 0 ? (
            <div className="text-center py-16 px-4 text-gray-500">
              <FileText className="w-11 h-11 mx-auto text-gray-300 mb-3" aria-hidden="true" />
              <p className="font-bold text-sm text-gray-700">Belum ada nilai yang tercatat</p>
              <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">
                Nilai harian maupun hasil ujian CBT kamu belum tersedia untuk filter periode atau
                pencarian ini.
              </p>
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="tabel-nilai-siswa-heading"
              className="overflow-auto max-h-[68vh] w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
            >
              <table className="w-full min-w-[780px] text-left border-separate border-spacing-0 whitespace-nowrap">
                <thead className="sticky top-0 z-20">
                  <tr>
                    <th
                      scope="col"
                      className="px-4 py-3 bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 min-w-[210px] sticky left-0 z-[25] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.2)]"
                    >
                      Mata Pelajaran
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-center bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 w-[76px]"
                    >
                      Tugas 1
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-center bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 w-[76px]"
                    >
                      Tugas 2
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-center bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 w-[76px]"
                    >
                      Tugas 3
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-center bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 w-[76px]"
                    >
                      Tugas 4
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-center bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 w-[86px]"
                    >
                      PSTS
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-center bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 w-[96px]"
                    >
                      {akhirLabel}
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-center bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 w-[86px]"
                    >
                      Ujian Praktik
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-center bg-primary text-white text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-[112px]"
                    >
                      Rata-rata
                    </th>
                  </tr>
                </thead>
                <tbody className="text-xs sm:text-sm">
                  {filteredNilai.map((item, idx) => {
                    const scores = getMapelScores(item);
                    const avg =
                      scores.length > 0
                        ? (scores.reduce((sum, v) => sum + v, 0) / scores.length).toFixed(1)
                        : '-';
                    const predikat = scores.length > 0 ? getPredikat(avg) : null;
                    const mapelName =
                      dataMapel[String(item.id_mapel)]?.nama_mapel || `Mapel ID ${item.id_mapel}`;
                    const rowSolidBg = idx % 2 === 1 ? 'bg-slate-50' : 'bg-white';

                    return (
                      <tr
                        key={item.id_mapel}
                        className={`${rowSolidBg} hover:bg-indigo-50/40 transition-colors`}
                      >
                        <th
                          scope="row"
                          className={`px-4 py-3 font-bold text-gray-900 border-b border-r border-gray-200 sticky left-0 z-10 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] text-left ${rowSolidBg}`}
                        >
                          {mapelName}
                        </th>
                        {[item.tugas1, item.tugas2, item.tugas3, item.tugas4].map((val, tIdx) => (
                          <td
                            key={tIdx}
                            className="px-3 py-3 text-center tabular-nums border-b border-r border-gray-100"
                          >
                            <span
                              className={
                                val !== null && val !== undefined
                                  ? 'font-semibold text-gray-800'
                                  : 'text-gray-300'
                              }
                            >
                              {val !== null && val !== undefined ? val : '-'}
                            </span>
                          </td>
                        ))}
                        <td className="px-3 py-3 text-center tabular-nums border-b border-r border-gray-100">
                          {item.pts !== null ? (
                            <div
                              className="inline-flex items-center justify-center gap-1"
                              title={
                                item.ptsFromCbt
                                  ? `Nilai otomatis dari ${item.ptsCbtInfo?.cbt_nama_ujian || 'Ujian CBT'} (skor asli: ${item.ptsCbtInfo?.cbt_raw_nilai ?? item.pts})`
                                  : undefined
                              }
                            >
                              <span className="font-semibold text-gray-800">{item.pts}</span>
                              {item.ptsFromCbt && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  CBT
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums border-b border-r border-gray-100">
                          {item.pas !== null ? (
                            <div
                              className="inline-flex items-center justify-center gap-1"
                              title={
                                item.pasFromCbt
                                  ? `Nilai otomatis dari ${item.pasCbtInfo?.cbt_nama_ujian || 'Ujian CBT'} (skor asli: ${item.pasCbtInfo?.cbt_raw_nilai ?? item.pas})`
                                  : undefined
                              }
                            >
                              <span className="font-semibold text-gray-800">{item.pas}</span>
                              {item.pasFromCbt && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  CBT
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums border-b border-r border-gray-100">
                          <span
                            className={
                              item.praktik !== null
                                ? 'font-semibold text-emerald-700'
                                : 'text-gray-300'
                            }
                          >
                            {item.praktik !== null ? item.praktik : '-'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center tabular-nums border-b border-gray-100 bg-indigo-50/40">
                          {predikat ? (
                            <div className="inline-flex items-center justify-center gap-2">
                              <span className="font-extrabold text-sm text-primary">{avg}</span>
                              <span
                                className={`w-6 h-6 flex items-center justify-center rounded-md font-bold text-[11px] border ${predikat.warna}`}
                              >
                                {predikat.huruf}
                              </span>
                            </div>
                          ) : (
                            <span className="text-gray-300 font-medium">-</span>
                          )}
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
    </div>
  );
}
