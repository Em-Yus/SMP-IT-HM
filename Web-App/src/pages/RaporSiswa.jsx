import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import { Award, RefreshCw, FileText, Info } from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  extractTpIdsFromNilaiRows,
  buildCapaianKompetensiFromNilaiMapel,
  buildCapaianKompetensiPartsFromNilaiMapel,
  filterMapelForRapor,
  resolveMapelKkm,
  isScoreBelowKkm,
  groupMapelForRapor,
  fetchAllNilaiForRapor,
} from '../utils/nilaiHelper';

export default function RaporSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const fetchSeqRef = useRef(0);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [userData, setUserData] = useState(null);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [raporData, setRaporData] = useState(null);

  useEffect(() => {
    try {
      const session = localStorage.getItem('user_siswa');
      if (session) {
        setUserData(JSON.parse(session));
      } else {
        setIsLoading(false);
      }
    } catch {
      setIsLoading(false);
    }
  }, []);

  const constructRaporData = (
    siswa,
    lembagaData,
    kelasData,
    mapelData,
    nilaiData,
    tpData,
    ekskulData,
    kokuData,
    presensiData,
    catatanData
  ) => {
    const nilaiSiswa = nilaiData || [];
    const filteredMapelData = filterMapelForRapor(mapelData);

    const mapelWithNilai = filteredMapelData.map((m) => {
      const nilaiMapel = nilaiSiswa.filter((n) => String(n.id_mapel) === String(m.id));
      let total = 0;
      let count = 0;

      const slotGroups = [
        ['Tugas 1'],
        ['Tugas 2'],
        ['Tugas 3'],
        ['Tugas 4'],
        ['Tugas'],
        ['PTS', 'PSTS'],
        ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'],
        ['Ujian Praktik', 'Ujian Praktek', 'Praktik', 'Praktek'],
      ];

      slotGroups.forEach((aliases) => {
        const n = nilaiMapel.find((x) => aliases.includes(x.jenis_nilai));
        if (n && n.nilai_siswa !== null && n.nilai_siswa !== undefined && n.nilai_siswa !== '') {
          total += Number(n.nilai_siswa);
          count++;
        }
      });

      const nilaiAkhir = count > 0 ? Math.round(total / count) : null;
      const capaian_kompetensi_parts = buildCapaianKompetensiPartsFromNilaiMapel(
        nilaiMapel,
        tpData
      );
      const capaian_kompetensi = buildCapaianKompetensiFromNilaiMapel(nilaiMapel, tpData);

      return {
        ...m,
        kkm: resolveMapelKkm(m),
        nilai_akhir: nilaiAkhir,
        capaian_kompetensi: capaian_kompetensi || '-',
        capaian_kompetensi_parts,
      };
    });

    const { mapelGroups, mapelWajib, mapelPilihan } = groupMapelForRapor(mapelWithNilai);

    const formatEkskul = (ekskulData || []).map((e) => {
      const desc = e.deskripsi || '';
      const predikatText = e.predikat ? `[Predikat: ${e.predikat}] ` : '';
      const fullKet = `${predikatText}${desc}`.trim();
      return {
        nama_ekskul: e.data_ekskul?.nama_ekskul || 'Ekstrakurikuler',
        keterangan:
          fullKet ||
          (e.predikat ? `Predikat ${e.predikat}` : 'Aktif mengikuti kegiatan ekstrakurikuler.'),
      };
    });

    const formatKoku = (kokuData || []).map((k) => ({
      nama_kegiatan: k.data_kokurikuler?.nama_projek || 'Kokurikuler',
    }));

    const presensi = { sakit: 0, izin: 0, alpha: 0 };
    (presensiData || []).forEach((p) => {
      const st = String(p.status || '').trim().toLowerCase();
      if (st === 'sakit') presensi.sakit++;
      if (st === 'izin') presensi.izin++;
      if (st === 'alpha' || st === 'alpa') presensi.alpha++;
    });

    return {
      siswa,
      lembaga: lembagaData,
      kelas: kelasData,
      waliKelas: { nama: kelasData?.wali_kelas_nama },
      kepalaSekolah: { nama: lembagaData?.kepala_sekolah, nip: lembagaData?.nip_kepsek },
      tahunAjaran: filterTahun,
      semester: filterSemester,
      mapelWithNilai,
      mapelGroups,
      mapelWajib,
      mapelPilihan,
      ekskul: formatEkskul,
      kokurikuler: formatKoku,
      presensi,
      catatanWali: catatanData,
    };
  };

  const fetchRapor = async ({ silent = false } = {}) => {
    if (!userData) return;

    const seq = ++fetchSeqRef.current;
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      const nipd = String(userData.nipd || '').trim();
      const siswaId = userData.id;

      const [siswaRes, lembagaRes, mapelRes, nilaiData] = await Promise.all([
        supabase.from('data_siswa').select('*').eq('nipd', nipd).maybeSingle(),
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase
          .from('data_mapel')
          .select('*, kkm_mapel(kkm_akademik)')
          .not('urutan', 'is', null)
          .order('urutan', { ascending: true }),
        fetchAllNilaiForRapor(supabase, {
          nipds: [nipd],
          tahunAjaran: filterTahun,
          semester: filterSemester,
        }),
      ]);

      if (seq !== fetchSeqRef.current) return;

      const siswa = siswaRes.data || userData;
      const lembagaData = lembagaRes.data || null;
      const mapelData = mapelRes.data || [];
      const tpIds = extractTpIdsFromNilaiRows(nilaiData || []);

      const [kelasRes, tpRes, ekskulRes, kokuRes, presensiRes, catatanRes] = await Promise.all([
        siswa?.kelas
          ? supabase.from('data_kelas').select('*').eq('nama_kelas', siswa.kelas).maybeSingle()
          : Promise.resolve({ data: null }),
        tpIds.length > 0
          ? supabase.from('tujuan_pembelajaran').select('id, tujuan_pembelajaran').in('id', tpIds)
          : Promise.resolve({ data: [] }),
        siswaId
          ? supabase
              .from('anggota_ekskul')
              .select(
                `siswa_id, predikat, deskripsi, data_ekskul!inner ( nama_ekskul, tahun_ajaran, semester )`
              )
              .eq('siswa_id', siswaId)
              .eq('data_ekskul.tahun_ajaran', filterTahun)
              .eq('data_ekskul.semester', filterSemester)
          : Promise.resolve({ data: [] }),
        siswaId
          ? supabase
              .from('anggota_kokurikuler')
              .select(
                `siswa_id, predikat, deskripsi, data_kokurikuler!inner ( nama_projek, tahun_ajaran, semester )`
              )
              .eq('siswa_id', siswaId)
              .eq('data_kokurikuler.tahun_ajaran', filterTahun)
              .eq('data_kokurikuler.semester', filterSemester)
          : Promise.resolve({ data: [] }),
        nipd
          ? supabase
              .from('presensi_siswa')
              .select('nipd, status')
              .eq('nipd', nipd)
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
          : Promise.resolve({ data: [] }),
        nipd
          ? supabase
              .from('catatan_wali')
              .select('*')
              .eq('nipd', nipd)
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      if (seq !== fetchSeqRef.current) return;

      const pData = constructRaporData(
        siswa,
        lembagaData,
        kelasRes.data || null,
        mapelData,
        nilaiData || [],
        tpRes.data || [],
        ekskulRes.data || [],
        kokuRes.data || [],
        presensiRes.data || [],
        catatanRes.data || null
      );

      setRaporData(pData);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Rapor',
        text: err?.message || 'Gagal memuat data rapor. Pastikan koneksi stabil.',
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
    if (userData) {
      fetchRapor({ silent: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userData, filterTahun, filterSemester]);

  const summary = useMemo(() => {
    const items = raporData?.mapelWithNilai || [];
    const graded = items.filter((m) => m.nilai_akhir !== null && m.nilai_akhir !== undefined);
    const avg =
      graded.length > 0
        ? graded.reduce((acc, m) => acc + Number(m.nilai_akhir), 0) / graded.length
        : null;
    const belowCount = graded.filter((m) => isScoreBelowKkm(m.nilai_akhir, m.kkm)).length;
    const totalAbsen =
      (raporData?.presensi?.sakit || 0) +
      (raporData?.presensi?.izin || 0) +
      (raporData?.presensi?.alpha || 0);
    return {
      avg,
      gradedCount: graded.length,
      totalMapel: items.length,
      belowCount,
      totalAbsen,
    };
  }, [raporData]);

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
              <Award className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Rapor Digital
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                Laporan Hasil Belajar per semester • {filterSemester} {filterTahun}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchRapor({ silent: true })}
            disabled={isLoading || isRefreshing || !userData}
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
        {/* KPI Seragam Putih */}
        <section
          aria-label="Ringkasan rapor digital"
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Rata-Rata Nilai Akhir
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-primary tabular-nums">
              {isLoading ? '—' : summary.avg !== null ? summary.avg.toFixed(1) : '-'}
            </p>
            <p className="mt-1 text-xs text-gray-600 tabular-nums">
              {summary.gradedCount} dari {summary.totalMapel} mata pelajaran bernilai
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Ketuntasan KKM
            </p>
            <p
              className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
                summary.belowCount > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {isLoading
                ? '—'
                : summary.gradedCount === 0
                  ? '-'
                  : summary.belowCount > 0
                    ? `${summary.belowCount} < KKM`
                    : 'Tuntas Semua'}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              {summary.belowCount > 0
                ? 'Nilai di bawah KKM ditandai merah'
                : 'Seluruh nilai akhir memenuhi KKM'}
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Total Ketidakhadiran
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-gray-900 tabular-nums">
              {isLoading ? '—' : `${summary.totalAbsen} Hari`}
            </p>
            <p className="mt-1 text-xs text-gray-600 tabular-nums">
              Sakit {raporData?.presensi?.sakit || 0} • Izin {raporData?.presensi?.izin || 0} •
              Tanpa Ket. {raporData?.presensi?.alpha || 0}
            </p>
          </div>
        </section>

        {/* Filter Periode */}
        <section
          aria-label="Filter periode rapor"
          className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-xl">
            <div>
              <label
                htmlFor="rs-filter-tahun"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Tahun Pelajaran
              </label>
              <select
                id="rs-filter-tahun"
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

            <div>
              <label
                htmlFor="rs-filter-semester"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Semester
              </label>
              <select
                id="rs-filter-semester"
                value={filterSemester}
                onChange={(e) => setFilterSemester(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                <option value="Ganjil">Semester Ganjil</option>
                <option value="Genap">Semester Genap</option>
              </select>
            </div>
          </div>
        </section>

        {/* Pratinjau Rapor Digital */}
        {isLoading ? (
          <div
            className="rounded-2xl bg-white border border-gray-200 p-6 space-y-4 shadow-sm"
            aria-busy="true"
            aria-label="Memuat rapor digital"
          >
            <div className="h-8 w-56 rounded-xl bg-gray-200 animate-pulse mx-auto" />
            <div className="h-24 rounded-xl bg-gray-100 animate-pulse" />
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-gray-100 animate-pulse" />
            ))}
          </div>
        ) : raporData ? (
          <section
            aria-label="Detail laporan hasil belajar"
            className="rounded-2xl bg-white border border-gray-200 shadow-sm overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-gray-100 bg-bgSoft/70 flex flex-wrap justify-between items-center gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-bold text-gray-900">Laporan Hasil Belajar</h3>
              </div>
              <span className="text-xs font-semibold text-gray-600 tabular-nums">
                TP {filterTahun} • Semester {filterSemester}
              </span>
            </div>

            <div className="p-5 sm:p-6 space-y-6">
              {/* Identitas Siswa */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl bg-bgSoft/70 border border-gray-200 p-4 text-xs sm:text-sm text-gray-700">
                <div className="space-y-1.5">
                  <div className="flex gap-2">
                    <span className="w-28 text-gray-500 shrink-0">Nama Murid</span>
                    <span className="font-bold text-gray-900 uppercase">
                      : {raporData.siswa?.nama || '-'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-28 text-gray-500 shrink-0">NIS / NISN</span>
                    <span className="font-semibold tabular-nums">
                      : {raporData.siswa?.nipd || '-'} / {raporData.siswa?.nisn || '-'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-28 text-gray-500 shrink-0">Sekolah</span>
                    <span className="font-semibold">: {raporData.lembaga?.nama_lembaga || '-'}</span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex gap-2">
                    <span className="w-28 text-gray-500 shrink-0">Kelas / Fase</span>
                    <span className="font-semibold">
                      : {raporData.kelas?.nama_kelas || raporData.siswa?.kelas || '-'} / Fase D
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-28 text-gray-500 shrink-0">Semester</span>
                    <span className="font-semibold">
                      : {raporData.semester === 'Ganjil' ? '1 (Ganjil)' : '2 (Genap)'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-28 text-gray-500 shrink-0">Tahun Ajaran</span>
                    <span className="font-semibold tabular-nums">: {raporData.tahunAjaran}</span>
                  </div>
                </div>
              </div>

              {/* Nilai Akhir & Capaian Kompetensi */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h4 className="text-sm font-bold text-gray-900 border-l-4 border-primary pl-3">
                    Nilai Akhir &amp; Capaian Kompetensi
                  </h4>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[11px] font-semibold">
                    <span className="w-2 h-2 rounded-sm bg-red-300 border border-red-500 inline-block" />
                    Merah = Di bawah KKM
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-gray-200">
                  <table className="w-full border-collapse text-xs sm:text-sm">
                    <thead className="bg-bgSoft border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-600">
                      <tr>
                        <th scope="col" className="px-3.5 py-3 w-12 text-center">
                          No
                        </th>
                        <th scope="col" className="px-3.5 py-3 text-left min-w-[180px]">
                          Mata Pelajaran
                        </th>
                        <th scope="col" className="px-3.5 py-3 w-24 text-center">
                          Nilai Akhir
                        </th>
                        <th scope="col" className="px-3.5 py-3 text-left min-w-[260px]">
                          Capaian Kompetensi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {(raporData.mapelGroups || []).length > 0 ? (
                        raporData.mapelGroups.map((group, gIdx) => (
                          <React.Fragment key={`grp-${group.kelompok}-${gIdx}`}>
                            <tr className="bg-primaryContainer/40 font-bold text-xs text-primary">
                              <td colSpan={4} className="px-3.5 py-2">
                                {group.kelompok}
                              </td>
                            </tr>
                            {group.items.map((m, i) => {
                              const belowKkm = isScoreBelowKkm(m.nilai_akhir, m.kkm);
                              return (
                                <tr key={`m-${m.id || i}`} className="hover:bg-gray-50/70">
                                  <td className="px-3.5 py-3 text-center align-top text-gray-500 font-medium tabular-nums">
                                    {i + 1}
                                  </td>
                                  <td className="px-3.5 py-3 font-semibold text-gray-900 align-top">
                                    <div>{m.nama_mapel}</div>
                                    <div className="text-[11px] text-gray-500 font-normal tabular-nums mt-0.5">
                                      KKM {m.kkm ?? 75}
                                    </div>
                                  </td>
                                  <td
                                    title={`KKM: ${m.kkm ?? 75}${belowKkm ? ' (Belum mencapai KKM)' : ''}`}
                                    className={`px-3.5 py-3 text-center font-extrabold tabular-nums align-top ${
                                      belowKkm
                                        ? 'bg-red-100 text-red-700'
                                        : m.nilai_akhir !== null && m.nilai_akhir !== undefined
                                          ? 'text-primary'
                                          : 'text-gray-400'
                                    }`}
                                  >
                                    {m.nilai_akhir !== null && m.nilai_akhir !== undefined
                                      ? m.nilai_akhir
                                      : '-'}
                                  </td>
                                  <td className="px-3.5 py-3 text-gray-700 text-xs leading-relaxed align-top">
                                    {m.capaian_kompetensi_parts?.optimal ||
                                    m.capaian_kompetensi_parts?.peningkatan ? (
                                      <div className="space-y-1.5">
                                        {m.capaian_kompetensi_parts.optimal && (
                                          <p className="m-0 indent-0">
                                            {m.capaian_kompetensi_parts.optimal}
                                          </p>
                                        )}
                                        {m.capaian_kompetensi_parts.peningkatan && (
                                          <p className="m-0 indent-0">
                                            {m.capaian_kompetensi_parts.peningkatan}
                                          </p>
                                        )}
                                      </div>
                                    ) : (
                                      m.capaian_kompetensi || '-'
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </React.Fragment>
                        ))
                      ) : (
                        <tr>
                          <td
                            colSpan={4}
                            className="px-4 py-6 text-center italic text-gray-500 text-xs"
                          >
                            Tidak ada data mata pelajaran pada semester ini.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Kokurikuler & Ekstrakurikuler */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div>
                  <h4 className="text-sm font-bold text-gray-900 border-l-4 border-primary pl-3 mb-2.5">
                    Kokurikuler
                  </h4>
                  <div className="rounded-xl bg-gray-50 border border-gray-200 p-4 text-xs sm:text-sm text-gray-700">
                    {raporData.kokurikuler?.length > 0 ? (
                      <ul className="list-disc pl-5 space-y-1">
                        {raporData.kokurikuler.map((k, idx) => (
                          <li key={idx}>{k.nama_kegiatan}</li>
                        ))}
                      </ul>
                    ) : (
                      <span className="italic text-gray-500">
                        Tidak ada catatan kegiatan kokurikuler.
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-bold text-gray-900 border-l-4 border-primary pl-3 mb-2.5">
                    Ekstrakurikuler
                  </h4>
                  <div className="rounded-xl bg-gray-50 border border-gray-200 p-4 text-xs sm:text-sm text-gray-700">
                    {raporData.ekskul?.length > 0 ? (
                      <ul className="space-y-2">
                        {raporData.ekskul.map((e, idx) => (
                          <li key={idx} className="border-b last:border-b-0 border-gray-200 pb-2 last:pb-0">
                            <div className="font-bold text-gray-900">{e.nama_ekskul}</div>
                            <div className="text-xs text-gray-600 mt-0.5">{e.keterangan}</div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="italic text-gray-500">
                        Tidak ada catatan kegiatan ekstrakurikuler.
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Ketidakhadiran */}
              <div>
                <h4 className="text-sm font-bold text-gray-900 border-l-4 border-primary pl-3 mb-2.5">
                  Ketidakhadiran
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs sm:text-sm">
                  <div className="bg-blue-50/70 border border-blue-200 px-4 py-3 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-blue-900">Sakit</span>
                    <span className="font-extrabold text-blue-900 tabular-nums">
                      {raporData.presensi?.sakit || 0} Hari
                    </span>
                  </div>
                  <div className="bg-amber-50/70 border border-amber-200 px-4 py-3 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-amber-900">Izin</span>
                    <span className="font-extrabold text-amber-900 tabular-nums">
                      {raporData.presensi?.izin || 0} Hari
                    </span>
                  </div>
                  <div className="bg-red-50/70 border border-red-200 px-4 py-3 rounded-xl flex justify-between items-center">
                    <span className="font-semibold text-red-900">Tanpa Keterangan</span>
                    <span className="font-extrabold text-red-900 tabular-nums">
                      {raporData.presensi?.alpha || 0} Hari
                    </span>
                  </div>
                </div>
              </div>

              {/* Catatan Wali Kelas & Kenaikan Kelas */}
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-gray-900 border-l-4 border-primary pl-3">
                  Catatan Wali Kelas
                </h4>
                <div className="bg-gray-50 border border-gray-200 p-4 rounded-xl text-xs sm:text-sm text-gray-800 leading-relaxed">
                  {raporData.catatanWali?.catatan || (
                    <span className="italic text-gray-500">
                      Belum ada catatan dari wali kelas pada semester ini.
                    </span>
                  )}
                </div>

                {filterSemester === 'Genap' && raporData.catatanWali?.kenaikan_kelas && (
                  <div className="rounded-xl bg-primaryContainer/60 border border-primary/20 px-4 py-3 text-xs sm:text-sm font-bold text-primary text-center">
                    Keterangan Kenaikan Kelas: {raporData.catatanWali.kenaikan_kelas}
                  </div>
                )}
              </div>

              {/* Info Read-Only */}
              <div className="rounded-xl bg-bgSoft border border-gray-200 px-4 py-3 flex items-start gap-2.5 text-xs text-gray-600">
                <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Rapor digital ini hanya untuk dibaca. Untuk mendapatkan dokumen cetak resmi
                  bertanda tangan, silakan hubungi Wali Kelas kamu.
                </span>
              </div>
            </div>
          </section>
        ) : (
          <div className="rounded-2xl bg-white p-12 border border-gray-200 text-center shadow-sm">
            <Award className="w-12 h-12 mx-auto text-gray-300 mb-3" aria-hidden="true" />
            <h3 className="text-base font-bold text-gray-800">Data Rapor Belum Tersedia</h3>
            <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-md mx-auto">
              Belum ada data rapor pada periode yang dipilih.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
