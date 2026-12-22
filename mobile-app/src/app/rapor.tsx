import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  DeviceEventEmitter,
  RefreshControl,
  Modal,
  TextInput,
  Switch,
  StatusBar,
  Animated,
} from 'react-native';
import { supabase } from '../../services/supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import {
  ChevronLeft,
  Printer,
  Search,
  BookOpen,
  X,
  RotateCcw,
  Users,
  RefreshCw,
  Check,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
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
  isScoreBelowKkm,
  groupMapelForRapor,
  fetchAllNilaiForRapor,
} from '../utils/nilaiHelper';
import {
  SampulPrintScope,
  buildIdentitasData,
  generateSampulIdentitasHtml,
  loadIdentitasOverrides,
  saveIdentitasOverrides,
  readAllIdentitasOverrides,
  getStudentOverrideKey,
} from '../utils/sampulIdentitasHelper';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

type PrintSections = {
  harianPsts: boolean;
  hasilBelajar: boolean;
  pelengkapTtd: boolean;
};

const PRINT_SECTIONS_STORAGE_KEY = 'smpithm_rapor_print_sections';
const LEGACY_HARIAN_PSTS_KEY = 'smpithm_rapor_include_harian_psts';

const DEFAULT_PRINT_SECTIONS: PrintSections = {
  harianPsts: true,
  hasilBelajar: true,
  pelengkapTtd: true,
};

const PRINT_SECTION_ITEMS: { key: keyof PrintSections; title: string; desc: string }[] = [
  {
    key: 'harianPsts',
    title: 'Nilai Harian & PSTS',
    desc: 'Tabel Nilai Harian 1–4 & PSTS',
  },
  {
    key: 'hasilBelajar',
    title: 'Laporan Hasil Belajar',
    desc: 'Nilai Akhir & Capaian Kompetensi',
  },
  {
    key: 'pelengkapTtd',
    title: 'Pelengkap & TTD',
    desc: 'Kokurikuler, Ekskul, Absensi, Catatan & TTD',
  },
];

export default function RaporGuru() {
  const insets = useSafeAreaInsets();
  const { keyboardHeight } = useKeyboardInset();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;
  const fetchSeqRef = useRef(0);
  const bottomSafe = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 16);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSections, setSelectedSections] = useState<PrintSections>({
    ...DEFAULT_PRINT_SECTIONS,
  });

  const [dataKelas, setDataKelas] = useState<any[]>([]);
  const [selectedKelasId, setSelectedKelasId] = useState('');

  const [dataSiswa, setDataSiswa] = useState<any[]>([]);
  const [lembagaInfo, setLembagaInfo] = useState<any>(null);
  const [isInitialKelasLoading, setIsInitialKelasLoading] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [printingLabel, setPrintingLabel] = useState('Menyiapkan PDF Rapor...');

  // Modal Sampul & Identitas
  const [sampulModalOpen, setSampulModalOpen] = useState(false);
  const [sampulModalMode, setSampulModalMode] = useState<'single' | 'massal'>('single');
  const [sampulTargetSiswa, setSampulTargetSiswa] = useState<any>(null);
  const [sampulScope, setSampulScope] = useState<SampulPrintScope>('both');
  const [sampulShowFoto, setSampulShowFoto] = useState(true);
  const [sampulForm, setSampulForm] = useState<Record<string, string>>({});
  const [massalDiKelas, setMassalDiKelas] = useState('VII');
  const [massalTanggalDiterima, setMassalTanggalDiterima] = useState('');

  const selectedKelasObj = useMemo(
    () => dataKelas.find((k) => String(k.id) === String(selectedKelasId)) || null,
    [dataKelas, selectedKelasId]
  );

  const activeSectionCount = useMemo(
    () => Object.values(selectedSections).filter(Boolean).length,
    [selectedSections]
  );

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(skeletonAnim, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [skeletonAnim]);

  useEffect(() => {
    fetchMasterData();
    (async () => {
      try {
        const savedJson = await AsyncStorage.getItem(PRINT_SECTIONS_STORAGE_KEY);
        if (savedJson) {
          const parsed = JSON.parse(savedJson);
          const next: PrintSections = {
            harianPsts: parsed?.harianPsts !== false,
            hasilBelajar: parsed?.hasilBelajar !== false,
            pelengkapTtd: parsed?.pelengkapTtd !== false,
          };
          if (next.harianPsts || next.hasilBelajar || next.pelengkapTtd) {
            setSelectedSections(next);
            return;
          }
        }
        const legacy = await AsyncStorage.getItem(LEGACY_HARIAN_PSTS_KEY);
        if (legacy !== null) {
          setSelectedSections({ ...DEFAULT_PRINT_SECTIONS, harianPsts: legacy !== 'false' });
        }
      } catch {
        // Abaikan jika penyimpanan lokal gagal
      }
    })();

    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      fetchMasterData();
    });

    return () => listener.remove();
  }, []);

  const persistSections = async (next: PrintSections) => {
    setSelectedSections(next);
    try {
      await AsyncStorage.setItem(PRINT_SECTIONS_STORAGE_KEY, JSON.stringify(next));
      await AsyncStorage.setItem(LEGACY_HARIAN_PSTS_KEY, next.harianPsts ? 'true' : 'false');
    } catch {
      // Abaikan jika penyimpanan lokal gagal
    }
  };

  const handleToggleSection = (key: keyof PrintSections) => {
    const next: PrintSections = { ...selectedSections, [key]: !selectedSections[key] };
    if (!next.harianPsts && !next.hasilBelajar && !next.pelengkapTtd) {
      Alert.alert('Perhatian', 'Minimal 1 bagian halaman rapor harus dicentang.');
      return;
    }
    persistSections(next);
  };

  const fetchMasterData = async () => {
    setIsInitialKelasLoading(true);
    try {
      let { data, error } = await supabase
        .from('data_kelas')
        .select('*')
        .order('nama_kelas', { ascending: true });
      if (error) throw error;

      const userSession = await AsyncStorage.getItem('user_guru');
      const userPerms = await AsyncStorage.getItem('user_permissions');
      let permissions: string[] = [];
      if (userPerms) permissions = JSON.parse(userPerms);

      if (userSession) {
        const userObj = JSON.parse(userSession);
        if (userObj?.id) {
          const isAdmin = permissions.includes('*');
          if (!isAdmin) {
            data = data?.filter((k) => String(k.wali_kelas_id) === String(userObj.id)) || [];
          }
        }
      }
      const list = data || [];
      setDataKelas(list);
      if (list.length > 0) {
        setSelectedKelasId((prev) =>
          prev && list.some((k) => String(k.id) === prev) ? prev : String(list[0].id)
        );
      }
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', err?.message || 'Gagal memuat daftar kelas.');
    } finally {
      setIsInitialKelasLoading(false);
    }
  };

  const fetchSiswa = async () => {
    if (!selectedKelasObj) {
      setDataSiswa([]);
      return;
    }

    const seq = ++fetchSeqRef.current;
    setIsLoading(true);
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
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      console.error(err);
      Alert.alert('Error', `Gagal memuat data siswa: ${err?.message || ''}`);
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(fetchSiswa);

  useEffect(() => {
    if (!isInitialKelasLoading && selectedKelasObj) {
      fetchSiswa();
    }
  }, [isInitialKelasLoading, selectedKelasId]);

  const fetchGlobalDataForPrint = async (targetNipds: string[], targetSiswaIds: string[]) => {
    const cleanNipds = [...new Set((targetNipds || []).map(n => String(n || '').trim()).filter(Boolean))];
    const cleanSiswaIds = [...new Set((targetSiswaIds || []).filter(Boolean))];

    const [lembagaRes, mapelRes, nilaiData] = await Promise.all([
      supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
      supabase
        .from('data_mapel')
        .select('*, kkm_mapel(kkm_akademik)')
        .not('urutan', 'is', null)
        .order('urutan', { ascending: true }),
      fetchAllNilaiForRapor(supabase, { nipds: cleanNipds, tahunAjaran: filterTahun, semester: filterSemester }),
    ]);

    const lembagaData = lembagaRes.data || null;
    const mapelData = mapelRes.data || [];

    const tpIds = extractTpIdsFromNilaiRows(nilaiData || []);

    const [tpRes, ekskulRes, kokuRes, presensiRes, catatanRes] = await Promise.all([
      tpIds.length > 0
        ? supabase.from('tujuan_pembelajaran').select('id, tujuan_pembelajaran').in('id', tpIds)
        : Promise.resolve({ data: [] }),
      cleanSiswaIds.length > 0
        ? supabase.from('anggota_ekskul')
            .select(`siswa_id, predikat, deskripsi, data_ekskul!inner ( nama_ekskul, tahun_ajaran, semester )`)
            .in('siswa_id', cleanSiswaIds)
            .eq('data_ekskul.tahun_ajaran', filterTahun)
            .eq('data_ekskul.semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanSiswaIds.length > 0
        ? supabase.from('anggota_kokurikuler')
            .select(`siswa_id, predikat, deskripsi, data_kokurikuler!inner ( nama_projek, tahun_ajaran, semester )`)
            .in('siswa_id', cleanSiswaIds)
            .eq('data_kokurikuler.tahun_ajaran', filterTahun)
            .eq('data_kokurikuler.semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanNipds.length > 0
        ? supabase.from('presensi_siswa')
            .select('nipd, status')
            .in('nipd', cleanNipds)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanNipds.length > 0
        ? supabase.from('catatan_wali')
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

  const generateHTML = (
    siswa: any,
    globals: any,
    kelasObj: any,
    sections: PrintSections = DEFAULT_PRINT_SECTIONS
  ) => {
    const showHarianPsts = Boolean(sections.harianPsts);
    const showHasilBelajar = Boolean(sections.hasilBelajar);
    const showPelengkapTtd = Boolean(sections.pelengkapTtd);
    const { lembagaData, mapelData, nilaiData, tpData, ekskulData, kokuData, presensiData, catatanData } = globals;

    const targetNipd = String(siswa.nipd || '').trim();
    const nilaiSiswa = (nilaiData || []).filter((n: any) => String(n.nipd || '').trim() === targetNipd);
    
    const filteredMapelData = filterMapelForRapor(mapelData || []);
    const mapelWithNilai = filteredMapelData.map((m: any) => {
      const nilaiMapel = nilaiSiswa.filter((n: any) => String(n.id_mapel || '').trim() === String(m.id));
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

      slotGroups.forEach(aliases => {
        const n = nilaiMapel.find((x: any) => aliases.includes(x.jenis_nilai));
        if (n && n.nilai_siswa !== null && n.nilai_siswa !== undefined && n.nilai_siswa !== '') {
          total += Number(n.nilai_siswa);
          count++;
        }
      });

      const nilaiAkhir = count > 0 ? Math.round(total / count) : null;
      const { nh1, nh2, nh3, nh4, psts } = extractRaporHarianDanPstsFromNilaiMapel(nilaiMapel);
      const capaian_kompetensi_parts = buildCapaianKompetensiPartsFromNilaiMapel(nilaiMapel, tpData);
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

    const { mapelGroups } = groupMapelForRapor(mapelWithNilai);

    const ekskulSiswa = (ekskulData || []).filter((e: any) => Number(e.siswa_id) === Number(siswa.id));
    const kokuSiswa = (kokuData || []).filter((k: any) => Number(k.siswa_id) === Number(siswa.id));
    
    const presensiSiswa = (presensiData || []).filter((p: any) => String(p.nipd || '').trim() === targetNipd);
    const presensi = { sakit: 0, izin: 0, alpha: 0 };
    presensiSiswa.forEach((p: any) => {
      const st = String(p.status || '').trim().toLowerCase();
      if (st === 'sakit') presensi.sakit++;
      if (st === 'izin') presensi.izin++;
      if (st === 'alpha' || st === 'alpa') presensi.alpha++;
    });

    const catatanSiswa = (catatanData || []).find((c: any) => String(c.nipd || '').trim() === targetNipd);

    const escapeHtml = (val: any) =>
      String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const escapeCssString = (val: any) =>
      String(val ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r?\n/g, ' ')
        .trim();

    const formatScoreCell = (val: any) => (val !== null && val !== undefined && val !== '' ? String(val) : '-');

    const getScoreTdClass = (val: any, kkm: number, extraClass = '') => {
      const below = isScoreBelowKkm(val, kkm);
      return `border border-black px-2 py-1 text-center align-top ${extraClass} ${below ? 'cell-below-kkm' : ''}`.trim();
    };

    const renderCapaianHtml = (m: any) => {
      const parts: string[] = [];
      if (m?.capaian_kompetensi_parts) {
        if (m.capaian_kompetensi_parts.optimal) parts.push(m.capaian_kompetensi_parts.optimal);
        if (m.capaian_kompetensi_parts.peningkatan) parts.push(m.capaian_kompetensi_parts.peningkatan);
      } else if (m?.capaian_kompetensi) {
        String(m.capaian_kompetensi)
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((s) => parts.push(s));
      }
      if (parts.length === 0) return '-';
      return parts
        .map(
          (paragraph, pIdx) =>
            `<p style="margin: 0${pIdx < parts.length - 1 ? ' 0 6px 0' : ''}; text-indent: 0; line-height: 1.4;">${escapeHtml(paragraph)}</p>`
        )
        .join('');
    };

    const renderHarianRow = (m: any, index: number) => {
      const kkm = m.kkm ?? resolveMapelKkm(m);
      return `
      <tr>
        <td class="border border-black px-2 py-1 text-center align-top">${index + 1}</td>
        <td class="border border-black px-2 py-1 align-top">${escapeHtml(m.nama_mapel)}</td>
        <td class="${getScoreTdClass(m.nilai_harian_1, kkm)}">${formatScoreCell(m.nilai_harian_1)}</td>
        <td class="${getScoreTdClass(m.nilai_harian_2, kkm)}">${formatScoreCell(m.nilai_harian_2)}</td>
        <td class="${getScoreTdClass(m.nilai_harian_3, kkm)}">${formatScoreCell(m.nilai_harian_3)}</td>
        <td class="${getScoreTdClass(m.nilai_harian_4, kkm)}">${formatScoreCell(m.nilai_harian_4)}</td>
        <td class="${getScoreTdClass(m.nilai_psts, kkm, 'font-semibold')}">${formatScoreCell(m.nilai_psts)}</td>
      </tr>
    `;
    };

    const renderMapelRow = (m: any, index: number) => {
      const kkm = m.kkm ?? resolveMapelKkm(m);
      return `
      <tr>
        <td class="border border-black px-2 py-1 text-center align-top">${index + 1}</td>
        <td class="border border-black px-2 py-1 align-top">${escapeHtml(m.nama_mapel)}</td>
        <td class="${getScoreTdClass(m.nilai_akhir, kkm, 'font-semibold')}">${formatScoreCell(m.nilai_akhir)}</td>
        <td class="border border-black px-2 py-1 align-top text-justify text-sm">${renderCapaianHtml(m)}</td>
      </tr>
    `;
    };

    const identitasHtml = `
      <div class="mb-4">
        <table class="w-full text-sm">
          <tr>
            <td class="w-32 py-0.5">Nama Murid</td><td class="w-4 py-0.5">:</td><td class="py-0.5 uppercase font-semibold">${escapeHtml(siswa?.nama)}</td>
            <td class="w-32 py-0.5 pl-4">Kelas</td><td class="w-4 py-0.5">:</td><td class="py-0.5">${escapeHtml(kelasObj?.nama_kelas || '-')}</td>
          </tr>
          <tr>
            <td class="py-0.5">NIS/NISN</td><td class="py-0.5">:</td><td class="py-0.5">${escapeHtml(siswa?.nipd)} / ${escapeHtml(siswa?.nisn)}</td>
            <td class="py-0.5 pl-4">Fase</td><td class="py-0.5">:</td><td class="py-0.5">D</td>
          </tr>
          <tr>
            <td class="py-0.5">Sekolah</td><td class="py-0.5">:</td><td class="py-0.5">${escapeHtml(lembagaData?.nama_lembaga || '')}</td>
            <td class="py-0.5 pl-4">Semester</td><td class="py-0.5">:</td><td class="py-0.5">${filterSemester === 'Ganjil' ? '1 (Ganjil)' : '2 (Genap)'}</td>
          </tr>
          <tr>
            <td class="py-0.5 align-top">Alamat</td><td class="py-0.5 align-top">:</td><td class="py-0.5 capitalize">${escapeHtml(lembagaData?.alamat || '')}</td>
            <td class="py-0.5 pl-4 align-top">Tahun Ajaran</td><td class="py-0.5 align-top">:</td><td class="py-0.5 align-top">${escapeHtml(filterTahun)}</td>
          </tr>
        </table>
      </div>
    `;

    const footerLeftCss = escapeCssString(
      `${kelasObj?.nama_kelas || '-'} | ${String(siswa?.nama || '').toUpperCase()} | ${siswa?.nipd || '-'}`
    );

    const dateString = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const lokasi = lembagaData?.alamat?.split('Kec.')[0]?.split('Desa ')[1]?.trim() || 'Subang';

    const html = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Rapor ${escapeHtml(siswa.nama)}</title>
          <script src="https://cdn.tailwindcss.com"></script>
          <style>
              @font-face {
                font-family: 'AmiriArabic';
                src: local('Amiri'), local('Traditional Arabic'), local('Geeza Pro'), url('https://cdn.jsdelivr.net/npm/@fontsource/amiri@5.3.0/files/amiri-arabic-400-normal.woff2') format('woff2');
                font-weight: 100 500;
                font-style: normal;
                size-adjust: 150%;
                unicode-range: U+0600-06FF, U+0750-077F, U+0870-08FF, U+FB50-FDFF, U+FE70-FEFF;
              }
              @font-face {
                font-family: 'AmiriArabic';
                src: local('Amiri Bold'), local('Amiri'), url('https://cdn.jsdelivr.net/npm/@fontsource/amiri@5.3.0/files/amiri-arabic-700-normal.woff2') format('woff2');
                font-weight: 600 900;
                font-style: normal;
                size-adjust: 150%;
                unicode-range: U+0600-06FF, U+0750-077F, U+0870-08FF, U+FB50-FDFF, U+FE70-FEFF;
              }
              @page {
                size: A4 portrait;
                margin: 15mm 15mm 24mm 15mm;
                @top-left { content: ""; }
                @top-center { content: ""; }
                @top-right { content: ""; }
                @bottom-left {
                  content: "${footerLeftCss}";
                  font-family: 'AmiriArabic', Arial, Helvetica, sans-serif;
                  font-size: 9pt;
                  color: #000000;
                  border-top: 1.5px solid #000000;
                  vertical-align: top;
                  padding-top: 4pt;
                  margin-top: 4mm;
                  margin-bottom: 10mm;
                  white-space: nowrap;
                }
                @bottom-center {
                  content: "";
                  border-top: 1.5px solid #000000;
                  vertical-align: top;
                  padding-top: 4pt;
                  margin-top: 4mm;
                  margin-bottom: 10mm;
                }
                @bottom-right {
                  content: "Halaman : " counter(page);
                  font-family: 'AmiriArabic', Arial, Helvetica, sans-serif;
                  font-size: 9pt;
                  color: #000000;
                  border-top: 1.5px solid #000000;
                  vertical-align: top;
                  padding-top: 4pt;
                  margin-top: 4mm;
                  margin-bottom: 10mm;
                  white-space: nowrap;
                }
              }
              html, body, table, th, td, p, div, span, h1, h2, h3, li {
                font-family: 'AmiriArabic', Arial, Helvetica, sans-serif !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .cell-below-kkm {
                background-color: #fee2e2 !important;
                color: #b91c1c !important;
                font-weight: 700 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              body { font-size: 10.5pt; line-height: 1.45; margin: 0; }
              .section-break { break-before: page; page-break-before: always; }
              thead { display: table-header-group; }
              tr, .avoid-break { break-inside: avoid; page-break-inside: avoid; }
          </style>
      </head>
      <body class="bg-white text-black">
          ${showHarianPsts ? `
          <!-- Bagian 1 (Halaman 1): Nilai Harian 1-4 & PSTS -->
          <div>
              ${identitasHtml}

              <h2 class="text-center font-bold text-lg mb-4 mt-6">LAPORAN NILAI HARIAN DAN PSTS</h2>

              <table class="w-full border-collapse border border-black text-sm mb-4">
                  <thead>
                      <tr class="bg-gray-100 font-bold">
                          <th rowspan="2" class="border border-black py-1.5 w-10 text-center align-middle">No</th>
                          <th rowspan="2" class="border border-black py-1.5 text-center align-middle">Mata Pelajaran</th>
                          <th colspan="4" class="border border-black py-1.5 text-center">Nilai Harian</th>
                          <th rowspan="2" class="border border-black py-1.5 w-16 text-center align-middle">PSTS</th>
                      </tr>
                      <tr class="bg-gray-100 font-bold">
                          <th class="border border-black py-1 w-14 text-center">1</th>
                          <th class="border border-black py-1 w-14 text-center">2</th>
                          <th class="border border-black py-1 w-14 text-center">3</th>
                          <th class="border border-black py-1 w-14 text-center">4</th>
                      </tr>
                  </thead>
                  <tbody>
                      ${mapelGroups.length > 0
                        ? mapelGroups.map((group) => `
                          <tr><td colspan="7" class="border border-black px-2 py-1 font-bold bg-gray-50">${escapeHtml(group.kelompok)}</td></tr>
                          ${group.items.length > 0 ? group.items.map(renderHarianRow).join('') : '<tr><td colspan="7" class="border border-black px-2 py-1 text-center italic">Tidak ada data</td></tr>'}
                        `).join('')
                        : '<tr><td colspan="7" class="border border-black px-2 py-1 text-center italic">Tidak ada data</td></tr>'}
                  </tbody>
              </table>
          </div>
          ` : ''}

          ${showHasilBelajar ? `
          <!-- Bagian 2: Laporan Hasil Belajar -->
          <div class="${showHarianPsts ? 'section-break' : ''}">
              ${identitasHtml}

              <h2 class="text-center font-bold text-lg mb-4 mt-6">LAPORAN HASIL BELAJAR</h2>

              <table class="w-full border-collapse border border-black text-sm mb-4">
                  <thead>
                      <tr class="bg-gray-100 font-bold">
                          <th class="border border-black py-2 w-10 text-center">No</th>
                          <th class="border border-black py-2 w-48 text-center">Mata Pelajaran</th>
                          <th class="border border-black py-2 w-20 text-center">Nilai Akhir</th>
                          <th class="border border-black py-2 text-center">Capaian Kompetensi</th>
                      </tr>
                  </thead>
                  <tbody>
                      ${mapelGroups.length > 0
                        ? mapelGroups.map((group) => `
                          <tr><td colspan="4" class="border border-black px-2 py-1 font-bold bg-gray-50">${escapeHtml(group.kelompok)}</td></tr>
                          ${group.items.length > 0 ? group.items.map(renderMapelRow).join('') : '<tr><td colspan="4" class="border border-black px-2 py-1 text-center italic">Tidak ada data</td></tr>'}
                        `).join('')
                        : '<tr><td colspan="4" class="border border-black px-2 py-1 text-center italic">Tidak ada data</td></tr>'}
                  </tbody>
              </table>
          </div>
          ` : ''}

          ${showPelengkapTtd ? `
          <!-- Bagian 3: Kokurikuler, Ekskul, Absensi, Catatan, TTD -->
          <div class="${(showHarianPsts || showHasilBelajar) ? 'section-break' : ''} pt-2">
              <!-- KOKURIKULER -->
              <table class="w-full border-collapse border border-black text-sm mb-6">
                  <thead>
                      <tr class="bg-gray-100 font-bold"><th class="border border-black py-2 text-center">Kokurikuler</th></tr>
                  </thead>
                  <tbody>
                      <tr>
                          <td class="border border-black px-4 py-4 min-h-[60px] align-top">
                              ${kokuSiswa.length > 0 ? `<ul class="list-disc pl-5">${kokuSiswa.map((k: any) => `<li class="mb-1">${escapeHtml(k.data_kokurikuler?.nama_projek)}</li>`).join('')}</ul>` : '<span class="italic text-gray-500">Tidak ada catatan kegiatan kokurikuler.</span>'}
                          </td>
                      </tr>
                  </tbody>
              </table>

              <!-- EKSKUL -->
              <table class="w-full border-collapse border border-black text-sm mb-6">
                  <thead>
                      <tr class="bg-gray-100 font-bold">
                          <th class="border border-black py-2 w-10 text-center">No</th>
                          <th class="border border-black py-2 w-48 text-center">Ekstrakurikuler</th>
                          <th class="border border-black py-2 text-center">Keterangan</th>
                      </tr>
                  </thead>
                  <tbody>
                      ${ekskulSiswa.length > 0 ? ekskulSiswa.map((e: any, i: number) => {
                        let desc = e.deskripsi || '';
                        let predikatText = e.predikat ? `[Predikat: ${e.predikat}] ` : '';
                        let fullKet = `${predikatText}${desc}`.trim();
                        return `
                      <tr>
                          <td class="border border-black px-2 py-1 text-center">${i + 1}</td>
                          <td class="border border-black px-2 py-1">${escapeHtml(e.data_ekskul?.nama_ekskul)}</td>
                          <td class="border border-black px-2 py-1">${escapeHtml(fullKet || (e.predikat ? `Predikat ${e.predikat}` : 'Baik'))}</td>
                      </tr>`;
                      }).join('') : '<tr><td class="border border-black px-2 py-1 text-center">1</td><td class="border border-black px-2 py-1">-</td><td class="border border-black px-2 py-1">-</td></tr>'}
                  </tbody>
              </table>

              <div class="flex gap-4 mb-6 avoid-break">
                  <div class="w-1/3">
                      <table class="w-full border-collapse border border-black text-sm">
                          <thead><tr class="bg-gray-100 font-bold"><th colspan="3" class="border border-black py-2 text-center">Ketidakhadiran</th></tr></thead>
                          <tbody>
                              <tr><td class="border border-black px-2 py-1">Sakit</td><td class="border border-black px-2 py-1 text-center w-6">:</td><td class="border border-black px-2 py-1 text-right">${presensi.sakit} hari</td></tr>
                              <tr><td class="border border-black px-2 py-1">Izin</td><td class="border border-black px-2 py-1 text-center">:</td><td class="border border-black px-2 py-1 text-right">${presensi.izin} hari</td></tr>
                              <tr><td class="border border-black px-2 py-1">Tanpa Keterangan</td><td class="border border-black px-2 py-1 text-center">:</td><td class="border border-black px-2 py-1 text-right">${presensi.alpha} hari</td></tr>
                          </tbody>
                      </table>
                  </div>
                  <div class="w-2/3">
                      <table class="w-full border-collapse border border-black text-sm h-full">
                          <thead><tr class="bg-gray-100 font-bold"><th class="border border-black py-2 text-center">Catatan Wali Kelas</th></tr></thead>
                          <tbody>
                              <tr><td class="border border-black px-3 py-2 align-top h-[76px]">${escapeHtml(catatanSiswa?.catatan || '')}</td></tr>
                          </tbody>
                      </table>
                  </div>
              </div>

              ${filterSemester === 'Genap' ? `<div class="border border-black p-3 mb-6 text-center font-bold text-sm avoid-break">Keterangan Kenaikan Kelas : ${escapeHtml(catatanSiswa?.kenaikan_kelas || '...........................................')}</div>` : ''}

              <!-- TANGGAPAN ORTU -->
              <table class="w-full border-collapse border border-black text-sm mb-8 avoid-break">
                  <thead><tr class="bg-gray-100 font-bold"><th class="border border-black py-2 text-center">Tanggapan Orang Tua/Wali Murid</th></tr></thead>
                  <tbody><tr><td class="border border-black px-2 py-1 h-[80px]"></td></tr></tbody>
              </table>

              <div class="avoid-break text-sm">
                  <table class="w-full border-collapse">
                      <tbody>
                          <tr>
                              <td class="w-1/2 text-center align-top px-4">
                                  <div class="inline-block min-w-[210px]">
                                      <p class="m-0 leading-snug">&nbsp;</p>
                                      <p class="m-0 leading-snug">Orang Tua Murid</p>
                                      <div class="h-20"></div>
                                      <p class="m-0 border-b border-black pb-0.5 min-h-[22px]">&nbsp;</p>
                                  </div>
                              </td>
                              <td class="w-1/2 text-center align-top px-4">
                                  <div class="inline-block min-w-[210px]">
                                      <p class="m-0 leading-snug whitespace-nowrap">${escapeHtml(lokasi)}, ${escapeHtml(dateString)}</p>
                                      <p class="m-0 leading-snug">Wali Kelas</p>
                                      <div class="h-20"></div>
                                      <p class="m-0 border-b border-black pb-0.5 min-h-[22px] font-bold">${escapeHtml(kelasObj?.wali_kelas_nama || '') || '&nbsp;'}</p>
                                  </div>
                              </td>
                          </tr>
                          <tr>
                              <td colspan="2" class="text-center align-top pt-8">
                                  <div class="inline-block min-w-[230px]">
                                      <p class="m-0 leading-snug">Mengetahui,</p>
                                      <p class="m-0 leading-snug">Kepala Sekolah</p>
                                      <div class="h-20"></div>
                                      <p class="m-0 font-bold underline underline-offset-2 leading-snug">${escapeHtml(lembagaData?.kepala_sekolah || '') || '&nbsp;'}</p>
                                      <p class="m-0 mt-0.5 leading-snug">NIP. ${escapeHtml(lembagaData?.nip_kepsek || '-')}</p>
                                  </div>
                              </td>
                          </tr>
                      </tbody>
                  </table>
              </div>
          </div>
          ` : ''}
      </body>
      </html>
    `;
    return html;
  };

  const handleCetakRapor = async (siswa: any) => {
    if (!selectedKelasObj) return;
    setPrintingLabel('Menyiapkan PDF Rapor...');
    setIsPrinting(true);
    try {
      const globals = await fetchGlobalDataForPrint([siswa.nipd], [siswa.id]);

      const htmlContent = generateHTML(siswa, globals, selectedKelasObj, selectedSections);

      const { uri } = await Print.printToFileAsync({
        html: htmlContent,
        base64: false,
      });

      await Sharing.shareAsync(uri, {
        UTI: '.pdf',
        mimeType: 'application/pdf',
        dialogTitle: `Rapor_${siswa.nama}.pdf`,
      });
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', `Gagal memuat atau membagikan rapor: ${err?.message || ''}`);
    } finally {
      setIsPrinting(false);
    }
  };

  const ensureLembagaInfo = async () => {
    if (lembagaInfo) return lembagaInfo;
    const { data } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
    if (data) setLembagaInfo(data);
    return data || null;
  };

  const openSampulModal = async (mode: 'single' | 'massal', siswa: any = null) => {
    const lembaga = await ensureLembagaInfo();
    setSampulModalMode(mode);
    setSampulTargetSiswa(siswa);
    setSampulScope('both');
    setSampulShowFoto(true);

    if (mode === 'single' && siswa) {
      const saved = await loadIdentitasOverrides(siswa);
      const merged = buildIdentitasData(siswa, lembaga, saved);
      setSampulForm({
        agama: merged.agama,
        status_keluarga: merged.status_keluarga,
        anak_ke: merged.anak_ke,
        alamat_siswa: merged.alamat_siswa,
        telp_siswa: merged.telp_siswa,
        sekolah_asal: merged.sekolah_asal,
        di_kelas: merged.di_kelas,
        tanggal_diterima: merged.tanggal_diterima,
        nama_ayah: merged.nama_ayah,
        nama_ibu: merged.nama_ibu,
        alamat_ortu: merged.alamat_ortu,
        telp_ortu: merged.telp_ortu,
        pekerjaan_ayah: merged.pekerjaan_ayah,
        pekerjaan_ibu: merged.pekerjaan_ibu,
        nama_wali: merged.nama_wali,
        alamat_wali: merged.alamat_wali,
        telp_wali: merged.telp_wali,
        pekerjaan_wali: merged.pekerjaan_wali,
        lokasi_ttd: merged.lokasi_ttd,
        tanggal_ttd: merged.tanggal_ttd,
      });
    } else {
      const firstDate = dataSiswa.find((s) => s?.tanggal_masuk)?.tanggal_masuk || '';
      setMassalDiKelas('VII');
      setMassalTanggalDiterima(firstDate);
    }

    setSampulModalOpen(true);
  };

  const handleResetSampulForm = async () => {
    if (!sampulTargetSiswa) return;
    await saveIdentitasOverrides(sampulTargetSiswa, {});
    const fresh = buildIdentitasData(sampulTargetSiswa, lembagaInfo, {});
    setSampulForm({
      agama: fresh.agama,
      status_keluarga: fresh.status_keluarga,
      anak_ke: fresh.anak_ke,
      alamat_siswa: fresh.alamat_siswa,
      telp_siswa: fresh.telp_siswa,
      sekolah_asal: fresh.sekolah_asal,
      di_kelas: fresh.di_kelas,
      tanggal_diterima: fresh.tanggal_diterima,
      nama_ayah: fresh.nama_ayah,
      nama_ibu: fresh.nama_ibu,
      alamat_ortu: fresh.alamat_ortu,
      telp_ortu: fresh.telp_ortu,
      pekerjaan_ayah: fresh.pekerjaan_ayah,
      pekerjaan_ibu: fresh.pekerjaan_ibu,
      nama_wali: fresh.nama_wali,
      alamat_wali: fresh.alamat_wali,
      telp_wali: fresh.telp_wali,
      pekerjaan_wali: fresh.pekerjaan_wali,
      lokasi_ttd: fresh.lokasi_ttd,
      tanggal_ttd: fresh.tanggal_ttd,
    });
  };

  const handleSampulFormChange = (field: string, value: string) => {
    setSampulForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'tanggal_diterima' && prev.tanggal_ttd === prev.tanggal_diterima) {
        next.tanggal_ttd = value;
      }
      return next;
    });
  };

  const handleCetakSampulPdf = async () => {
    setSampulModalOpen(false);
    setPrintingLabel(
      sampulModalMode === 'massal'
        ? 'Menyiapkan PDF Massal Sampul & Identitas...'
        : 'Menyiapkan PDF Sampul & Identitas...'
    );
    setIsPrinting(true);
    try {
      const lembaga = await ensureLembagaInfo();
      let items = [];
      let titleSlug = 'Sampul_Identitas';

      if (sampulModalMode === 'single' && sampulTargetSiswa) {
        await saveIdentitasOverrides(sampulTargetSiswa, sampulForm);
        items = [buildIdentitasData(sampulTargetSiswa, lembaga, sampulForm)];
        titleSlug = `Sampul_Identitas_${String(sampulTargetSiswa.nama || 'Siswa').replace(/\s+/g, '_')}`;
      } else {
        const allOverrides = await readAllIdentitasOverrides();
        items = dataSiswa.map((s) => {
          const saved = allOverrides[getStudentOverrideKey(s)] || {};
          return buildIdentitasData(s, lembaga, saved, {
            defaultDiKelas: massalDiKelas,
            defaultTanggalDiterima: massalTanggalDiterima,
          });
        });
        const kelasNama = selectedKelasObj?.nama_kelas || 'Kelas';
        titleSlug = `Sampul_Identitas_Kelas_${String(kelasNama).replace(/\s+/g, '_')}`;
      }

      if (items.length === 0) {
        Alert.alert('Perhatian', 'Tidak ada data siswa untuk dicetak.');
        return;
      }

      const htmlContent = generateSampulIdentitasHtml(items, sampulScope, sampulShowFoto);
      const { uri } = await Print.printToFileAsync({
        html: htmlContent,
        width: 595,
        height: 842,
        base64: false,
      });

      await Sharing.shareAsync(uri, {
        UTI: '.pdf',
        mimeType: 'application/pdf',
        dialogTitle: `${titleSlug}.pdf`,
      });
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', `Gagal membuat PDF Sampul & Identitas: ${err.message}`);
    } finally {
      setIsPrinting(false);
    }
  };

  const selectedKelasNama = selectedKelasObj?.nama_kelas || '';
  const totalSampulPages =
    (sampulModalMode === 'massal' ? dataSiswa.length : 1) * (sampulScope === 'both' ? 2 : 1);
  const showSkeleton = isInitialKelasLoading || isLoading;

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

  const renderListHeader = () => (
    <View style={styles.topStack}>
      {/* KPI Seragam Putih */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>TOTAL SISWA</Text>
          <Text style={styles.kpiValue}>{showSkeleton ? '—' : dataSiswa.length}</Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {selectedKelasNama ? `Kelas ${selectedKelasNama}` : 'Pilih kelas wali'}
          </Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>BAGIAN DICETAK</Text>
          <Text style={[styles.kpiValue, { color: '#15803D' }]}>{activeSectionCount} / 3</Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {filterSemester} • {filterTahun}
          </Text>
        </View>
      </View>

      {/* Filter & Ceklis Halaman */}
      <View style={styles.filterCard}>
        <View style={styles.twoColRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.filterLabel}>TAHUN PELAJARAN</Text>
            <View style={styles.pickerWrapper}>
              <Picker selectedValue={filterTahun} onValueChange={(v) => setFilterTahun(String(v))}>
                {tahunOptions.map((tp) => (
                  <Picker.Item key={tp} label={tp} value={tp} />
                ))}
              </Picker>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.filterLabel}>SEMESTER</Text>
            <View style={styles.pickerWrapper}>
              <Picker
                selectedValue={filterSemester}
                onValueChange={(v) => setFilterSemester(String(v))}
              >
                <Picker.Item label="Ganjil" value="Ganjil" />
                <Picker.Item label="Genap" value="Genap" />
              </Picker>
            </View>
          </View>
        </View>

        <View>
          <Text style={styles.filterLabel}>KELAS WALI</Text>
          <View style={styles.pickerWrapper}>
            <Picker
              selectedValue={selectedKelasId}
              onValueChange={(v) => setSelectedKelasId(String(v))}
            >
              <Picker.Item label="-- Pilih Kelas --" value="" />
              {dataKelas.map((k) => (
                <Picker.Item key={k.id} label={`Kelas ${k.nama_kelas}`} value={String(k.id)} />
              ))}
            </Picker>
          </View>
        </View>

        {/* Ceklis 3 Bagian Halaman Rapor (Tersimpan Lokal) */}
        <View style={styles.checklistBox}>
          <View style={styles.checklistHeaderRow}>
            <Text style={styles.checklistHeading}>CEKLIS HALAMAN CETAK RAPOR</Text>
            {activeSectionCount < 3 && (
              <TouchableOpacity
                onPress={() => persistSections({ ...DEFAULT_PRINT_SECTIONS })}
                hitSlop={8}
              >
                <Text style={styles.selectAllText}>Pilih Semua</Text>
              </TouchableOpacity>
            )}
          </View>
          {PRINT_SECTION_ITEMS.map((item) => {
            const checked = Boolean(selectedSections[item.key]);
            return (
              <TouchableOpacity
                key={item.key}
                style={[styles.checkItem, checked && styles.checkItemActive]}
                onPress={() => handleToggleSection(item.key)}
                activeOpacity={0.8}
              >
                <View style={[styles.checkBox, checked && styles.checkBoxActive]}>
                  {checked && <Check color="#FFFFFF" size={13} strokeWidth={3} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.checkTitle}>{item.title}</Text>
                  <Text style={styles.checkDesc}>{item.desc}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.searchWrap}>
          <Search size={16} color="#64748B" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama siswa atau NIPD..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
              <X size={16} color="#64748B" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {!showSkeleton && dataSiswa.length > 0 && (
        <TouchableOpacity
          style={styles.btnMassalSampul}
          onPress={() => openSampulModal('massal')}
          disabled={isPrinting}
          activeOpacity={0.85}
        >
          <BookOpen color="#FFFFFF" size={16} />
          <Text style={styles.btnMassalSampulText}>
            Cetak Massal Sampul &amp; Identitas ({dataSiswa.length} Siswa)
          </Text>
        </TouchableOpacity>
      )}

      {showSkeleton && (
        <View style={styles.skeletonStack}>
          {[1, 2, 3, 4].map((idx) => (
            <Animated.View key={idx} style={[styles.skeletonCard, { opacity: skeletonAnim }]} />
          ))}
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* Fixed Solid #1E257F Header dengan Safe Area Dinamis */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.headerBtn}
          hitSlop={8}
          activeOpacity={0.75}
          accessibilityLabel="Kembali"
        >
          <ChevronLeft color="#FFFFFF" size={24} />
        </TouchableOpacity>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Cetak Rapor
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Cetak Laporan Hasil Belajar, Sampul &amp; Identitas
          </Text>
        </View>

        <TouchableOpacity
          onPress={fetchSiswa}
          disabled={!selectedKelasObj || showSkeleton}
          style={[styles.headerBtn, (!selectedKelasObj || showSkeleton) && { opacity: 0.5 }]}
          activeOpacity={0.75}
          accessibilityLabel="Muat ulang daftar siswa"
        >
          <RefreshCw color="#FFFFFF" size={18} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={showSkeleton ? [] : filteredSiswa}
        keyExtractor={(item) => String(item.id)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: bottomSafe + 28 + keyboardHeight },
        ]}
        ListHeaderComponent={renderListHeader()}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        ListEmptyComponent={
          !showSkeleton ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>
                {selectedKelasObj ? 'Tidak Ada Siswa' : 'Pilih Kelas Wali'}
              </Text>
              <Text style={styles.emptyText}>
                {selectedKelasObj
                  ? 'Belum ada data siswa yang cocok dengan pencarian.'
                  : 'Pilih kelas wali pada filter di atas untuk menampilkan daftar siswa.'}
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item: siswa, index: idx }) => (
          <View style={styles.studentCard}>
            <View style={styles.studentInfo}>
              <View style={styles.studentIndexBadge}>
                <Text style={styles.studentIndex}>{idx + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.studentName}>{siswa.nama}</Text>
                <Text style={styles.studentNipd}>
                  {siswa.nipd || '-'} / {siswa.nisn || '-'}
                </Text>
              </View>
            </View>
            <View style={styles.studentActionRow}>
              <TouchableOpacity
                style={styles.btnSampul}
                onPress={() => openSampulModal('single', siswa)}
                disabled={isPrinting}
                activeOpacity={0.8}
              >
                <BookOpen color="#1E257F" size={15} />
                <Text style={styles.btnSampulText}>Sampul</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.btnPrint}
                onPress={() => handleCetakRapor(siswa)}
                disabled={isPrinting}
                activeOpacity={0.8}
              >
                <Printer color="#FFFFFF" size={15} />
                <Text style={styles.btnPrintText}>Rapor</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      />

      {/* Modal Pengaturan & Edit Cepat Sampul & Identitas */}
      <Modal
        visible={sampulModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setSampulModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalCard}
          >
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={styles.modalIconBox}>
                  {sampulModalMode === 'massal' ? (
                    <Users color="#1E257F" size={18} />
                  ) : (
                    <BookOpen color="#1E257F" size={18} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle} numberOfLines={1}>
                    {sampulModalMode === 'massal'
                      ? `Massal Sampul & Identitas (${selectedKelasNama})`
                      : `Sampul & Identitas`}
                  </Text>
                  <Text style={styles.modalSubtitle} numberOfLines={1}>
                    {sampulModalMode === 'massal'
                      ? `${dataSiswa.length} siswa • ${totalSampulPages} hal A4 Portrait`
                      : `${sampulTargetSiswa?.nama || ''} • ${totalSampulPages} hal A4`}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setSampulModalOpen(false)}
                style={styles.modalCloseBtn}
              >
                <X color="#64748b" size={20} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalBody}
              contentContainerStyle={{ paddingBottom: 20 }}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.modalSectionLabel}>HALAMAN YANG DICETAK (A4 PORTRAIT)</Text>
              <View style={styles.scopeRow}>
                {[
                  { id: 'both' as SampulPrintScope, label: 'Sampul +\nIdentitas' },
                  { id: 'sampul' as SampulPrintScope, label: 'Sampul\nSaja' },
                  { id: 'identitas' as SampulPrintScope, label: 'Identitas\nSaja' },
                ].map((opt) => {
                  const active = sampulScope === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.scopeBtn, active && styles.scopeBtnActive]}
                      onPress={() => setSampulScope(opt.id)}
                    >
                      <Text style={[styles.scopeBtnText, active && styles.scopeBtnTextActive]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.switchTitle}>Tampilkan Foto Siswa 3x4 cm</Text>
                  <Text style={styles.switchDesc}>
                    Otomatis pakai foto dari Data Siswa jika ada, atau siluet abu-abu e-Rapor bila kosong.
                  </Text>
                </View>
                <Switch
                  value={sampulShowFoto}
                  onValueChange={setSampulShowFoto}
                  trackColor={{ false: '#cbd5e1', true: '#1E257F' }}
                  thumbColor="#ffffff"
                />
              </View>

              {sampulModalMode === 'single' ? (
                <View style={styles.editCard}>
                  <View style={styles.editHeaderRow}>
                    <Text style={styles.modalSectionLabel}>EDIT CEPAT DATA IDENTITAS</Text>
                    <TouchableOpacity style={styles.resetDbBtn} onPress={handleResetSampulForm}>
                      <RotateCcw color="#475569" size={13} />
                      <Text style={styles.resetDbText}>Reset DB</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.fieldGridRow}>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>5. Agama</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.agama || ''}
                        onChangeText={(t) => handleSampulFormChange('agama', t)}
                        placeholder="Islam"
                      />
                    </View>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>7. Anak ke</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.anak_ke || ''}
                        onChangeText={(t) => handleSampulFormChange('anak_ke', t)}
                        placeholder="Misal: 1"
                      />
                    </View>
                  </View>

                  <Text style={styles.inputLabel}>6. Status dalam Keluarga</Text>
                  <TextInput
                    style={styles.textInput}
                    value={sampulForm.status_keluarga || ''}
                    onChangeText={(t) => handleSampulFormChange('status_keluarga', t)}
                    placeholder="Misal: Anak Kandung"
                  />

                  <Text style={styles.inputLabel}>8. Alamat Peserta Didik</Text>
                  <TextInput
                    style={styles.textInput}
                    value={sampulForm.alamat_siswa || ''}
                    onChangeText={(t) => handleSampulFormChange('alamat_siswa', t)}
                  />

                  <View style={styles.fieldGridRow}>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>9. Telp Rumah</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.telp_siswa || ''}
                        onChangeText={(t) => handleSampulFormChange('telp_siswa', t)}
                      />
                    </View>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>10. Sekolah Asal</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.sekolah_asal || ''}
                        onChangeText={(t) => handleSampulFormChange('sekolah_asal', t)}
                      />
                    </View>
                  </View>

                  <View style={styles.fieldGridRow}>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>11. Di Kelas</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.di_kelas || ''}
                        onChangeText={(t) => handleSampulFormChange('di_kelas', t)}
                        placeholder="VII"
                      />
                    </View>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>11. Pada Tanggal</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.tanggal_diterima || ''}
                        onChangeText={(t) => handleSampulFormChange('tanggal_diterima', t)}
                        placeholder="15 Juli 2025"
                      />
                    </View>
                  </View>

                  <View style={styles.fieldGridRow}>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>14a. Pekerjaan Ayah</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.pekerjaan_ayah || ''}
                        onChangeText={(t) => handleSampulFormChange('pekerjaan_ayah', t)}
                        placeholder="Wiraswasta"
                      />
                    </View>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>14b. Pekerjaan Ibu</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.pekerjaan_ibu || ''}
                        onChangeText={(t) => handleSampulFormChange('pekerjaan_ibu', t)}
                        placeholder="Tidak bekerja"
                      />
                    </View>
                  </View>

                  <Text style={styles.inputLabel}>13. Alamat Orang Tua</Text>
                  <TextInput
                    style={styles.textInput}
                    value={sampulForm.alamat_ortu || ''}
                    onChangeText={(t) => handleSampulFormChange('alamat_ortu', t)}
                  />

                  <View style={styles.fieldGridRow}>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>13. Telp Ortu</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.telp_ortu || ''}
                        onChangeText={(t) => handleSampulFormChange('telp_ortu', t)}
                      />
                    </View>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>15. Nama Wali</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.nama_wali || ''}
                        onChangeText={(t) => handleSampulFormChange('nama_wali', t)}
                      />
                    </View>
                  </View>

                  <Text style={styles.inputLabel}>16. Alamat Wali Peserta Didik</Text>
                  <TextInput
                    style={styles.textInput}
                    value={sampulForm.alamat_wali || ''}
                    onChangeText={(t) => handleSampulFormChange('alamat_wali', t)}
                  />

                  <View style={styles.fieldGridRow}>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>16. Telp Wali</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.telp_wali || ''}
                        onChangeText={(t) => handleSampulFormChange('telp_wali', t)}
                      />
                    </View>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>17. Pekerjaan Wali</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.pekerjaan_wali || ''}
                        onChangeText={(t) => handleSampulFormChange('pekerjaan_wali', t)}
                      />
                    </View>
                  </View>

                  <View style={styles.fieldGridRow}>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>Lokasi TTD Kepsek</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.lokasi_ttd || ''}
                        onChangeText={(t) => handleSampulFormChange('lokasi_ttd', t)}
                        placeholder="Compreng"
                      />
                    </View>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>Tanggal TTD Kepsek</Text>
                      <TextInput
                        style={styles.textInput}
                        value={sampulForm.tanggal_ttd || ''}
                        onChangeText={(t) => handleSampulFormChange('tanggal_ttd', t)}
                        placeholder="15 Juli 2025"
                      />
                    </View>
                  </View>
                </View>
              ) : (
                <View style={styles.editCard}>
                  <Text style={styles.modalSectionLabel}>DEFAULT MASSAL SEKELAS</Text>
                  <Text style={styles.switchDesc}>
                    Data tiap siswa otomatis diambil dari Data Siswa + hasil edit cepat yang tersimpan. Isi fallback di bawah jika tanggal masuk siswa kosong.
                  </Text>
                  <View style={[styles.fieldGridRow, { marginTop: 10 }]}>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>Default Di Kelas</Text>
                      <TextInput
                        style={styles.textInput}
                        value={massalDiKelas}
                        onChangeText={setMassalDiKelas}
                        placeholder="VII"
                      />
                    </View>
                    <View style={styles.fieldHalf}>
                      <Text style={styles.inputLabel}>Fallback Tanggal</Text>
                      <TextInput
                        style={styles.textInput}
                        value={massalTanggalDiterima}
                        onChangeText={setMassalTanggalDiterima}
                        placeholder="15 Juli 2025"
                      />
                    </View>
                  </View>
                </View>
              )}
            </ScrollView>

            <View style={[styles.modalFooter, { paddingBottom: bottomSafe }]}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setSampulModalOpen(false)}
              >
                <Text style={styles.modalCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleCetakSampulPdf}
              >
                <Printer color="#ffffff" size={16} />
                <Text style={styles.modalSubmitText}>
                  Cetak PDF ({totalSampulPages} Hal)
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {isPrinting && (
        <View style={styles.overlay}>
           <ActivityIndicator size="large" color="#ffffff" />
           <Text style={styles.overlayText}>{printingLabel}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingBottom: 14,
    paddingHorizontal: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  headerBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: { flex: 1 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  headerSubtitle: { fontSize: 12, color: '#E0E7FF', marginTop: 2 },

  listContent: { padding: GOLDEN.space.md, gap: 10 },
  topStack: { gap: 12, marginBottom: 4 },

  kpiRow: { flexDirection: 'row', gap: GOLDEN.space.sm },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
  },
  kpiLabel: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#64748B', letterSpacing: 0.5 },
  kpiValue: { fontSize: GOLDEN.text.md, fontWeight: '800', color: '#1A1818', marginTop: 4, fontVariant: ['tabular-nums'] },
  kpiSub: { fontSize: 11.5, color: '#64748B', marginTop: 2 },

  filterCard: {
    backgroundColor: '#FFFFFF',
    padding: GOLDEN.space.md,
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  twoColRow: { flexDirection: 'row', gap: 10 },
  filterLabel: { fontSize: 10.5, fontWeight: '700', color: '#64748B', marginBottom: 4, letterSpacing: 0.4 },
  pickerWrapper: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    overflow: 'hidden',
  },

  checklistBox: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 8,
  },
  checklistHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  checklistHeading: { fontSize: 10.5, fontWeight: '800', color: '#475569', letterSpacing: 0.4 },
  selectAllText: { fontSize: 12, fontWeight: '700', color: '#1E257F' },
  checkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  checkItemActive: {
    backgroundColor: '#ECEEFF',
    borderColor: '#A5B4FC',
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  checkTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  checkDesc: { fontSize: 11, color: '#64748B', marginTop: 1 },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 13, color: '#0F172A' },

  btnMassalSampul: {
    backgroundColor: '#1E257F',
    minHeight: 44,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: GOLDEN.radius.md + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnMassalSampulText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },

  skeletonStack: { gap: 10 },
  skeletonCard: { height: 74, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },

  emptyBox: {
    backgroundColor: '#FFFFFF',
    padding: 28,
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1E293B' },
  emptyText: { color: '#64748B', fontSize: 12.5, textAlign: 'center', marginTop: 4 },

  studentCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
    gap: 10,
  },
  studentInfo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  studentIndexBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studentIndex: { fontSize: 12, fontWeight: '700', color: '#1E257F', fontVariant: ['tabular-nums'] },
  studentName: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  studentNipd: { fontSize: 11.5, color: '#64748B', marginTop: 1, fontVariant: ['tabular-nums'] },
  studentActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btnSampul: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    gap: 5,
  },
  btnSampulText: { color: '#1E257F', fontWeight: '700', fontSize: 12.5 },
  btnPrint: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: GOLDEN.radius.md,
    gap: 5,
  },
  btnPrintText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#F8F9FA', borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '90%', overflow: 'hidden' },
  modalHeader: { backgroundColor: '#ffffff', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#E2E8F0', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  modalIconBox: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#ECEEFF', alignItems: 'center', justifyContent: 'center' },
  modalTitle: { fontSize: 15, fontWeight: 'bold', color: '#1e293b' },
  modalSubtitle: { fontSize: 12, color: '#64748b', marginTop: 1 },
  modalCloseBtn: { padding: 6, borderRadius: 8, backgroundColor: '#f1f5f9' },
  modalBody: { paddingHorizontal: 16, paddingTop: 14 },
  modalSectionLabel: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginBottom: 8 },
  scopeRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  scopeBtn: { flex: 1, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  scopeBtnActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  scopeBtnText: { fontSize: 12, fontWeight: '700', color: '#334155', textAlign: 'center' },
  scopeBtnTextActive: { color: '#ffffff' },
  switchRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#ffffff', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 14 },
  switchTitle: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  switchDesc: { fontSize: 11, color: '#64748b', marginTop: 2, lineHeight: 16 },
  editCard: { backgroundColor: '#ffffff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E2E8F0' },
  editHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  resetDbBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: '#f1f5f9' },
  resetDbText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  fieldGridRow: { flexDirection: 'row', gap: 10 },
  fieldHalf: { flex: 1 },
  inputLabel: { fontSize: 11, fontWeight: '700', color: '#475569', marginBottom: 4, marginTop: 6 },
  textInput: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, color: '#0f172a' },
  modalFooter: { backgroundColor: '#ffffff', borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingHorizontal: 16, paddingTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  modalCancelBtn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#f1f5f9' },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  modalSubmitBtn: { flex: 1, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#1E257F', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  modalSubmitText: { fontSize: 13, fontWeight: '700', color: '#ffffff' },
  
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', zIndex: 999 },
  overlayText: { color: '#fff', marginTop: 12, fontSize: 15, fontWeight: 'bold', textAlign: 'center', paddingHorizontal: 24 }
});
