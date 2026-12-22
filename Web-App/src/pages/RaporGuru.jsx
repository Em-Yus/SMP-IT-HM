import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Award,
  Printer,
  Search,
  RefreshCw,
  BookOpen,
  X,
  Loader2,
  School,
  CheckSquare,
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import RaporPrintView, { buildRaporPrintStyles } from '../components/RaporPrintView';
import SampulIdentitasPrintView, {
  buildSampulIdentitasPrintStyles,
} from '../components/SampulIdentitasPrintView';
import SampulIdentitasModal from '../components/SampulIdentitasModal';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  extractTpIdsFromNilaiRows,
  buildCapaianKompetensiFromNilaiMapel,
  buildCapaianKompetensiPartsFromNilaiMapel,
  extractRaporHarianDanPstsFromNilaiMapel,
  filterMapelForRapor,
  resolveMapelKkm,
  groupMapelForRapor,
  fetchAllNilaiForRapor,
} from '../utils/nilaiHelper';

const PRINT_SECTIONS_STORAGE_KEY = 'smpithm_rapor_print_sections';
const LEGACY_HARIAN_PSTS_KEY = 'smpithm_rapor_include_harian_psts';

const DEFAULT_PRINT_SECTIONS = {
  harianPsts: true,
  hasilBelajar: true,
  pelengkapTtd: true,
};

const PRINT_SECTION_ITEMS = [
  {
    key: 'harianPsts',
    title: 'Nilai Harian & PSTS',
    desc: 'Tabel Nilai Harian 1–4 & PSTS per mata pelajaran',
  },
  {
    key: 'hasilBelajar',
    title: 'Laporan Hasil Belajar',
    desc: 'Nilai Akhir & Capaian Kompetensi tiap mata pelajaran',
  },
  {
    key: 'pelengkapTtd',
    title: 'Pelengkap & TTD',
    desc: 'Kokurikuler, Ekskul, Absensi, Catatan Wali & Tanda Tangan',
  },
];

const readInitialPrintSections = () => {
  try {
    const raw = localStorage.getItem(PRINT_SECTIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const next = {
        harianPsts: parsed?.harianPsts !== false,
        hasilBelajar: parsed?.hasilBelajar !== false,
        pelengkapTtd: parsed?.pelengkapTtd !== false,
      };
      if (next.harianPsts || next.hasilBelajar || next.pelengkapTtd) return next;
    }
    const legacy = localStorage.getItem(LEGACY_HARIAN_PSTS_KEY);
    if (legacy !== null) {
      return { ...DEFAULT_PRINT_SECTIONS, harianPsts: legacy !== 'false' };
    }
  } catch {
    // Abaikan jika localStorage tidak tersedia
  }
  return { ...DEFAULT_PRINT_SECTIONS };
};

export default function RaporGuru() {
  const stickyHeaderRef = useStickyPageHeader();
  const fetchSeqRef = useRef(0);

  const [dataKelas, setDataKelas] = useState([]);
  const [selectedKelasId, setSelectedKelasId] = useState('');

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSections, setSelectedSections] = useState(readInitialPrintSections);

  const [dataSiswa, setDataSiswa] = useState([]);
  const [lembagaInfo, setLembagaInfo] = useState(null);
  const [isInitialKelasLoading, setIsInitialKelasLoading] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Print state
  const [printKind, setPrintKind] = useState('rapor'); // 'rapor' | 'sampul'
  const [isPrinting, setIsPrinting] = useState(false);
  const [isPrintingMassal, setIsPrintingMassal] = useState(false);
  const [printDataList, setPrintDataList] = useState([]);

  // Sampul & Identitas modal/print state
  const [sampulModal, setSampulModal] = useState({ isOpen: false, mode: 'single', siswa: null });
  const [sampulPrintPayload, setSampulPrintPayload] = useState({
    items: [],
    printScope: 'both',
    showFotoSiswa: true,
  });

  const selectedKelasObj = useMemo(
    () => dataKelas.find((k) => String(k.id) === String(selectedKelasId)) || null,
    [dataKelas, selectedKelasId]
  );

  const activeSectionCount = useMemo(
    () => Object.values(selectedSections).filter(Boolean).length,
    [selectedSections]
  );

  const persistSections = (next) => {
    setSelectedSections(next);
    try {
      localStorage.setItem(PRINT_SECTIONS_STORAGE_KEY, JSON.stringify(next));
      localStorage.setItem(LEGACY_HARIAN_PSTS_KEY, next.harianPsts ? 'true' : 'false');
    } catch {
      // Abaikan jika penyimpanan lokal tidak tersedia
    }
  };

  const handleToggleSection = (key, checked) => {
    const next = { ...selectedSections, [key]: checked };
    if (!next.harianPsts && !next.hasilBelajar && !next.pelengkapTtd) {
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'warning',
        title: 'Minimal 1 bagian halaman rapor harus dicentang.',
        showConfirmButton: false,
        timer: 2000,
      });
      return;
    }
    persistSections(next);
  };

  const handleSelectAllSections = () => {
    persistSections({ ...DEFAULT_PRINT_SECTIONS });
  };

  useEffect(() => {
    const fetchKelas = async () => {
      setIsInitialKelasLoading(true);
      try {
        let { data, error } = await supabase
          .from('data_kelas')
          .select('*')
          .order('nama_kelas', { ascending: true });
        if (error) throw error;

        const userSession = localStorage.getItem('user_guru');
        const userPerms = localStorage.getItem('user_permissions');
        let permissions = [];
        if (userPerms) {
          permissions = JSON.parse(userPerms);
        }

        if (userSession) {
          const userObj = JSON.parse(userSession);
          if (userObj && userObj.id) {
            const isAdmin = permissions.includes('*');
            if (!isAdmin) {
              data = (data || []).filter((k) => String(k.wali_kelas_id) === String(userObj.id));
            }
          }
        }
        const list = data || [];
        setDataKelas(list);
        if (list.length > 0) {
          setSelectedKelasId(String(list[0].id));
        }
      } catch (err) {
        console.error(err);
        Swal.fire({
          icon: 'error',
          title: 'Gagal Memuat Kelas',
          text: err?.message || 'Tidak dapat memuat daftar kelas wali.',
          confirmButtonColor: '#1E257F',
        });
      } finally {
        setIsInitialKelasLoading(false);
      }
    };
    fetchKelas();
  }, []);

  const fetchSiswa = async ({ silent = false } = {}) => {
    if (!selectedKelasObj) {
      setDataSiswa([]);
      return;
    }

    const seq = ++fetchSeqRef.current;
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      const [siswaRes, lembagaRes] = await Promise.all([
        supabase
          .from('data_siswa')
          .select('*')
          .eq('kelas', selectedKelasObj.nama_kelas)
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
        lembagaInfo
          ? Promise.resolve({ data: lembagaInfo })
          : supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
      ]);

      if (seq !== fetchSeqRef.current) return;
      if (siswaRes.error) throw siswaRes.error;
      setDataSiswa(siswaRes.data || []);
      if (lembagaRes?.data) setLembagaInfo(lembagaRes.data);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal memuat data siswa.',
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
    if (!isInitialKelasLoading && selectedKelasObj) {
      fetchSiswa({ silent: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInitialKelasLoading, selectedKelasId]);

  const constructPrintData = (
    siswa,
    lembagaData,
    mapelData,
    nilaiData,
    tpData,
    ekskulData,
    kokuData,
    presensiData,
    catatanData
  ) => {
    const targetNipd = String(siswa.nipd || '').trim();
    const nilaiSiswa = (nilaiData || []).filter((n) => String(n.nipd || '').trim() === targetNipd);

    const filteredMapelData = filterMapelForRapor(mapelData);
    const mapelWithNilai = filteredMapelData.map((m) => {
      const nilaiMapel = nilaiSiswa.filter((n) => String(n.id_mapel || '').trim() === String(m.id));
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
      const { nh1, nh2, nh3, nh4, psts } = extractRaporHarianDanPstsFromNilaiMapel(nilaiMapel);
      const capaian_kompetensi_parts = buildCapaianKompetensiPartsFromNilaiMapel(
        nilaiMapel,
        tpData
      );
      const capaian_kompetensi = buildCapaianKompetensiFromNilaiMapel(nilaiMapel, tpData);

      return {
        ...m,
        kkm: resolveMapelKkm(m),
        nilai_harian_1: nh1,
        nilai_harian_2: nh2,
        nilai_harian_3: nh3,
        nilai_harian_4: nh4,
        nilai_psts: psts,
        nilai_akhir: nilaiAkhir,
        capaian_kompetensi,
        capaian_kompetensi_parts,
      };
    });

    const { mapelGroups, mapelWajib, mapelPilihan } = groupMapelForRapor(mapelWithNilai);

    const ekskulSiswa = ekskulData?.filter((e) => Number(e.siswa_id) === Number(siswa.id)) || [];
    const formatEkskul = ekskulSiswa.map((e) => {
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

    const kokuSiswa = kokuData?.filter((k) => Number(k.siswa_id) === Number(siswa.id)) || [];
    const formatKoku = kokuSiswa.map((k) => ({
      nama_kegiatan: k.data_kokurikuler?.nama_projek || 'Kokurikuler',
    }));

    const presensiSiswa = (presensiData || []).filter(
      (p) => String(p.nipd || '').trim() === targetNipd
    );
    const presensi = { sakit: 0, izin: 0, alpha: 0 };
    presensiSiswa.forEach((p) => {
      const st = String(p.status || '').trim().toLowerCase();
      if (st === 'sakit') presensi.sakit++;
      if (st === 'izin') presensi.izin++;
      if (st === 'alpha' || st === 'alpa') presensi.alpha++;
    });

    const catatanSiswa = (catatanData || []).find(
      (c) => String(c.nipd || '').trim() === targetNipd
    );

    return {
      siswa,
      lembaga: lembagaData,
      kelas: selectedKelasObj,
      waliKelas: { nama: selectedKelasObj?.wali_kelas_nama },
      kepalaSekolah: { nama: lembagaData?.kepala_sekolah, nip: lembagaData?.nip_kepsek },
      tahunAjaran: filterTahun,
      semester: filterSemester,
      mapelGroups,
      mapelWajib,
      mapelPilihan,
      ekskul: formatEkskul,
      kokurikuler: formatKoku,
      presensi,
      catatanWali: catatanSiswa,
    };
  };

  const fetchGlobalDataForPrint = async (targetNipds, targetSiswaIds) => {
    const cleanNipds = [
      ...new Set((targetNipds || []).map((n) => String(n || '').trim()).filter(Boolean)),
    ];
    const cleanSiswaIds = [...new Set((targetSiswaIds || []).filter(Boolean))];

    const [lembagaRes, mapelRes, nilaiData] = await Promise.all([
      supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
      supabase
        .from('data_mapel')
        .select('*, kkm_mapel(kkm_akademik)')
        .not('urutan', 'is', null)
        .order('urutan', { ascending: true }),
      fetchAllNilaiForRapor(supabase, {
        nipds: cleanNipds,
        tahunAjaran: filterTahun,
        semester: filterSemester,
      }),
    ]);

    const lembagaData = lembagaRes.data || null;
    const mapelData = mapelRes.data || [];
    const tpIds = extractTpIdsFromNilaiRows(nilaiData);

    const [tpRes, ekskulRes, kokuRes, presensiRes, catatanRes] = await Promise.all([
      tpIds.length > 0
        ? supabase.from('tujuan_pembelajaran').select('id, tujuan_pembelajaran').in('id', tpIds)
        : Promise.resolve({ data: [] }),
      cleanSiswaIds.length > 0
        ? supabase
            .from('anggota_ekskul')
            .select(
              `siswa_id, predikat, deskripsi, data_ekskul!inner ( nama_ekskul, tahun_ajaran, semester )`
            )
            .in('siswa_id', cleanSiswaIds)
            .eq('data_ekskul.tahun_ajaran', filterTahun)
            .eq('data_ekskul.semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanSiswaIds.length > 0
        ? supabase
            .from('anggota_kokurikuler')
            .select(
              `siswa_id, predikat, deskripsi, data_kokurikuler!inner ( nama_projek, tahun_ajaran, semester )`
            )
            .in('siswa_id', cleanSiswaIds)
            .eq('data_kokurikuler.tahun_ajaran', filterTahun)
            .eq('data_kokurikuler.semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanNipds.length > 0
        ? supabase
            .from('presensi_siswa')
            .select('nipd, status')
            .in('nipd', cleanNipds)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanNipds.length > 0
        ? supabase
            .from('catatan_wali')
            .select('*')
            .in('nipd', cleanNipds)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : Promise.resolve({ data: [] }),
    ]);

    return {
      lembagaData,
      mapelData,
      nilaiData,
      tpData: tpRes.data || [],
      ekskulData: ekskulRes.data || [],
      kokuData: kokuRes.data || [],
      presensiData: presensiRes.data || [],
      catatanData: catatanRes.data || [],
    };
  };

  const handleCetakRapor = async (siswa) => {
    setIsPrinting(true);
    try {
      const globals = await fetchGlobalDataForPrint([siswa.nipd], [siswa.id]);
      const pData = constructPrintData(
        siswa,
        globals.lembagaData,
        globals.mapelData,
        globals.nilaiData,
        globals.tpData,
        globals.ekskulData,
        globals.kokuData,
        globals.presensiData,
        globals.catatanData
      );

      setPrintKind('rapor');
      setPrintDataList([pData]);

      setTimeout(() => {
        window.print();
        setIsPrinting(false);
      }, 500);
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mencetak',
        text: err?.message || 'Gagal memuat data rapor lengkap.',
        confirmButtonColor: '#1E257F',
      });
      setIsPrinting(false);
    }
  };

  const handleCetakMassal = async () => {
    if (dataSiswa.length === 0) return;
    setIsPrintingMassal(true);

    await new Promise((r) => setTimeout(r, 100));

    try {
      const targetNipds = dataSiswa.map((s) => s.nipd);
      const targetSiswaIds = dataSiswa.map((s) => s.id);
      const globals = await fetchGlobalDataForPrint(targetNipds, targetSiswaIds);

      const pDataList = dataSiswa.map((siswa) =>
        constructPrintData(
          siswa,
          globals.lembagaData,
          globals.mapelData,
          globals.nilaiData,
          globals.tpData,
          globals.ekskulData,
          globals.kokuData,
          globals.presensiData,
          globals.catatanData
        )
      );

      setPrintKind('rapor');
      setPrintDataList(pDataList);

      setTimeout(() => {
        window.print();
        setIsPrintingMassal(false);
      }, 1000);
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mencetak Massal',
        text: err?.message || 'Gagal memuat data rapor massal.',
        confirmButtonColor: '#1E257F',
      });
      setIsPrintingMassal(false);
    }
  };

  const handleOpenSampulModal = async (mode, siswa = null) => {
    if (!lembagaInfo) {
      try {
        const { data } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
        if (data) setLembagaInfo(data);
      } catch (err) {
        console.error(err);
      }
    }
    setSampulModal({ isOpen: true, mode, siswa });
  };

  const handleConfirmPrintSampul = ({ items, printScope, showFotoSiswa }) => {
    if (!items || items.length === 0) return;
    setPrintKind('sampul');
    setSampulPrintPayload({ items, printScope, showFotoSiswa });
    setSampulModal((prev) => ({ ...prev, isOpen: false }));
    setTimeout(() => {
      window.print();
    }, items.length > 5 ? 700 : 350);
  };

  const filteredSiswa = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataSiswa;
    return dataSiswa.filter(
      (s) =>
        String(s.nama || '').toLowerCase().includes(q) ||
        String(s.nipd || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q)
    );
  }, [dataSiswa, searchQuery]);

  const showSkeleton = isInitialKelasLoading || isLoading;
  const isBusyPrinting = isPrinting || isPrintingMassal;

  return (
    <>
      <div className="min-h-full bg-bgSoft print:hidden">
        {/* Sticky Page Header (Standar SMP IT HM 4B) */}
        <header
          ref={stickyHeaderRef}
          className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
        >
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 lg:gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                  Cetak Rapor Siswa
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                  Atur bagian halaman rapor yang dicetak, lalu cetak satuan atau massal sekelas
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
              <button
                type="button"
                onClick={() => fetchSiswa({ silent: true })}
                disabled={!selectedKelasObj || showSkeleton || isRefreshing || isBusyPrinting}
                aria-busy={isRefreshing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`}
                  aria-hidden="true"
                />
                <span>{isRefreshing ? 'Memuat...' : 'Muat Ulang'}</span>
              </button>

              {dataSiswa.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => handleOpenSampulModal('massal')}
                    disabled={isBusyPrinting}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-primary/30 text-primary hover:bg-primaryContainer/50 text-xs font-bold transition disabled:opacity-50"
                  >
                    <BookOpen className="w-4 h-4" aria-hidden="true" />
                    <span>Massal Sampul &amp; Identitas</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCetakMassal}
                    disabled={isBusyPrinting}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                  >
                    {isPrintingMassal ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Printer className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{isPrintingMassal ? 'Menyiapkan...' : 'Cetak Massal Rapor'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </header>

        <div className="space-y-6 pb-8">
          {/* KPI Seragam Putih */}
          <section
            aria-label="Ringkasan cetak rapor"
            className="grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Periode Rapor
              </p>
              <p className="mt-1.5 text-lg sm:text-xl font-extrabold text-primary tabular-nums truncate">
                {filterTahun} • {filterSemester}
              </p>
              <p className="mt-1 text-xs text-gray-600 truncate">
                {selectedKelasObj
                  ? `Kelas ${selectedKelasObj.nama_kelas}${selectedKelasObj.wali_kelas_nama ? ` — ${selectedKelasObj.wali_kelas_nama}` : ''}`
                  : 'Pilih kelas wali terlebih dahulu'}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Total Siswa Aktif
              </p>
              <p className="mt-1.5 text-2xl font-extrabold text-gray-900 tabular-nums">
                {showSkeleton ? '—' : dataSiswa.length}
              </p>
              <p className="mt-1 text-xs text-gray-600">Siap dicetak satuan maupun massal</p>
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Bagian Rapor Dicetak
              </p>
              <p className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {activeSectionCount} / 3
              </p>
              <p className="mt-1 text-xs text-gray-600">
                Tersimpan otomatis di perangkat lokal ini
              </p>
            </div>
          </section>

          {/* Kartu Filter + Ceklis Halaman Rapor */}
          <section
            aria-label="Filter dan pengaturan halaman cetak rapor"
            className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm space-y-5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
              <div className="lg:col-span-3">
                <label
                  htmlFor="rapor-filter-tahun"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Tahun Pelajaran
                </label>
                <select
                  id="rapor-filter-tahun"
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

              <div className="lg:col-span-3">
                <label
                  htmlFor="rapor-filter-semester"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Semester
                </label>
                <select
                  id="rapor-filter-semester"
                  value={filterSemester}
                  onChange={(e) => setFilterSemester(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
                >
                  <option value="Ganjil">Semester Ganjil</option>
                  <option value="Genap">Semester Genap</option>
                </select>
              </div>

              <div className="lg:col-span-3">
                <label
                  htmlFor="rapor-filter-kelas"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Kelas Wali
                </label>
                <select
                  id="rapor-filter-kelas"
                  value={selectedKelasId}
                  disabled={isInitialKelasLoading}
                  onChange={(e) => setSelectedKelasId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-60"
                >
                  <option value="">-- Pilih Kelas --</option>
                  {dataKelas.map((k) => (
                    <option key={k.id} value={String(k.id)}>
                      Kelas {k.nama_kelas}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-3">
                <label
                  htmlFor="rapor-search-siswa"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Cari Siswa
                </label>
                <search className="relative">
                  <Search
                    className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="rapor-search-siswa"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nama / NIPD / NISN..."
                    className="w-full min-h-[42px] pl-9 pr-8 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-xs sm:text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </search>
              </div>
            </div>

            {/* Ceklis 3 Bagian Halaman Cetak Rapor (Tersimpan Lokal) */}
            <fieldset className="pt-4 border-t border-gray-100">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <legend className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                  <CheckSquare className="w-4 h-4 text-primary" aria-hidden="true" />
                  <span>Ceklis Halaman yang Dicantumkan Saat Cetak Rapor</span>
                </legend>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-gray-500">
                    Disimpan lokal • minimal 1 bagian aktif
                  </span>
                  {activeSectionCount < 3 && (
                    <button
                      type="button"
                      onClick={handleSelectAllSections}
                      className="text-xs font-bold text-primary hover:underline"
                    >
                      Pilih Semua
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {PRINT_SECTION_ITEMS.map((item) => {
                  const checked = Boolean(selectedSections[item.key]);
                  const checkboxId = `rapor-section-${item.key}`;
                  return (
                    <label
                      key={item.key}
                      htmlFor={checkboxId}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border transition cursor-pointer select-none ${
                        checked
                          ? 'bg-primaryContainer/50 border-primary/40'
                          : 'bg-gray-50/70 border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => handleToggleSection(item.key, e.target.checked)}
                        style={{ accentColor: '#1E257F' }}
                        className="mt-0.5 w-4 h-4 rounded shrink-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-gray-900 leading-snug">
                          {item.title}
                        </div>
                        <p className="text-[11px] text-gray-600 mt-0.5 leading-relaxed">
                          {item.desc}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </section>

          {/* Tabel Daftar Siswa (Standar 4G #1: Sticky Page Thead) */}
          <section
            aria-label="Daftar siswa cetak rapor"
            className="rounded-2xl bg-white border border-gray-200 shadow-sm overflow-clip"
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 bg-bgSoft/70 flex flex-wrap justify-between items-center gap-2">
              <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
                <School className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>
                  {selectedKelasObj
                    ? `Daftar Siswa — Kelas ${selectedKelasObj.nama_kelas}`
                    : 'Daftar Siswa'}
                </span>
              </h3>
              <span className="text-xs font-semibold text-gray-600 tabular-nums">
                Menampilkan {filteredSiswa.length} dari {dataSiswa.length} siswa
              </span>
            </div>

            {showSkeleton ? (
              <div className="p-5 space-y-3" aria-busy="true" aria-label="Memuat daftar siswa">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-14 rounded-xl bg-gray-100 animate-pulse" />
                ))}
              </div>
            ) : !selectedKelasObj ? (
              <div className="p-14 text-center text-gray-500">
                <School className="w-10 h-10 mx-auto text-gray-300 mb-2" aria-hidden="true" />
                <p className="text-sm font-bold text-gray-700">Belum ada kelas yang dipilih</p>
                <p className="text-xs text-gray-500 mt-1">
                  Pilih kelas wali pada filter di atas untuk menampilkan daftar siswa.
                </p>
              </div>
            ) : filteredSiswa.length === 0 ? (
              <div className="p-14 text-center text-gray-500">
                <Search className="w-9 h-9 mx-auto text-gray-300 mb-2" aria-hidden="true" />
                <p className="text-sm font-bold text-gray-700">Data siswa tidak ditemukan</p>
                <p className="text-xs text-gray-500 mt-1">
                  {dataSiswa.length === 0
                    ? `Belum ada siswa aktif di Kelas ${selectedKelasObj.nama_kelas}.`
                    : 'Coba ubah kata kunci pencarian Anda.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto lg:overflow-visible">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky-page-thead bg-bgSoft border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-600">
                    <tr>
                      <th scope="col" className="px-4 py-3.5 text-center w-14">
                        No
                      </th>
                      <th scope="col" className="px-4 py-3.5">
                        Nama Siswa
                      </th>
                      <th scope="col" className="px-4 py-3.5 w-48">
                        NIPD / NISN
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-center w-80">
                        Aksi Cetak
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredSiswa.map((siswa, idx) => (
                      <tr
                        key={siswa.id}
                        className="hover:bg-primaryContainer/20 transition-colors"
                      >
                        <td className="px-4 py-3.5 text-center font-semibold text-gray-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3.5 font-bold text-sm text-gray-900">
                          {siswa.nama}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-gray-600 tabular-nums">
                          {siswa.nipd || '-'} / {siswa.nisn || '-'}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <div className="flex flex-wrap justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenSampulModal('single', siswa)}
                              disabled={isBusyPrinting}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primaryContainer/60 hover:bg-primaryContainer text-primary border border-primary/20 text-xs font-bold transition disabled:opacity-50"
                            >
                              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Sampul &amp; Identitas</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCetakRapor(siswa)}
                              disabled={isBusyPrinting}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                            >
                              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Cetak Rapor</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Centered Floating Overlay saat menyiapkan dokumen cetak (Standar 4A) */}
        {isBusyPrinting && (
          <div
            role="status"
            aria-live="polite"
            className="fixed inset-0 z-50 bg-slate-900/25 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl px-6 py-5 flex items-center gap-3.5">
              <Loader2 className="w-5 h-5 animate-spin text-primary shrink-0" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold text-gray-900">
                  {isPrintingMassal ? 'Menyiapkan Cetak Massal Rapor' : 'Menyiapkan Dokumen Rapor'}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  Mengumpulkan nilai, capaian TP, kehadiran, dan catatan wali...
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Pratinjau & Edit Cepat Sampul & Identitas */}
      <SampulIdentitasModal
        isOpen={sampulModal.isOpen}
        onClose={() => setSampulModal((prev) => ({ ...prev, isOpen: false }))}
        mode={sampulModal.mode}
        siswa={sampulModal.siswa}
        siswaList={dataSiswa}
        kelasObj={selectedKelasObj}
        lembaga={lembagaInfo}
        onConfirmPrint={handleConfirmPrintSampul}
      />

      {/* Hidden container for print view, visible only when printing */}
      {printKind === 'rapor' && printDataList.length > 0 && (
        <style>{buildRaporPrintStyles(printDataList)}</style>
      )}
      {printKind === 'sampul' && sampulPrintPayload.items.length > 0 && (
        <style>{buildSampulIdentitasPrintStyles()}</style>
      )}
      <div className="hidden print:block bg-white w-full">
        {printKind === 'rapor' ? (
          printDataList.map((data, idx) => (
            <RaporPrintView
              key={idx}
              data={data}
              studentIndex={idx}
              selectedSections={selectedSections}
            />
          ))
        ) : (
          <SampulIdentitasPrintView
            items={sampulPrintPayload.items}
            printScope={sampulPrintPayload.printScope}
            showFotoSiswa={sampulPrintPayload.showFotoSiswa}
          />
        )}
      </div>
    </>
  );
}
