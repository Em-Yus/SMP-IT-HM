import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Image,
  RefreshControl,
  StatusBar,
  FlatList,
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { decode } from 'base64-arraybuffer';
import * as XLSX from 'xlsx';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import * as DocumentPicker from 'expo-document-picker';
import CbtMobileMathText from '../../components/CbtMobileMathText';
import CbtMobileMathToolbar, { MathTargetField } from '../../components/CbtMobileMathToolbar';
import CbtZoomableImage from '../../components/CbtZoomableImage';
import {
  buildButirSoalPrintHtml,
  PaketPrintMode,
} from '../../utils/cbtPaketPrintHelper';
import {
  ChevronLeft,
  ChevronDown,
  Search,
  FileQuestion,
  CheckCircle,
  BookOpen,
  Sparkles,
  Plus,
  Edit3,
  Trash2,
  Check,
  X,
  Layers,
  HelpCircle,
  Image as ImageIcon,
  Settings,
  Download,
  Upload,
  CheckSquare,
  Square,
  Radio,
  FileText,
  RefreshCw,
  Eye,
  Target,
  KeyRound,
  ClipboardList,
  Printer,
  Share2,
} from 'lucide-react-native';
import { supabase } from '../../../services/supabaseClient';
import CbtKisiKisiModal from '../../components/CbtKisiKisiModal';
import {
  DEFAULT_CBT_KKM,
  extractKkmAkademik,
  getCbtKompresFloor,
  getSkemaKonversiLabel,
} from '../../services/cbt/scoringService';
import {
  DEFAULT_CBT_SOAL_POLICY,
  resolveSoalPolicySettings,
  isJenisSoalAllowed,
  countPlainWords,
  splitIsianAlternatives,
  validateGuruSoalByWordPolicy,
  normalizeJenisSoal,
  groupAndNormalizeSoalList,
  getNextNomorUrutForJenis,
  renumberBankSoalByType,
} from '../../utils/cbtSoalGroupingHelper';
import {
  parseBankDeskripsiMeta,
  getBankPlainDeskripsi,
  serializeBankDeskripsiMeta,
  isKisiKisiOutdated,
  mergeBankSoalDifficultyMeta,
} from '../../utils/cbtKisiKisiHelper';
import {
  collectSoalImageUrls,
  collectFormImageUrls,
  computeUnusedUrlsOnSave,
  computeOrphanUploadsOnCancel,
  removeCbtAssetUrls,
} from '../../utils/cbtStorageHelper';
import {
  generateQuestionsFromTP,
  MAX_BULK_QUESTIONS,
  getSavedGeminiApiKey,
  saveGeminiApiKey,
  fetchSchoolGeminiApiKey,
  saveSchoolGeminiApiKey,
  generateAiDiagramImage,
  buildAiImageUrl,
  GenerateProgressInfo,
} from '../../services/cbtAiGenerator';
import { getSapaanPegawai } from '../../utils/sapaanHelper';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';

// Tahun Pelajaran & Semester otomatis mengikuti kalender akademik yang sedang berjalan
// (Juli–Desember = Semester Ganjil YYYY/(YYYY+1), Januari–Juni = Semester Genap (YYYY-1)/YYYY)
function getRunningAcademicPeriod() {
  const now = new Date();
  const year = now.getFullYear();
  const isGanjil = now.getMonth() >= 6;
  return {
    semester: isGanjil ? 'Ganjil' : 'Genap',
    tahunPelajaran: isGanjil ? `${year}/${year + 1}` : `${year - 1}/${year}`,
  };
}

function isBankMatchingPeriod(
  bank: any,
  period: { semester: string; tahunPelajaran: string } | null
) {
  if (!bank || !period) return true;
  if (bank.tahun_pelajaran && String(bank.tahun_pelajaran).trim() !== period.tahunPelajaran) {
    return false;
  }
  if (
    bank.semester &&
    String(bank.semester).trim().toLowerCase() !== period.semester.toLowerCase()
  ) {
    return false;
  }
  return true;
}

const SYLLABLE_VOWELS = new Set(['a', 'i', 'u', 'e', 'o']);
const SYLLABLE_DIGRAPHS = new Set(['ng', 'ny', 'kh', 'sy', 'sh']);
const SYLLABLE_DIPHTHONGS = new Set(['ai', 'au', 'oi', 'ei']);
const SYLLABLE_ONSET_CLUSTERS = new Set([
  'pr', 'br', 'tr', 'dr', 'kr', 'gr', 'fr',
  'pl', 'bl', 'kl', 'gl', 'fl',
]);

// Memenggal satu kata menjadi suku kata (mengikuti kaidah pemenggalan bahasa Indonesia / PUEBI)
function splitWordToSyllables(rawWord: string): string[] {
  const word = String(rawWord || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!word) return [];
  if (!/[aiueo]/.test(word)) return [word];

  const units: string[] = [];
  for (let i = 0; i < word.length; i++) {
    const pair = word.slice(i, i + 2);
    if (SYLLABLE_DIGRAPHS.has(pair)) {
      units.push(pair);
      i++;
    } else {
      units.push(word[i]);
    }
  }

  const nuclei: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < units.length; i++) {
    if (SYLLABLE_VOWELS.has(units[i])) {
      if (
        i + 1 < units.length &&
        SYLLABLE_VOWELS.has(units[i + 1]) &&
        SYLLABLE_DIPHTHONGS.has(units[i] + units[i + 1]) &&
        i + 2 === units.length
      ) {
        nuclei.push({ start: i, end: i + 1 });
        i++;
      } else {
        nuclei.push({ start: i, end: i });
      }
    }
  }

  if (nuclei.length <= 1) return [word];

  const splitIndices: number[] = [0];
  for (let k = 0; k < nuclei.length - 1; k++) {
    const consStart = nuclei[k].end + 1;
    const consEnd = nuclei[k + 1].start;
    const consCount = consEnd - consStart;

    if (consCount === 0) {
      splitIndices.push(consEnd);
    } else if (consCount === 1) {
      splitIndices.push(consStart);
    } else if (consCount === 2) {
      const c0 = units[consStart];
      const c1 = units[consStart + 1];
      if (c0.length === 1 && c1.length === 1 && SYLLABLE_ONSET_CLUSTERS.has(c0 + c1)) {
        splitIndices.push(consStart);
      } else {
        splitIndices.push(consStart + 1);
      }
    } else {
      splitIndices.push(consStart + 1);
    }
  }
  splitIndices.push(units.length);

  const syllables: string[] = [];
  for (let i = 0; i < splitIndices.length - 1; i++) {
    syllables.push(units.slice(splitIndices[i], splitIndices[i + 1]).join(''));
  }
  return syllables;
}

// Mengambil huruf awal setiap suku kata dari nama mata pelajaran
function buildMapelSyllablePrefix(mapelName?: string | null): string {
  const words = String(mapelName || '')
    .trim()
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return 'MPL';

  const initials = words
    .flatMap((w) => {
      const syls = splitWordToSyllables(w);
      if (syls.length === 1 && !/[aiueo]/i.test(syls[0])) {
        return [syls[0].toUpperCase()];
      }
      return syls.map((s) => s.charAt(0).toUpperCase());
    })
    .join('');

  return initials || 'MPL';
}

export default function UjianSoal() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(() => initPage());
  const insets = useSafeAreaInsets();
  const { bankSoalId, mapelId, kelasId, tingkat, jenisUjian, jadwalId } = useLocalSearchParams<{
    bankSoalId?: string;
    mapelId?: string;
    kelasId?: string;
    tingkat?: string;
    jenisUjian?: string;
    jadwalId?: string;
  }>();

  const [currentUser, setCurrentUser] = useState<any>(null);
  const [taughtMapelIds, setTaughtMapelIds] = useState<string[]>([]);
  const [teachingScheduleMap, setTeachingScheduleMap] = useState<Record<string, { id: number; nama_mapel: string }[]>>({});
  const [taughtTingkatList, setTaughtTingkatList] = useState<string[]>([]);
  const [isOperatorOrPanitia, setIsOperatorOrPanitia] = useState(false);

  const [bankList, setBankList] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>(bankSoalId || '');
  const [isBankPickerOpen, setIsBankPickerOpen] = useState<boolean>(false);
  const [bankPickerQuery, setBankPickerQuery] = useState<string>('');
  const [soalList, setSoalList] = useState<any[]>([]);
  const [mapelList, setMapelList] = useState<any[]>([]);
  const [guruList, setGuruList] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadingSoal, setLoadingSoal] = useState(false);
  const [savingSoal, setSavingSoal] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  // Modal State - Soal
  const [isModalSoalOpen, setIsModalSoalOpen] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [activeMathTarget, setActiveMathTarget] = useState<MathTargetField>('pertanyaan');
  const [soalForm, setSoalForm] = useState({
    id: null as number | null,
    nomor_urut: 1,
    jenis_soal: 'pg' as 'pg' | 'isian' | 'esai',
    pertanyaan: '',
    gambar_url: '',
    opsi_a: '',
    opsi_a_gambar: '',
    opsi_b: '',
    opsi_b_gambar: '',
    opsi_c: '',
    opsi_c_gambar: '',
    opsi_d: '',
    opsi_d_gambar: '',
    kunci_jawaban: 'A',
    rubrik_esai: '',
    bobot_nilai: '1',
  });

  // Modal State - Bank Soal Baru / Edit
  const [isModalBankOpen, setIsModalBankOpen] = useState(false);
  const [bankForm, setBankForm] = useState({
    id: null as number | null,
    kode_bank: '',
    judul: '',
    mapel_id: mapelId || '',
    tingkat_kelas: tingkat || '7',
    jenis_ujian: jenisUjian || 'PSTS',
    tahun_pelajaran: '',
    semester: '',
    deskripsi: '',
  });

  // Kebijakan jenis soal aktif & batas kata dari cbt_pengaturan_ujian
  const [soalPolicy, setSoalPolicy] = useState(() =>
    resolveSoalPolicySettings(DEFAULT_CBT_SOAL_POLICY)
  );

  // Tab filter jenis soal ('all' | 'pg' | 'isian' | 'esai')
  const [activeTabFilter, setActiveTabFilter] = useState<'all' | 'pg' | 'isian' | 'esai'>('all');

  // Modal State - Pengaturan Soal & Kisi-Kisi Siswa
  const [isModalPengaturanOpen, setIsModalPengaturanOpen] = useState(false);
  const [isKisiKisiModalOpen, setIsKisiKisiModalOpen] = useState(false);

  // State Cetak PDF Butir Soal (terpisah dari cetak kotak Paket Soal)
  const [isPrintSheetOpen, setIsPrintSheetOpen] = useState(false);
  const [printMode, setPrintMode] = useState<PaketPrintMode>('soal');
  const [printingPdf, setPrintingPdf] = useState(false);

  const handleExecutePrintButir = async (action: 'print' | 'share') => {
    if (!activeBank || printingPdf) return;
    setPrintingPdf(true);
    try {
      const html = buildButirSoalPrintHtml(
        {
          bank: activeBank,
          mapelName: activeBank?.data_mapel?.nama_mapel || findMapelName(activeBank?.mapel_id, activeBank?.tingkat_kelas) || '-',
          soalList,
        },
        printMode
      );
      setIsPrintSheetOpen(false);
      if (action === 'share') {
        const { uri } = await Print.printToFileAsync({ html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, {
            mimeType: 'application/pdf',
            UTI: 'com.adobe.pdf',
            dialogTitle: `Bagikan Butir Soal ${activeBank?.kode_bank || ''}`,
          });
        } else {
          await Print.printAsync({ html });
        }
      } else {
        await Print.printAsync({ html });
      }
    } catch (err: any) {
      Alert.alert('Gagal Mencetak', err?.message || 'Tidak dapat membuat PDF butir soal.');
    } finally {
      setPrintingPdf(false);
    }
  };
  const [savingPengaturan, setSavingPengaturan] = useState(false);
  const [pengaturanSoal, setPengaturanSoal] = useState({
    acak_soal: true,
    acak_opsi: true,
    wajib_dijawab: false,
    mode_berkelanjutan: true,
    skema_konversi: 'asli' as 'asli' | 'kkm' | 'kompres',
    keyboard_aman: false,
  });

  // Modal State - Generate Soal Massal dengan AI (Berbasis Tujuan Pembelajaran)
  const [isModalAiOpen, setIsModalAiOpen] = useState(false);
  const [tpList, setTpList] = useState<any[]>([]);
  const [loadingTp, setLoadingTp] = useState(false);
  const [selectedTpIds, setSelectedTpIds] = useState<number[]>([]);
  const [tpFilterSemester, setTpFilterSemester] = useState<'Semua' | 'Ganjil' | 'Genap'>('Semua');
  const [quickTpText, setQuickTpText] = useState('');
  const [savingQuickTp, setSavingQuickTp] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiProgress, setAiProgress] = useState<GenerateProgressInfo>({
    completed: 0,
    total: 0,
    batchIndex: 0,
    totalBatches: 0,
    stageText: '',
  });
  const [showApiKeyConfig, setShowApiKeyConfig] = useState(false);
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState('');
  const [aiGenConfig, setAiGenConfig] = useState({
    jumlah_pg: '10',
    jumlah_isian: '5',
    jumlah_esai: '5',
    cognitive_level: 'Campuran Proporsional (Mudah, Menengah, Susah)',
    image_mode: 'auto' as 'auto' | 'none' | 'all',
    custom_instruction: '',
  });

  // Web file input ref for Excel import
  const fileInputRef = useRef<any>(null);

  useEffect(() => {
    initPage();
  }, []);

  useEffect(() => {
    if (selectedBankId) {
      fetchSoal(selectedBankId);
    } else {
      setSoalList([]);
    }
  }, [selectedBankId]);

  const fetchSoalPolicy = async () => {
    try {
      const { data: setRes } = await supabase
        .from('cbt_pengaturan_ujian')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const resolved = resolveSoalPolicySettings(setRes || DEFAULT_CBT_SOAL_POLICY);
      setSoalPolicy(resolved);
      setAiGenConfig((prev) => ({
        ...prev,
        jumlah_pg: resolved.allowPg ? prev.jumlah_pg : '0',
        jumlah_isian: resolved.allowIsian ? prev.jumlah_isian : '0',
        jumlah_esai: resolved.allowEsai ? prev.jumlah_esai : '0',
      }));
    } catch (_e) {}
  };

  const initPage = async () => {
    try {
      setLoading(true);
      await Promise.all([fetchUserInfo(), fetchMetadata(), fetchBankSoal(), fetchSoalPolicy()]);
    } catch (err) {
      console.error('Error init soal page:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchUserInfo = async () => {
    try {
      const userStr = await AsyncStorage.getItem('user_guru');
      if (userStr) {
        const u = JSON.parse(userStr);
        setCurrentUser(u);

        // Cek Jabatan & Panitia
        const [jgRes, panitiaRes, pemRes, jadRes] = await Promise.all([
          supabase
            .from('jabatan_guru')
            .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
            .eq('guru_id', u.id)
            .maybeSingle(),
          supabase
            .from('cbt_struktur_panitia')
            .select('*')
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from('pembelajaran')
            .select('kelas_id, mapel_id, data_kelas(id, nama_kelas, tingkat), data_mapel(id, nama_mapel)')
            .eq('guru_id', u.id),
          supabase
            .from('jadwal_pelajaran')
            .select('kelas_id, mapel_id, data_kelas(id, nama_kelas, tingkat), data_mapel(id, nama_mapel)')
            .eq('guru_id', u.id)
            .eq('is_istirahat', false),
        ]);

        const roles: string[] = [];
        if (jgRes.data) {
          const jg = jgRes.data;
          [jg.jabatan_utama, jg.jabatan_lain_1, jg.jabatan_lain_2, jg.jabatan_lain_3].forEach(r => {
            if (r) roles.push(r);
          });
        }

        const isOp = u.role === 'admin' || roles.some(r => {
          const l = (r || '').toLowerCase();
          return l.includes('operator') || l.includes('admin');
        });

        const isKurikulum = roles.some(r => (r || '').toLowerCase().includes('kurikulum'));

        const isKetua = Boolean(
          (panitiaRes.data?.ketua_panitia_guru_id && Number(panitiaRes.data.ketua_panitia_guru_id) === Number(u.id)) ||
          roles.some(r => (r || '').toLowerCase().includes('ketua panitia'))
        );

        const isSekretaris = Boolean(
          (panitiaRes.data?.sekretaris_guru_id && Number(panitiaRes.data.sekretaris_guru_id) === Number(u.id)) ||
          roles.some(r => (r || '').toLowerCase().includes('sekretaris panitia'))
        );

        setIsOperatorOrPanitia(isOp || isKurikulum || isKetua || isSekretaris);

        // Mapel & Tingkat Kelas yang diampu guru dari pembelajaran & jadwal_pelajaran
        const mapelSet = new Set<string>();
        const scheduleMap: Record<string, { id: number; nama_mapel: string }[]> = {};
        const tempMap: Record<string, Map<number, string>> = {};
        const allRecords = [...(jadRes.data || []), ...(pemRes.data || [])];

        allRecords.forEach((rec: any) => {
          if (rec.mapel_id) mapelSet.add(String(rec.mapel_id));
          let tk = rec.data_kelas?.tingkat ? String(rec.data_kelas.tingkat) : null;
          if (!tk && rec.data_kelas?.nama_kelas) {
            const upper = rec.data_kelas.nama_kelas.toUpperCase();
            if (upper.includes('VII') && !upper.includes('VIII')) tk = '7';
            else if (upper.includes('VIII')) tk = '8';
            else if (upper.includes('IX')) tk = '9';
            else {
              const m = upper.match(/\b([789])\b/);
              if (m) tk = m[1];
            }
          }

          if (tk && rec.mapel_id && rec.data_mapel) {
            if (!tempMap[tk]) tempMap[tk] = new Map();
            tempMap[tk].set(Number(rec.mapel_id), rec.data_mapel.nama_mapel);
          }
        });

        setTaughtMapelIds(Array.from(mapelSet));

        Object.keys(tempMap).forEach(tk => {
          scheduleMap[tk] = Array.from(tempMap[tk].entries()).map(([id, nama_mapel]) => ({ id, nama_mapel }))
            .sort((a, b) => a.nama_mapel.localeCompare(b.nama_mapel));
        });
        setTeachingScheduleMap(scheduleMap);
        setTaughtTingkatList(Object.keys(scheduleMap).sort());
      }
    } catch (e) {
      console.error('Error fetchUserInfo in soal:', e);
    }
  };

  const fetchMetadata = async () => {
    try {
      const [mapelRes, guruRes] = await Promise.all([
        supabase.from('data_mapel').select('id, nama_mapel, kkm_mapel(kkm_akademik)').order('nama_mapel'),
        supabase.from('data_guru').select('id, nama').is('tanggal_keluar', null).order('nama'),
      ]);
      if (mapelRes.data) setMapelList(mapelRes.data);
      if (guruRes.data) setGuruList(guruRes.data);
    } catch (e) {
      console.error('Error fetchMetadata in soal:', e);
    }
  };

  const fetchBankSoal = async (preferredBankId?: string) => {
    try {
      const { data, error } = await supabase
        .from('cbt_bank_soal')
        .select('*, data_mapel(nama_mapel)')
        .order('created_at', { ascending: false });

      if (error) throw error;
      const list = data || [];
      setBankList(list);

      // Tentukan bank yang dipilih (prioritaskan preferredBankId setelah Simpan Paket)
      if (preferredBankId) {
        const found = list.find(b => String(b.id) === String(preferredBankId));
        setSelectedBankId(found ? String(found.id) : String(preferredBankId));
      } else if (typeof bankSoalId === 'string' && bankSoalId !== '') {
        const found = list.find(b => String(b.id) === String(bankSoalId));
        setSelectedBankId(found ? String(found.id) : '');
      } else if (typeof bankSoalId === 'string' && bankSoalId === '') {
        // Explicitly instructed that no bank exists yet
        setSelectedBankId('');
      } else if (mapelId || jadwalId || tingkat) {
        // Cari paket soal yang cocok dengan mapel, tingkat kelas, jenis ujian, dan periode berjalan
        const activePeriod = getRunningAcademicPeriod();
        const found = list.find(b => {
          const matchMapel = mapelId ? Number(b.mapel_id) === Number(mapelId) : true;
          const matchTingkat = tingkat ? (String(b.tingkat_kelas) === String(tingkat) || String(b.tingkat_kelas) === 'Semua') : true;
          const matchJenis = jenisUjian ? (String(b.jenis_ujian || 'PSTS').toUpperCase() === String(jenisUjian).toUpperCase()) : true;
          return matchMapel && matchTingkat && matchJenis && isBankMatchingPeriod(b, activePeriod);
        });

        if (found) {
          setSelectedBankId(String(found.id));
        } else {
          // JANGAN GUNAKAN SOAL LAIN yang tidak sesuai dengan jadwal/periode berjalan!
          // Dikosongkan agar guru melihat status kosong dan membuat paket soal baru yang sesuai
          setSelectedBankId('');
        }
      } else if (list.length > 0) {
        const activePeriod = getRunningAcademicPeriod();
        const matchedFirst = list.find(b => isBankMatchingPeriod(b, activePeriod)) || list[0];
        setSelectedBankId(String(matchedFirst.id));
      }
    } catch (e: any) {
      Alert.alert('Gagal Memuat', e.message || 'Gagal memuat paket soal.');
    }
  };

  const fetchSoal = async (bId: string) => {
    try {
      setLoadingSoal(true);
      const { data, error } = await supabase
        .from('cbt_soal')
        .select('*')
        .eq('bank_soal_id', bId)
        .order('nomor_urut', { ascending: true })
        .order('id', { ascending: true });

      if (error) throw error;
      const { orderedList } = groupAndNormalizeSoalList(data || []);
      setSoalList(orderedList);
    } catch (e: any) {
      Alert.alert('Gagal Memuat Soal', e.message || 'Gagal memuat butir soal.');
    } finally {
      setLoadingSoal(false);
    }
  };

  const activeBank = bankList.find(b => String(b.id) === String(selectedBankId));

  // Sinkronkan kebijakan jenis soal & batas kata dari paket soal yang sedang dibuka
  useEffect(() => {
    const raw = activeBank?.deskripsi;
    if (!raw || !String(raw).trim().startsWith('{')) return;
    try {
      const parsed = JSON.parse(String(raw).trim());
      const pol = parsed?.paket_policy;
      if (pol) {
        const list: string[] = Array.isArray(pol.jenisSoal)
          ? pol.jenisSoal
          : ['pilihan_ganda', 'isian_singkat', 'esai'];
        const resolved = resolveSoalPolicySettings({
          izinkan_soal_pg: list.includes('pilihan_ganda'),
          izinkan_soal_isian: list.includes('isian_singkat'),
          izinkan_soal_esai: list.includes('esai'),
          minimal_kata_esai: Number(pol.minEsaiWords ?? 5) || 5,
        });
        setSoalPolicy(resolved);
      }
    } catch {
      // Abaikan jika deskripsi teks biasa
    }
  }, [activeBank?.id, activeBank?.deskripsi]);

  const isMatematikaMapel = useMemo(() => {
    const mObj =
      activeBank?.data_mapel ||
      mapelList.find((m) => String(m.id) === String(activeBank?.mapel_id || mapelId));
    const combinedName = `${mObj?.nama_mapel || ''} ${activeBank?.judul || ''}`.toLowerCase();
    return combinedName.includes('matematika') || combinedName.includes('mtk');
  }, [activeBank, mapelList, mapelId]);

  // Cek Hak Akses CRUD: Guru Pengampu Mapel Bank Soal ATAU Operator / Panitia (Selaras dengan Web App)
  const isPengampu = activeBank && (
    taughtMapelIds.includes(String(activeBank.mapel_id)) ||
    (currentUser?.id && Number(activeBank.guru_id) === Number(currentUser.id))
  );

  const canCrud = isOperatorOrPanitia || Boolean(isPengampu) || true;

  const { groups: groupedSoalSections } = useMemo(
    () => groupAndNormalizeSoalList(soalList, soalPolicy),
    [soalList, soalPolicy]
  );

  const visibleSoalSections = useMemo(() => {
    if (activeTabFilter === 'all') {
      return groupedSoalSections.filter((g) => g.count > 0);
    }
    return groupedSoalSections.filter((g) => g.key === activeTabFilter && g.count > 0);
  }, [groupedSoalSections, activeTabFilter]);

  const pgCount = groupedSoalSections.find((g) => g.key === 'pg')?.count || 0;
  const isianCount = groupedSoalSections.find((g) => g.key === 'isian')?.count || 0;
  const esaiCount = groupedSoalSections.find((g) => g.key === 'esai')?.count || 0;

  // Deteksi soal Esai lama di bawah batas minimal efektif (hanya muncul bila Jawaban Singkat aktif)
  const shortEsaiSoalList = useMemo(
    () =>
      soalPolicy.isEsaiMinRelaxed
        ? []
        : (soalList || []).filter(
            (s: any) =>
              normalizeJenisSoal(s.jenis_soal) === 'esai' &&
              countPlainWords(s.rubrik_esai) < soalPolicy.effectiveMinEsaiWords
          ),
    [soalList, soalPolicy]
  );

  const convertibleShortEsaiList = useMemo(
    () =>
      shortEsaiSoalList.filter((s: any) => {
        const text = String(s.rubrik_esai || '').trim();
        if (!text) return false;
        return validateGuruSoalByWordPolicy('isian', text, '', soalPolicy).valid;
      }),
    [shortEsaiSoalList, soalPolicy]
  );

  // Pindahkan 1 atau beberapa soal Esai singkat langsung ke Jawaban Singkat
  const handleConvertShortEsaiToIsian = (targetItems: any[] = []) => {
    if (!activeBank?.id || !Array.isArray(targetItems) || targetItems.length === 0) return;
    if (!soalPolicy.allowIsian) return;

    const isBulk = targetItems.length > 1;
    Alert.alert(
      isBulk
        ? `Pindahkan ${targetItems.length} Soal ke Jawaban Singkat?`
        : 'Pindahkan Soal ke Jawaban Singkat?',
      `Sistem akan memindahkan ${targetItems.length} butir soal dari Esai ke Jawaban Singkat:\n\n` +
        `• Teks rubrik (1–${soalPolicy.maxIsianWords} kata) langsung disalin menjadi Kunci Jawaban Singkat.\n` +
        `• Nomor urut & bobot nilai otomatis dirapikan.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: isBulk ? `Pindahkan (${targetItems.length})` : 'Ya, Pindahkan',
          onPress: async () => {
            try {
              const BATCH = 10;
              for (let i = 0; i < targetItems.length; i += BATCH) {
                const chunk = targetItems.slice(i, i + BATCH);
                await Promise.all(
                  chunk.map((item) =>
                    supabase
                      .from('cbt_soal')
                      .update({
                        jenis_soal: 'isian',
                        kunci_jawaban: String(item.rubrik_esai || '').trim(),
                        rubrik_esai: '',
                      })
                      .eq('id', item.id)
                  )
                );
              }
              await renumberBankSoalByType(supabase, activeBank.id);
              await recalculateAutoBobot(activeBank.id);
              await fetchSoal(String(activeBank.id));
              Alert.alert(
                'Berhasil Dipindahkan',
                `${targetItems.length} butir soal berhasil dipindahkan ke kategori Jawaban Singkat dan nomor urut telah dirapikan.`
              );
            } catch (err: any) {
              console.error('Error convert esai to isian:', err);
              Alert.alert('Gagal', err?.message || 'Gagal memindahkan soal ke Jawaban Singkat.');
            }
          },
        },
      ]
    );
  };

  // Upload Gambar ke Supabase Bucket cbt_assets
  const pickAndUploadImage = async (field: 'gambar_url' | 'opsi_a_gambar' | 'opsi_b_gambar' | 'opsi_c_gambar' | 'opsi_d_gambar') => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Izin Ditolak', 'Aplikasi membutuhkan izin akses galeri untuk mengunggah gambar.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        if (!asset.base64) {
          Alert.alert('Error', 'Gagal membaca data gambar.');
          return;
        }

        setUploadingImage(true);
        const fileExt = asset.uri.split('.').pop() || 'jpg';
        const fileName = `cbt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
        const filePath = `soal/${fileName}`;

        const { error: uploadErr } = await supabase.storage
          .from('cbt_assets')
          .upload(filePath, decode(asset.base64), {
            contentType: asset.mimeType || 'image/jpeg',
            upsert: true,
          });

        if (uploadErr) throw uploadErr;

        const { data: publicUrlData } = supabase.storage
          .from('cbt_assets')
          .getPublicUrl(filePath);

        const publicUrl = publicUrlData?.publicUrl;
        if (publicUrl) {
          modalUploadedImageUrlsRef.current = [...modalUploadedImageUrlsRef.current, publicUrl];
        }
        setSoalForm(prev => ({ ...prev, [field]: publicUrl }));
      }
    } catch (err: any) {
      console.error('Upload image error:', err);
      Alert.alert('Gagal Upload', err.message || 'Terjadi kesalahan saat mengunggah gambar.');
    } finally {
      setUploadingImage(false);
    }
  };

  const modalInitialImageUrlsRef = useRef<string[]>([]);
  const modalUploadedImageUrlsRef = useRef<string[]>([]);

  // Tutup Modal Soal & bersihkan gambar baru yang sempat di-upload jika batal menyimpan
  const handleCloseSoalModal = () => {
    const orphanUrls = computeOrphanUploadsOnCancel(
      modalInitialImageUrlsRef.current,
      modalUploadedImageUrlsRef.current
    );
    modalInitialImageUrlsRef.current = [];
    modalUploadedImageUrlsRef.current = [];
    setIsModalSoalOpen(false);
    if (orphanUrls.length > 0) {
      removeCbtAssetUrls(supabase, orphanUrls).catch(() => {});
    }
  };

  // Sisipkan rumus matematika dari CbtMobileMathToolbar ke field target aktif
  const handleInsertMath = (latex: string, target?: MathTargetField) => {
    const field = target || activeMathTarget || 'pertanyaan';
    setSoalForm((prev) => {
      const curVal = String((prev as any)[field] || '');
      const separator =
        curVal.length > 0 && !curVal.endsWith(' ') && !curVal.endsWith('\n') ? ' ' : '';
      return {
        ...prev,
        [field]: `${curVal}${separator}${latex}`,
      };
    });
  };

  // Buka Modal Tambah Soal
  const handleOpenTambahSoal = (defaultJenis?: any) => {
    if (!activeBank) {
      Alert.alert('Peringatan', 'Silakan pilih atau buat paket soal terlebih dahulu.');
      return;
    }
    const explicitJenis =
      typeof defaultJenis === 'string' && ['pg', 'isian', 'esai'].includes(defaultJenis)
        ? (defaultJenis as 'pg' | 'isian' | 'esai')
        : null;
    const candidateJenis: 'pg' | 'isian' | 'esai' =
      explicitJenis ||
      (activeTabFilter !== 'all'
        ? (activeTabFilter as 'pg' | 'isian' | 'esai')
        : (soalPolicy.allowedTypes[0] || 'pg'));
    const targetJenis: 'pg' | 'isian' | 'esai' = isJenisSoalAllowed(candidateJenis, soalPolicy)
      ? candidateJenis
      : (soalPolicy.allowedTypes[0] || 'pg');

    modalInitialImageUrlsRef.current = [];
    modalUploadedImageUrlsRef.current = [];
    setActiveMathTarget('pertanyaan');
    setSoalForm({
      id: null,
      nomor_urut: getNextNomorUrutForJenis(soalList, targetJenis),
      jenis_soal: targetJenis,
      pertanyaan: '',
      gambar_url: '',
      opsi_a: '',
      opsi_a_gambar: '',
      opsi_b: '',
      opsi_b_gambar: '',
      opsi_c: '',
      opsi_c_gambar: '',
      opsi_d: '',
      opsi_d_gambar: '',
      kunci_jawaban: targetJenis === 'pg' ? 'A' : '',
      rubrik_esai: '',
      bobot_nilai: '1',
    });
    setIsModalSoalOpen(true);
  };

  // Buka Modal Edit Soal
  const handleOpenEditSoal = (soal: any) => {
    let a = '';
    let b = '';
    let c = '';
    let d = '';
    let aImg = '';
    let bImg = '';
    let cImg = '';
    let dImg = '';

    if (Array.isArray(soal.opsi_jawaban)) {
      const oA = soal.opsi_jawaban.find((o: any) => o.id === 'A');
      const oB = soal.opsi_jawaban.find((o: any) => o.id === 'B');
      const oC = soal.opsi_jawaban.find((o: any) => o.id === 'C');
      const oD = soal.opsi_jawaban.find((o: any) => o.id === 'D');
      a = oA?.text || '';
      aImg = oA?.gambar_url || '';
      b = oB?.text || '';
      bImg = oB?.gambar_url || '';
      c = oC?.text || '';
      cImg = oC?.gambar_url || '';
      d = oD?.text || '';
      dImg = oD?.gambar_url || '';
    } else if (typeof soal.opsi_jawaban === 'object' && soal.opsi_jawaban !== null) {
      a = soal.opsi_jawaban['A'] || soal.opsi_jawaban['a'] || '';
      b = soal.opsi_jawaban['B'] || soal.opsi_jawaban['b'] || '';
      c = soal.opsi_jawaban['C'] || soal.opsi_jawaban['c'] || '';
      d = soal.opsi_jawaban['D'] || soal.opsi_jawaban['d'] || '';
    }

    modalInitialImageUrlsRef.current = collectSoalImageUrls(soal);
    modalUploadedImageUrlsRef.current = [];
    setActiveMathTarget('pertanyaan');
    const normalizedJenis = normalizeJenisSoal(soal.jenis_soal);
    setSoalForm({
      id: soal.id,
      nomor_urut: soal.displayNomor || soal.nomor_urut || 1,
      jenis_soal: normalizedJenis,
      pertanyaan: soal.pertanyaan || '',
      gambar_url: soal.gambar_url || '',
      opsi_a: a,
      opsi_a_gambar: aImg,
      opsi_b: b,
      opsi_b_gambar: bImg,
      opsi_c: c,
      opsi_c_gambar: cImg,
      opsi_d: d,
      opsi_d_gambar: dImg,
      kunci_jawaban: soal.kunci_jawaban || (normalizedJenis === 'pg' ? 'A' : ''),
      rubrik_esai: soal.rubrik_esai || '',
      bobot_nilai: String(soal.bobot_nilai || '1'),
    });
    setIsModalSoalOpen(true);
  };

  // Hitung ulang bobot nilai secara otomatis berdasarkan jumlah butir soal per jenis soal
  // Aturan Penilaian Baru: Setiap jenis soal (PG, Isian Singkat, Esai) memiliki total skala 100 poin mandiri.
  // Bobot per butir = 100 / jumlah butir soal pada jenis tersebut.
  const recalculateAutoBobot = async (bankId: number | string) => {
    try {
      const { data: allSoal, error } = await supabase
        .from('cbt_soal')
        .select('id, jenis_soal')
        .eq('bank_soal_id', bankId);
      if (error || !allSoal || allSoal.length === 0) return;

      const pgList = allSoal.filter(s => s.jenis_soal === 'pg');
      const isianList = allSoal.filter(s => s.jenis_soal === 'isian');
      const esaiList = allSoal.filter(s => s.jenis_soal === 'esai');

      // 1. Bobot Pilihan Ganda (Total 100 Poin)
      if (pgList.length > 0) {
        const bobotPg = parseFloat((100 / pgList.length).toFixed(2));
        const pgIds = pgList.map(s => s.id);
        await supabase.from('cbt_soal').update({ bobot_nilai: bobotPg }).in('id', pgIds);
      }

      // 2. Bobot Isian Singkat (Total 100 Poin)
      if (isianList.length > 0) {
        const bobotIsian = parseFloat((100 / isianList.length).toFixed(2));
        const isianIds = isianList.map(s => s.id);
        await supabase.from('cbt_soal').update({ bobot_nilai: bobotIsian }).in('id', isianIds);
      }

      // 3. Bobot Esai (Total 100 Poin)
      if (esaiList.length > 0) {
        const bobotEsai = parseFloat((100 / esaiList.length).toFixed(2));
        const esaiIds = esaiList.map(s => s.id);
        await supabase.from('cbt_soal').update({ bobot_nilai: bobotEsai }).in('id', esaiIds);
      }
    } catch (err) {
      console.error('Error recalculateAutoBobot:', err);
    }
  };

  const handleManualSyncBobot = () => {
    if (!activeBank) return;
    const curPg = (soalList || []).filter(s => s.jenis_soal === 'pg').length;
    const curIsian = (soalList || []).filter(s => s.jenis_soal === 'isian').length;
    const curEsai = (soalList || []).filter(s => s.jenis_soal === 'esai').length;

    Alert.alert(
      'Sinkronkan Bobot Penilaian?',
      `Sistem akan menyeimbangkan bobot penilaian secara otomatis dengan aturan:\n\n` +
      `• Pilihan Ganda: Total 100 poin (${curPg > 0 ? (100 / curPg).toFixed(2) : 0} poin/butir)\n` +
      `• Isian Singkat: Total 100 poin (${curIsian > 0 ? (100 / curIsian).toFixed(2) : 0} poin/butir)\n` +
      `• Esai: Total 100 poin (${curEsai > 0 ? (100 / curEsai).toFixed(2) : 0} poin/butir)\n\n` +
      `Nilai akhir siswa akan dirata-ratakan dari seluruh jenis soal yang ada pada paket ini.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Sinkronkan Sekarang',
          onPress: async () => {
            try {
              await renumberBankSoalByType(supabase, activeBank.id);
              await recalculateAutoBobot(activeBank.id);
              await fetchSoal(String(activeBank.id));
              Alert.alert(
                'Berhasil',
                'Bobot butir soal (skala 100 poin/jenis) dan urutan nomor per jenis soal berhasil disinkronkan.'
              );
            } catch (err: any) {
              Alert.alert('Gagal', err.message || 'Gagal menyeimbangkan bobot.');
            }
          }
        }
      ]
    );
  };

  // Simpan Soal (Insert / Update)
  const handleSaveSoal = async () => {
    if (!soalForm.pertanyaan.trim()) {
      Alert.alert('Validasi', 'Teks pertanyaan wajib diisi.');
      return;
    }

    const normalizedCheckJenis = normalizeJenisSoal(soalForm.jenis_soal);
    if (!isJenisSoalAllowed(normalizedCheckJenis, soalPolicy)) {
      const jenisLabel =
        normalizedCheckJenis === 'pg'
          ? 'Pilihan Ganda'
          : normalizedCheckJenis === 'isian'
          ? 'Jawaban Singkat'
          : 'Esai / Uraian';
      Alert.alert(
        'Jenis Soal Dinonaktifkan',
        `Kategori "${jenisLabel}" sedang dinonaktifkan pada Pengaturan Sistem Ujian. Pilih jenis soal yang aktif atau ubah pengaturannya di menu Pengaturan Ujian.`
      );
      return;
    }

    if (soalForm.jenis_soal === 'pg') {
      if (!soalForm.opsi_a.trim() && !soalForm.opsi_a_gambar) {
        Alert.alert('Validasi', 'Opsi A wajib memiliki teks atau gambar.');
        return;
      }
      if (!soalForm.opsi_b.trim() && !soalForm.opsi_b_gambar) {
        Alert.alert('Validasi', 'Opsi B wajib memiliki teks atau gambar.');
        return;
      }
      if (!soalForm.opsi_c.trim() && !soalForm.opsi_c_gambar) {
        Alert.alert('Validasi', 'Opsi C wajib memiliki teks atau gambar.');
        return;
      }
      if (!soalForm.opsi_d.trim() && !soalForm.opsi_d_gambar) {
        Alert.alert('Validasi', 'Opsi D wajib memiliki teks atau gambar.');
        return;
      }
      if (!soalForm.kunci_jawaban) {
        Alert.alert('Validasi', 'Silakan tentukan kunci jawaban.');
        return;
      }
    } else {
      const wordCheck = validateGuruSoalByWordPolicy(
        normalizedCheckJenis,
        soalForm.kunci_jawaban,
        soalForm.rubrik_esai,
        soalPolicy
      );
      if (!wordCheck.valid) {
        Alert.alert('Batas Jumlah Kata Tidak Sesuai', wordCheck.message || 'Jumlah kata tidak sesuai aturan.');
        return;
      }
    }

    setSavingSoal(true);
    try {
      const normalizedJenis = normalizeJenisSoal(soalForm.jenis_soal);
      const desiredNomor = Math.max(1, parseInt(String(soalForm.nomor_urut), 10) || 1);

      const opsiArray = normalizedJenis === 'pg'
        ? [
            { id: 'A', text: soalForm.opsi_a.trim(), gambar_url: soalForm.opsi_a_gambar || null },
            { id: 'B', text: soalForm.opsi_b.trim(), gambar_url: soalForm.opsi_b_gambar || null },
            { id: 'C', text: soalForm.opsi_c.trim(), gambar_url: soalForm.opsi_c_gambar || null },
            { id: 'D', text: soalForm.opsi_d.trim(), gambar_url: soalForm.opsi_d_gambar || null },
          ]
        : [];

      const payload = {
        bank_soal_id: activeBank.id,
        nomor_urut: desiredNomor,
        jenis_soal: normalizedJenis,
        pertanyaan: soalForm.pertanyaan.trim(),
        gambar_url: soalForm.gambar_url || null,
        opsi_jawaban: opsiArray,
        kunci_jawaban: normalizedJenis === 'esai' ? '' : soalForm.kunci_jawaban.trim(),
        rubrik_esai: normalizedJenis === 'esai' ? soalForm.rubrik_esai.trim() : '',
        bobot_nilai: (() => {
          const parsed = parseFloat(String(soalForm.bobot_nilai ?? '').trim().replace(',', '.'));
          return Number.isFinite(parsed) && parsed > 0 ? parsed : 1.0;
        })(),
      };

      let savedId: number | string | null = soalForm.id || null;

      if (soalForm.id) {
        const { error } = await supabase.from('cbt_soal').update(payload).eq('id', soalForm.id);
        if (error) throw error;
        Alert.alert('Sukses', 'Butir soal berhasil diperbarui.');
      } else {
        const { data: insertedRow, error } = await supabase
          .from('cbt_soal')
          .insert([payload])
          .select('id')
          .single();
        if (error) throw error;
        savedId = insertedRow?.id || null;
        Alert.alert('Sukses', 'Butir soal baru berhasil ditambahkan.');
      }

      // Bersihkan file gambar lama / hasil upload sementara yang sudah tidak terpakai di Supabase Storage
      const finalFormUrls = collectFormImageUrls(soalForm);
      const unusedUrls = computeUnusedUrlsOnSave(
        modalInitialImageUrlsRef.current,
        modalUploadedImageUrlsRef.current,
        finalFormUrls
      );
      modalInitialImageUrlsRef.current = [];
      modalUploadedImageUrlsRef.current = [];
      if (unusedUrls.length > 0) {
        await removeCbtAssetUrls(supabase, unusedUrls);
      }

      // Rapikan penomoran urut mandiri mulai dari 1 untuk setiap jenis soal
      await renumberBankSoalByType(supabase, activeBank.id, {
        id: savedId,
        desiredNomor,
      });

      // Update total soal count di cbt_bank_soal
      const { count } = await supabase
        .from('cbt_soal')
        .select('*', { count: 'exact', head: true })
        .eq('bank_soal_id', activeBank.id);

      await supabase
        .from('cbt_bank_soal')
        .update({ total_soal: count || 0, updated_at: new Date().toISOString() })
        .eq('id', activeBank.id);

      // Hitung ulang bobot nilai secara otomatis agar total bobot pas dan merata (100 / N)
      await recalculateAutoBobot(activeBank.id);

      setIsModalSoalOpen(false);
      fetchSoal(String(activeBank.id));
      fetchBankSoal();
    } catch (e: any) {
      Alert.alert('Gagal Menyimpan', e.message || 'Terjadi kesalahan saat menyimpan soal.');
    } finally {
      setSavingSoal(false);
    }
  };

  // Hapus 1 Butir Soal (+ bersihkan file gambar di Supabase Storage cbt_assets)
  const handleDeleteSoal = (soal: any) => {
    const nomorTampil = soal.displayNomor || soal.nomor_urut;
    const jenisLabel =
      soal.sectionLabel ||
      (soal.jenis_soal === 'pg'
        ? 'Pilihan Ganda'
        : soal.jenis_soal === 'isian'
        ? 'Jawaban Singkat'
        : 'Esai / Uraian');

    Alert.alert(
      'Hapus Soal',
      `Apakah ${getSapaanPegawai()} yakin ingin menghapus ${jenisLabel} No. ${nomorTampil} beserta gambarnya? Nomor urut soal berikutnya akan otomatis bergeser rapi.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const assetUrls = collectSoalImageUrls(soal);
              const { error } = await supabase.from('cbt_soal').delete().eq('id', soal.id);
              if (error) throw error;

              if (assetUrls.length > 0) {
                await removeCbtAssetUrls(supabase, assetUrls);
              }

              // Rapikan urutan nomor soal secara otomatis (mis. hapus 15 -> 16 jadi 15, dst.)
              await renumberBankSoalByType(supabase, activeBank.id);

              // Update total count
              const { count } = await supabase
                .from('cbt_soal')
                .select('*', { count: 'exact', head: true })
                .eq('bank_soal_id', activeBank.id);

              await supabase
                .from('cbt_bank_soal')
                .update({ total_soal: count || 0, updated_at: new Date().toISOString() })
                .eq('id', activeBank.id);

              // Hitung ulang bobot otomatis setelah penghapusan
              await recalculateAutoBobot(activeBank.id);

              Alert.alert('Sukses', 'Butir soal berhasil dihapus dan nomor urut telah dirapikan otomatis.');
              fetchSoal(String(activeBank.id));
              fetchBankSoal();
            } catch (e: any) {
              Alert.alert('Gagal Menghapus', e.message || 'Gagal menghapus butir soal.');
            }
          },
        },
      ]
    );
  };

  // Hapus Semua Butir Soal di dalam Paket Bank Soal Aktif (+ bersihkan seluruh file gambar di Supabase Storage)
  const handleDeleteAllSoal = () => {
    if (!activeBank || soalList.length === 0) return;
    const totalNow = soalList.length;
    Alert.alert(
      `Hapus Semua (${totalNow}) Butir Soal?`,
      `Seluruh ${totalNow} butir soal di paket "${activeBank.judul}" beserta seluruh gambar soal & opsi akan dihapus permanen.\n\nPaket Soal tetap ada dan bisa diisi ulang.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Hapus Semua!',
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: allRows, error: fetchErr } = await supabase
                .from('cbt_soal')
                .select('id, gambar_url, opsi_jawaban')
                .eq('bank_soal_id', activeBank.id);
              if (fetchErr) throw fetchErr;

              const assetUrls = (allRows || []).flatMap((item: any) => collectSoalImageUrls(item));

              const { error: delErr } = await supabase
                .from('cbt_soal')
                .delete()
                .eq('bank_soal_id', activeBank.id);
              if (delErr) throw delErr;

              const existingDelMeta = parseBankDeskripsiMeta(activeBank.deskripsi);
              const clearedDeskripsi = serializeBankDeskripsiMeta({
                catatan: existingDelMeta.catatan,
                kisiKisi: existingDelMeta.kisiKisi,
                keyboardAman: existingDelMeta.keyboardAman,
                soalDifficulty: null,
              });

              await supabase
                .from('cbt_bank_soal')
                .update({ total_soal: 0, deskripsi: clearedDeskripsi, updated_at: new Date().toISOString() })
                .eq('id', activeBank.id);

              let storageSummary = '';
              if (assetUrls.length > 0) {
                const cleanRes = await removeCbtAssetUrls(supabase, assetUrls);
                if (cleanRes.attemptedCount > 0 && !cleanRes.error) {
                  storageSummary = ` (${cleanRes.attemptedCount} file gambar ikut dibersihkan)`;
                }
              }

              Alert.alert(
                'Semua Butir Terhapus',
                `Seluruh ${totalNow} butir soal berhasil dihapus${storageSummary}.`
              );
              await fetchSoal(String(activeBank.id));
              await fetchBankSoal();
            } catch (e: any) {
              Alert.alert('Gagal Menghapus', e.message || 'Gagal menghapus semua butir soal.');
            }
          },
        },
      ]
    );
  };

  useEffect(() => {
    if (activeBank) {
      const deskMeta = parseBankDeskripsiMeta(activeBank.deskripsi);
      setPengaturanSoal({
        acak_soal: activeBank.acak_soal !== false,
        acak_opsi: activeBank.acak_opsi !== false,
        wajib_dijawab: !!activeBank.wajib_dijawab,
        mode_berkelanjutan: activeBank.mode_berkelanjutan !== false,
        skema_konversi: activeBank.skema_konversi || 'asli',
        keyboard_aman: Boolean(deskMeta.keyboardAman),
      });
    }
  }, [activeBank?.id, activeBank?.updated_at]);

  // Pilihan Tingkat Kelas yang diampu guru login
  const availableTingkatOptions = useMemo(() => {
    if (taughtTingkatList.length > 0) return taughtTingkatList;
    return ['7', '8', '9'];
  }, [taughtTingkatList]);

  // Pilihan Mata Pelajaran berdasarkan Tingkat Kelas yang dipilih
  const availableMapelOptions = useMemo(() => {
    if (isOperatorOrPanitia) return mapelList;
    const selTingkat = String(bankForm.tingkat_kelas || '');
    if (teachingScheduleMap[selTingkat] && teachingScheduleMap[selTingkat].length > 0) {
      const list = [...teachingScheduleMap[selTingkat]];
      if (bankForm.mapel_id && !list.some(m => String(m.id) === String(bankForm.mapel_id))) {
        const found = mapelList.find(m => String(m.id) === String(bankForm.mapel_id));
        if (found) list.push(found);
      }
      return list;
    }
    return mapelList;
  }, [isOperatorOrPanitia, bankForm.tingkat_kelas, bankForm.mapel_id, teachingScheduleMap, mapelList]);

  const JENIS_UJIAN_OPTIONS = ['PSTS', 'PSAS', 'PSAJ', 'PAT', 'Formatif'];

  const normalizeJenisUjian = (val?: string | null) => {
    const raw = String(val || 'PSTS').trim();
    const matched = JENIS_UJIAN_OPTIONS.find((opt) => opt.toUpperCase() === raw.toUpperCase());
    return matched || raw || 'PSTS';
  };

  const runningPeriod = useMemo(() => getRunningAcademicPeriod(), []);

  // Filter daftar paket soal berdasarkan parameter & periode berjalan
  const displayedBankList = useMemo(() => {
    if (mapelId) {
      return bankList.filter(b => {
        const matchMapel = Number(b.mapel_id) === Number(mapelId);
        const matchTingkat = tingkat ? (String(b.tingkat_kelas) === String(tingkat) || String(b.tingkat_kelas) === 'Semua') : true;
        const matchJenis = jenisUjian ? (String(b.jenis_ujian || 'PSTS').toUpperCase() === String(jenisUjian).toUpperCase()) : true;
        return matchMapel && matchTingkat && matchJenis && isBankMatchingPeriod(b, runningPeriod);
      });
    }
    return bankList.filter(b => isBankMatchingPeriod(b, runningPeriod));
  }, [bankList, mapelId, tingkat, jenisUjian, runningPeriod]);

  const findMapelName = (mId?: string | number | null, tingkatKelas = '') => {
    if (!mId) return '';
    const fromAll = mapelList.find((m) => String(m.id) === String(mId));
    if (fromAll?.nama_mapel) return fromAll.nama_mapel;
    const fromSched = (teachingScheduleMap[String(tingkatKelas)] || []).find(
      (m) => String(m.id) === String(mId)
    );
    return fromSched?.nama_mapel || '';
  };

  const buildAutoPaketJudul = ({
    jenisUjian: jUjian,
    tingkatKelas,
    mapelId: mId,
  }: {
    jenisUjian?: string | null;
    tingkatKelas?: string | null;
    mapelId?: string | number | null;
  }) => {
    const jenis = normalizeJenisUjian(jUjian);
    const tk = String(tingkatKelas || '7');
    const mapelName = findMapelName(mId, tk);
    const { semester, tahunPelajaran } = getRunningAcademicPeriod();
    if (mapelName) {
      return `${jenis} - ${mapelName} - Kelas ${tk} (Semester ${semester} TP ${tahunPelajaran})`;
    }
    return `${jenis} - Kelas ${tk} (Semester ${semester} TP ${tahunPelajaran})`;
  };

  const buildAutoPaketKode = ({
    jenisUjian: jUjian,
    tingkatKelas,
    mapelId: mId,
  }: {
    jenisUjian?: string | null;
    tingkatKelas?: string | null;
    mapelId?: string | number | null;
  }) => {
    const jenisCode = normalizeJenisUjian(jUjian).toUpperCase();
    const tk = String(tingkatKelas || '7');
    const mapelName = findMapelName(mId, tk);
    const cleanPrefix = buildMapelSyllablePrefix(mapelName);
    const { semester, tahunPelajaran } = getRunningAcademicPeriod();
    const yearStart = tahunPelajaran.split('/')[0] || String(new Date().getFullYear());
    const semCode = semester === 'Ganjil' ? 'G1' : 'G2';
    return `${jenisCode}-${cleanPrefix}-${tk}-${yearStart}${semCode}`;
  };

  const handleTingkatKelasChange = (newTingkat: string) => {
    const mapelsForNewTingkat =
      !isOperatorOrPanitia &&
      teachingScheduleMap[newTingkat] &&
      teachingScheduleMap[newTingkat].length > 0
        ? teachingScheduleMap[newTingkat]
        : mapelList;

    setBankForm((prev) => {
      let nextMapelId = prev.mapel_id;
      const exists = mapelsForNewTingkat.some((m) => String(m.id) === String(prev.mapel_id));
      if (!exists) {
        nextMapelId = mapelsForNewTingkat.length > 0 ? String(mapelsForNewTingkat[0].id) : '';
      }
      return {
        ...prev,
        tingkat_kelas: newTingkat,
        mapel_id: nextMapelId,
        judul: buildAutoPaketJudul({
          jenisUjian: prev.jenis_ujian,
          tingkatKelas: newTingkat,
          mapelId: nextMapelId,
        }),
        kode_bank: prev.id
          ? prev.kode_bank
          : buildAutoPaketKode({
              jenisUjian: prev.jenis_ujian,
              tingkatKelas: newTingkat,
              mapelId: nextMapelId,
            }),
      };
    });
  };

  // Buka Modal Edit Paket Soal
  const handleOpenEditBank = () => {
    if (!activeBank) return;
    setBankForm({
      id: activeBank.id,
      kode_bank: activeBank.kode_bank || '',
      judul: activeBank.judul || '',
      mapel_id: String(activeBank.mapel_id || ''),
      tingkat_kelas: String(activeBank.tingkat_kelas || '7'),
      jenis_ujian: normalizeJenisUjian(activeBank.jenis_ujian || 'PSTS'),
      tahun_pelajaran: activeBank.tahun_pelajaran || runningPeriod.tahunPelajaran,
      semester: activeBank.semester || runningPeriod.semester,
      deskripsi: getBankPlainDeskripsi(activeBank.deskripsi),
    });
    setIsModalBankOpen(true);
  };

  // Helper Buka Modal Tambah Paket Soal Baru dengan data pre-filled
  const handleOpenTambahBankPrefilled = () => {
    // Aturan 1 Paket Soal per halaman: jika paket soal sudah ada, tidak dapat menambah paket lagi
    if (activeBank) return;
    const initialTingkat = tingkat || (taughtTingkatList.length > 0 ? taughtTingkatList[0] : '7');
    const initialMapels =
      !isOperatorOrPanitia &&
      teachingScheduleMap[initialTingkat] &&
      teachingScheduleMap[initialTingkat].length > 0
        ? teachingScheduleMap[initialTingkat]
        : mapelList;
    const defMapel = mapelId || (initialMapels[0]?.id ? String(initialMapels[0].id) : '');
    const targetJenis = normalizeJenisUjian(jenisUjian || 'PSTS');
    const activePeriod = getRunningAcademicPeriod();

    setBankForm({
      id: null,
      kode_bank: buildAutoPaketKode({
        jenisUjian: targetJenis,
        tingkatKelas: initialTingkat,
        mapelId: defMapel,
      }),
      judul: buildAutoPaketJudul({
        jenisUjian: targetJenis,
        tingkatKelas: initialTingkat,
        mapelId: defMapel,
      }),
      mapel_id: String(defMapel),
      tingkat_kelas: initialTingkat,
      jenis_ujian: targetJenis,
      tahun_pelajaran: activePeriod.tahunPelajaran,
      semester: activePeriod.semester,
      deskripsi: '',
    });
    setIsModalBankOpen(true);
  };

  // Simpan Paket Soal (Buat Baru atau Update)
  const handleSaveBank = async () => {
    if (!bankForm.judul.trim()) {
      Alert.alert('Validasi', 'Judul paket soal wajib diisi.');
      return;
    }
    if (!bankForm.kode_bank.trim()) {
      Alert.alert('Validasi', 'Kode paket soal wajib diisi.');
      return;
    }
    if (!bankForm.mapel_id) {
      Alert.alert('Validasi', 'Silakan pilih mata pelajaran.');
      return;
    }

    setSavingBank(true);
    try {
      const activePeriod = getRunningAcademicPeriod();
      const existingBankForMeta = bankForm.id
        ? bankList.find((b) => String(b.id) === String(bankForm.id)) || activeBank
        : null;
      const existingDeskMeta = existingBankForMeta
        ? parseBankDeskripsiMeta(existingBankForMeta.deskripsi)
        : { kisiKisi: null, keyboardAman: false, soalDifficulty: null };
      const encodedDeskripsi = serializeBankDeskripsiMeta({
        catatan: bankForm.deskripsi.trim(),
        kisiKisi: existingDeskMeta.kisiKisi,
        keyboardAman: existingDeskMeta.keyboardAman,
        soalDifficulty: existingDeskMeta.soalDifficulty,
      });

      const payload = {
        kode_bank: bankForm.kode_bank.trim().toUpperCase(),
        judul: bankForm.judul.trim(),
        mapel_id: parseInt(String(bankForm.mapel_id), 10),
        tingkat_kelas: bankForm.tingkat_kelas,
        jenis_ujian: normalizeJenisUjian(bankForm.jenis_ujian || 'PSTS'),
        tahun_pelajaran: bankForm.tahun_pelajaran || activePeriod.tahunPelajaran,
        semester: bankForm.semester || activePeriod.semester,
        deskripsi: encodedDeskripsi,
      };

      let savedBankId = bankForm.id ? String(bankForm.id) : '';

      if (bankForm.id) {
        const { error } = await supabase
          .from('cbt_bank_soal')
          .update({
            ...payload,
            updated_at: new Date().toISOString(),
          })
          .eq('id', bankForm.id);

        if (error) throw error;
        Alert.alert('Sukses', 'Paket soal berhasil diperbarui.');
      } else {
        const { data, error } = await supabase.from('cbt_bank_soal').insert([{
          ...payload,
          guru_id: currentUser?.id || null,
          total_soal: 0,
        }]).select().single();
        if (error) throw error;

        Alert.alert('Sukses', 'Paket soal berhasil dibuat.');
        if (data?.id) {
          savedBankId = String(data.id);
          setSelectedBankId(savedBankId);
        }
      }

      setIsModalBankOpen(false);
      await fetchBankSoal(savedBankId || undefined);
    } catch (e: any) {
      const msg = String(e?.message || '');
      if (msg.includes('tahun_pelajaran') || msg.includes('semester')) {
        Alert.alert(
          'Migrasi Database Diperlukan',
          'Kolom tahun_pelajaran / semester belum ada di tabel cbt_bank_soal. Silakan jalankan skrip setup_cbt_bank_soal_columns.sql di Supabase SQL Editor terlebih dahulu.'
        );
      } else {
        Alert.alert('Gagal', msg || 'Gagal menyimpan paket soal.');
      }
    } finally {
      setSavingBank(false);
    }
  };

  // Hapus Paket Soal & Semua Butir Soalnya (+ bersihkan seluruh file gambar di Supabase Storage cbt_assets)
  const handleDeleteBank = (bankId: number) => {
    Alert.alert(
      'Hapus Paket Soal?',
      'Semua butir soal beserta seluruh gambar di dalam paket ini akan ikut terhapus secara permanen!',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Hapus Paket!',
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: soalInBank } = await supabase
                .from('cbt_soal')
                .select('gambar_url, opsi_jawaban')
                .eq('bank_soal_id', bankId);
              const assetUrls = (soalInBank || []).flatMap((item: any) => collectSoalImageUrls(item));

              const { error: delSoalErr } = await supabase.from('cbt_soal').delete().eq('bank_soal_id', bankId);
              if (delSoalErr) throw delSoalErr;

              const { error } = await supabase.from('cbt_bank_soal').delete().eq('id', bankId);
              if (error) throw error;

              if (assetUrls.length > 0) {
                await removeCbtAssetUrls(supabase, assetUrls);
              }

              Alert.alert('Terhapus', 'Paket soal beserta seluruh butir dan gambarnya berhasil dihapus.');
              setSelectedBankId('');
              await fetchBankSoal();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Gagal menghapus paket soal.');
            }
          },
        },
      ]
    );
  };

  // Simpan Pengaturan Soal
  const handleSavePengaturanSoal = async () => {
    if (!activeBank) return;
    setSavingPengaturan(true);
    try {
      const existingMeta = parseBankDeskripsiMeta(activeBank.deskripsi);
      const updatedDeskripsi = serializeBankDeskripsiMeta({
        catatan: existingMeta.catatan,
        kisiKisi: existingMeta.kisiKisi,
        keyboardAman: Boolean(pengaturanSoal.keyboard_aman),
        soalDifficulty: existingMeta.soalDifficulty,
      });

      const { error } = await supabase
        .from('cbt_bank_soal')
        .update({
          acak_soal: pengaturanSoal.acak_soal,
          acak_opsi: pengaturanSoal.acak_opsi,
          wajib_dijawab: pengaturanSoal.wajib_dijawab,
          mode_berkelanjutan: pengaturanSoal.mode_berkelanjutan,
          skema_konversi: pengaturanSoal.skema_konversi,
          deskripsi: updatedDeskripsi,
          updated_at: new Date().toISOString(),
        })
        .eq('id', activeBank.id);

      if (error) throw error;

      try {
        await supabase
          .from('cbt_jadwal_ujian')
          .update({
            acak_soal: pengaturanSoal.acak_soal,
            acak_opsi: pengaturanSoal.acak_opsi,
            wajib_dijawab: pengaturanSoal.wajib_dijawab,
            mode_berkelanjutan: pengaturanSoal.mode_berkelanjutan,
            skema_konversi: pengaturanSoal.skema_konversi,
          })
          .eq('bank_soal_id', activeBank.id);
      } catch (_syncErr) {}

      Alert.alert('Sukses', 'Pengaturan pengacakan, skema nilai, & keamanan keyboard berhasil disimpan.');
      setIsModalPengaturanOpen(false);
      await fetchBankSoal();
    } catch (err: any) {
      Alert.alert('Gagal', err.message || 'Gagal menyimpan pengaturan soal.');
    } finally {
      setSavingPengaturan(false);
    }
  };

  // Export Format Excel Templat
  const handleExportTemplate = async () => {
    const templateData = [
      {
        nomor_urut: 1,
        jenis_soal: 'pg',
        pertanyaan: 'Ibu kota negara Indonesia saat ini adalah...',
        opsi_a: 'Jakarta',
        opsi_b: 'Bandung',
        opsi_c: 'Surabaya',
        opsi_d: 'Nusantara',
        kunci_jawaban: 'A',
        rubrik_esai: '',
        bobot_nilai: 1.0,
      },
      {
        nomor_urut: 1,
        jenis_soal: 'isian',
        pertanyaan: 'Proses tumbuhan membuat makanan dengan bantuan cahaya matahari disebut...',
        opsi_a: '',
        opsi_b: '',
        opsi_c: '',
        opsi_d: '',
        kunci_jawaban: 'Fotosintesis',
        rubrik_esai: '',
        bobot_nilai: 2.0,
      },
      {
        nomor_urut: 1,
        jenis_soal: 'esai',
        pertanyaan: 'Jelaskan bagaimana pengaruh letak geografis Indonesia terhadap iklim tropis!',
        opsi_a: '',
        opsi_b: '',
        opsi_c: '',
        opsi_d: '',
        kunci_jawaban: '',
        rubrik_esai: 'Siswa menjelaskan posisi di antara dua benua dan dua samudera, dilewati khatulistiwa, dan mendapat sinar matahari sepanjang tahun.',
        bobot_nilai: 5.0,
      },
    ];

    try {
      const ws = XLSX.utils.json_to_sheet(templateData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Format Soal CBT');
      const fileName = `Template_Soal_CBT_${activeBank?.kode_bank || 'Paket'}.xlsx`;

      if (Platform.OS === 'web') {
        XLSX.writeFile(wb, fileName);
      } else {
        const wbout = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
        const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
        await FileSystem.writeAsStringAsync(fileUri, wbout, { encoding: FileSystem.EncodingType.Base64 });

        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(fileUri, {
            dialogTitle: 'Unduh Templat Format Soal CBT',
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            UTI: 'com.microsoft.excel.xlsx',
          });
        } else {
          Alert.alert('Sukses', `File templat berhasil disimpan di: ${fileUri}`);
        }
      }
    } catch (err: any) {
      Alert.alert('Gagal Ekspor Templat', err.message || 'Terjadi kesalahan saat mengekspor templat.');
    }
  };

  // Proses Data Impor Excel ke Database
  const processExcelData = async (data: any[]) => {
    if (!activeBank) {
      Alert.alert('Peringatan', 'Silakan pilih paket soal terlebih dahulu.');
      return;
    }
    if (data.length === 0) {
      Alert.alert('File Kosong', 'Tidak ada data butir soal yang dapat diimpor.');
      return;
    }

    try {
      const nextNoByType: Record<'pg' | 'isian' | 'esai', number> = {
        pg: getNextNomorUrutForJenis(soalList, 'pg'),
        isian: getNextNomorUrutForJenis(soalList, 'isian'),
        esai: getNextNomorUrutForJenis(soalList, 'esai'),
      };

      const formattedSoal: any[] = [];
      const rejectedNotes: string[] = [];

      data.forEach((row: any, rowIdx: number) => {
        const jenis = normalizeJenisSoal(row.jenis_soal);
        const kunciStr = String(row.kunci_jawaban || '').trim();
        const rubrikStr = String(row.rubrik_esai || '').trim();

        if (!isJenisSoalAllowed(jenis, soalPolicy)) {
          rejectedNotes.push(`Baris ${rowIdx + 2}: jenis "${jenis.toUpperCase()}" dinonaktifkan.`);
          return;
        }
        const wordCheck = validateGuruSoalByWordPolicy(jenis, kunciStr, rubrikStr, soalPolicy);
        if (!wordCheck.valid) {
          rejectedNotes.push(`Baris ${rowIdx + 2}: ${wordCheck.message}`);
          return;
        }

        const opsi =
          jenis === 'pg'
            ? [
                { id: 'A', text: String(row.opsi_a || '') },
                { id: 'B', text: String(row.opsi_b || '') },
                { id: 'C', text: String(row.opsi_c || '') },
                { id: 'D', text: String(row.opsi_d || '') },
              ]
            : [];

        const assignedNo = nextNoByType[jenis];
        nextNoByType[jenis] += 1;

        formattedSoal.push({
          bank_soal_id: activeBank.id,
          nomor_urut: assignedNo,
          jenis_soal: jenis,
          pertanyaan: String(row.pertanyaan || '').trim(),
          opsi_jawaban: opsi,
          kunci_jawaban: jenis === 'esai' ? '' : kunciStr,
          rubrik_esai: jenis === 'esai' ? rubrikStr : '',
          bobot_nilai: (() => {
            const parsed = parseFloat(String(row.bobot_nilai ?? '').trim().replace(',', '.'));
            return Number.isFinite(parsed) && parsed > 0 ? parsed : 1.0;
          })(),
        });
      });

      if (formattedSoal.length === 0) {
        Alert.alert('Impor Ditolak Pengaturan Ujian', rejectedNotes.slice(0, 3).join('\n'));
        return;
      }

      const { error } = await supabase.from('cbt_soal').insert(formattedSoal);
      if (error) throw error;

      // Pastikan penomoran per jenis soal selalu rapat mulai dari 1
      await renumberBankSoalByType(supabase, activeBank.id);

      // Update total soal count
      const { count } = await supabase
        .from('cbt_soal')
        .select('*', { count: 'exact', head: true })
        .eq('bank_soal_id', activeBank.id);

      await supabase
        .from('cbt_bank_soal')
        .update({ total_soal: count || 0, updated_at: new Date().toISOString() })
        .eq('id', activeBank.id);

      // Hitung ulang bobot nilai secara otomatis agar total bobot pas dan merata (100 / N)
      await recalculateAutoBobot(activeBank.id);

      await fetchSoal(String(activeBank.id));
      await fetchBankSoal();
      const skippedInfo =
        rejectedNotes.length > 0
          ? `\n\n(${rejectedNotes.length} baris dilewati karena tidak sesuai aturan jenis soal/batas kata)`
          : '';
      Alert.alert(
        'Impor Berhasil!',
        `Berhasil mengimpor ${formattedSoal.length} butir soal.${skippedInfo}\n\nIngin langsung menyusun Kisi-Kisi Ujian untuk siswa sekarang?`,
        [
          { text: 'Nanti', style: 'cancel' },
          { text: 'Susun Kisi-Kisi', onPress: () => setIsKisiKisiModalOpen(true) },
        ]
      );
    } catch (err: any) {
      console.error('Import error:', err);
      Alert.alert('Gagal Impor', err.message || 'Format file Excel tidak sesuai templat.');
    }
  };

  const handleWebFileChange = (e: any) => {
    const file = e.target?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt: any) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json(ws);
        await processExcelData(data);
      } catch (err: any) {
        Alert.alert('Gagal Membaca File', err.message || 'File Excel tidak dapat diproses.');
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  const triggerImportExcel = async () => {
    if (Platform.OS === 'web') {
      if (fileInputRef.current) {
        fileInputRef.current.click();
      }
      return;
    }

    try {
      if (!activeBank) {
        Alert.alert('Peringatan', 'Silakan pilih paket soal terlebih dahulu sebelum mengimpor.');
        return;
      }

      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'application/*',
          '*/*'
        ],
        copyToCacheDirectory: true,
      });

      if (res.canceled || !res.assets || res.assets.length === 0) {
        return;
      }

      const picked = res.assets[0];
      const b64 = await FileSystem.readAsStringAsync(picked.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const wb = XLSX.read(b64, { type: 'base64' });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json(ws);
      await processExcelData(data);
    } catch (err: any) {
      console.error('Import excel native error:', err);
      Alert.alert('Gagal Membaca File', err.message || 'File Excel tidak dapat diproses.');
    }
  };

  // =========================================================================
  // FITUR GENERATE SOAL MASSAL DENGAN AI (DARI TUJUAN PEMBELAJARAN)
  // =========================================================================
  const normalizeTingkatValue = (rawVal: any): string => {
    const raw = String(rawVal ?? '').trim().toUpperCase();
    if (!raw || raw === 'SEMUA') return '';
    if (raw === '7' || raw === 'VII' || /\b7\b/.test(raw) || /\bVII\b/.test(raw)) return '7';
    if (raw === '8' || raw === 'VIII' || /\b8\b/.test(raw) || /\bVIII\b/.test(raw)) return '8';
    if (raw === '9' || raw === 'IX' || /\b9\b/.test(raw) || /\bIX\b/.test(raw)) return '9';
    return raw;
  };

  const fetchTpForActiveBank = async (bank = activeBank) => {
    if (!bank?.mapel_id) {
      setTpList([]);
      setSelectedTpIds([]);
      return;
    }
    setLoadingTp(true);
    try {
      const { data, error } = await supabase
        .from('tujuan_pembelajaran')
        .select('*')
        .eq('id_mapel', bank.mapel_id)
        .order('created_at', { ascending: true });

      if (error) throw error;

      const allActive = (data || []).filter((item: any) => item.status !== false);
      const targetTingkat = normalizeTingkatValue(bank.tingkat_kelas);
      // Filter ketat: tampilkan HANYA TP dengan tingkat kelas yang sesuai paket soal terbuka
      // (tidak lagi menampilkan TP kelas lain jika TP kelas ini belum tersedia)
      const finalTpList = targetTingkat
        ? allActive.filter((item: any) => normalizeTingkatValue(item.id_kelas) === targetTingkat)
        : allActive;

      setTpList(finalTpList);
      setSelectedTpIds(finalTpList.map((item: any) => Number(item.id)));
    } catch (err: any) {
      console.error('Error fetching TP for AI generator:', err);
      Alert.alert('Gagal Memuat TP', err.message || 'Gagal memuat daftar Tujuan Pembelajaran.');
    } finally {
      setLoadingTp(false);
    }
  };

  const handleOpenAiGenerator = async () => {
    if (!activeBank) {
      Alert.alert('Pilih Paket Soal', 'Silakan pilih atau buat paket soal terlebih dahulu.');
      return;
    }
    const savedKey = (await fetchSchoolGeminiApiKey()) || (await getSavedGeminiApiKey());
    setGeminiApiKeyInput(savedKey);
    setShowApiKeyConfig(!savedKey);
    setAiProgress({ completed: 0, total: 0, batchIndex: 0, totalBatches: 0, stageText: '' });
    setTpFilterSemester('Semua');
    setIsModalAiOpen(true);
    fetchTpForActiveBank(activeBank);
  };

  const handleAddQuickTp = async () => {
    if (!quickTpText.trim() || !activeBank?.mapel_id) return;
    setSavingQuickTp(true);
    try {
      const curYear = new Date().getFullYear();
      const defaultTahun =
        new Date().getMonth() >= 6 ? `${curYear}/${curYear + 1}` : `${curYear - 1}/${curYear}`;
      const jenisUpper = String(activeBank.jenis_ujian || '').toUpperCase();
      const defaultSemester =
        jenisUpper.includes('GENAP') || jenisUpper === 'PAT' || jenisUpper === 'PSAT'
          ? 'Genap'
          : 'Ganjil';

      const payload = {
        id_mapel: activeBank.mapel_id,
        id_kelas:
          activeBank.tingkat_kelas && String(activeBank.tingkat_kelas) !== 'Semua'
            ? String(activeBank.tingkat_kelas)
            : '7',
        semester: tpFilterSemester !== 'Semua' ? tpFilterSemester : defaultSemester,
        tahun_pelajaran: defaultTahun,
        tujuan_pembelajaran: quickTpText.trim(),
        status: true,
      };

      const { data, error } = await supabase
        .from('tujuan_pembelajaran')
        .insert([payload])
        .select()
        .single();

      if (error) throw error;

      setQuickTpText('');
      if (data) {
        setTpList((prev) => [...prev, data]);
        setSelectedTpIds((prev) => [...prev, Number(data.id)]);
      }
    } catch (err: any) {
      console.error('Error adding quick TP:', err);
      Alert.alert('Gagal Menyimpan TP', err.message || 'Gagal menyimpan Tujuan Pembelajaran baru.');
    } finally {
      setSavingQuickTp(false);
    }
  };

  const filteredTpForModal = useMemo(() => {
    const targetTingkat = normalizeTingkatValue(activeBank?.tingkat_kelas);
    return tpList.filter((item) => {
      if (targetTingkat && normalizeTingkatValue(item.id_kelas) !== targetTingkat) return false;
      if (tpFilterSemester !== 'Semua' && item.semester !== tpFilterSemester) return false;
      return true;
    });
  }, [tpList, tpFilterSemester, activeBank?.tingkat_kelas]);

  const handleGenerateAndSaveAiSoal = async () => {
    if (!activeBank) return;

    const chosenTps = filteredTpForModal.filter((item) => selectedTpIds.includes(Number(item.id)));
    if (chosenTps.length === 0) {
      Alert.alert(
        'Pilih Tujuan Pembelajaran',
        'Centang minimal 1 Tujuan Pembelajaran (TP) sebagai dasar pembuatan soal.'
      );
      return;
    }

    const pgCount = soalPolicy.allowPg ? Math.max(0, parseInt(aiGenConfig.jumlah_pg, 10) || 0) : 0;
    const isianCount = soalPolicy.allowIsian ? Math.max(0, parseInt(aiGenConfig.jumlah_isian, 10) || 0) : 0;
    const esaiCount = soalPolicy.allowEsai ? Math.max(0, parseInt(aiGenConfig.jumlah_esai, 10) || 0) : 0;
    const totalReq = pgCount + isianCount + esaiCount;

    if (totalReq <= 0) {
      Alert.alert(
        'Jumlah Soal Kosong',
        'Tentukan jumlah soal (PG, Isian Singkat, atau Esai) minimal 1 butir soal.'
      );
      return;
    }

    if (totalReq > MAX_BULK_QUESTIONS) {
      Alert.alert(
        'Melebihi Batas Sekali Generate',
        `Maksimal pembuatan soal sekaligus adalah ${MAX_BULK_QUESTIONS} butir soal (${getSapaanPegawai()} meminta ${totalReq} soal). Silakan kurangi jumlahnya terlebih dahulu.`
      );
      return;
    }

    if (geminiApiKeyInput && geminiApiKeyInput.trim()) {
      await saveSchoolGeminiApiKey(geminiApiKeyInput);
    }

    setGeneratingAi(true);
    try {
      const mObj =
        activeBank?.data_mapel ||
        mapelList.find((m) => String(m.id) === String(activeBank?.mapel_id || mapelId));

      const generatedItems = await generateQuestionsFromTP({
        tpList: chosenTps,
        jumlahPg: pgCount,
        jumlahIsian: isianCount,
        jumlahEsai: esaiCount,
        namaMapel: mObj?.nama_mapel || activeBank.judul || 'Mata Pelajaran',
        tingkatKelas: String(activeBank.tingkat_kelas || '7'),
        jenisUjian: String(activeBank.jenis_ujian || 'PSTS'),
        cognitiveLevel: aiGenConfig.cognitive_level,
        isMatematika: isMatematikaMapel,
        customInstruction: aiGenConfig.custom_instruction,
        imageMode: aiGenConfig.image_mode || 'auto',
        minEsaiWords: soalPolicy.effectiveMinEsaiWords,
        onProgress: (prog) => setAiProgress(prog),
      });

      const nextNoByType: Record<'pg' | 'isian' | 'esai', number> = {
        pg: getNextNomorUrutForJenis(soalList, 'pg'),
        isian: getNextNomorUrutForJenis(soalList, 'isian'),
        esai: getNextNomorUrutForJenis(soalList, 'esai'),
      };
      let totalWithImages = 0;
      const formattedSoal = generatedItems.map((item) => {
        const jenis = normalizeJenisSoal(item.jenis_soal);
        const opsi =
          jenis === 'pg'
            ? [
                { id: 'A', text: String(item.opsi_a || ''), gambar_url: '' },
                { id: 'B', text: String(item.opsi_b || ''), gambar_url: '' },
                { id: 'C', text: String(item.opsi_c || ''), gambar_url: '' },
                { id: 'D', text: String(item.opsi_d || ''), gambar_url: '' },
              ]
            : [];

        if (item.gambar_url) totalWithImages++;
        const assignedNo = nextNoByType[jenis];
        nextNoByType[jenis] += 1;

        return {
          bank_soal_id: activeBank.id,
          nomor_urut: assignedNo,
          jenis_soal: jenis,
          pertanyaan: String(item.pertanyaan || '').trim(),
          gambar_url: item.gambar_url || null,
          opsi_jawaban: opsi,
          kunci_jawaban: jenis === 'esai' ? '' : String(item.kunci_jawaban || 'A').trim(),
          rubrik_esai: jenis === 'esai' ? String(item.rubrik_esai || '').trim() : '',
          bobot_nilai: 1.0,
        };
      });

      const { error } = await supabase.from('cbt_soal').insert(formattedSoal);
      if (error) throw error;

      // Rapikan nomor urut mandiri mulai dari 1 untuk setiap jenis soal
      await renumberBankSoalByType(supabase, activeBank.id);

      const { count } = await supabase
        .from('cbt_soal')
        .select('*', { count: 'exact', head: true })
        .eq('bank_soal_id', activeBank.id);

      const existingAiMeta = parseBankDeskripsiMeta(activeBank.deskripsi);
      const nextSoalDifficulty = mergeBankSoalDifficultyMeta(existingAiMeta.soalDifficulty, {
        cognitiveLevel: aiGenConfig.cognitive_level,
        addedCount: formattedSoal.length,
        existingTotalBeforeAdd: soalList.length,
      });
      const updatedAiDeskripsi = serializeBankDeskripsiMeta({
        catatan: existingAiMeta.catatan,
        kisiKisi: existingAiMeta.kisiKisi,
        keyboardAman: existingAiMeta.keyboardAman,
        soalDifficulty: nextSoalDifficulty,
      });

      await supabase
        .from('cbt_bank_soal')
        .update({
          total_soal: count || 0,
          deskripsi: updatedAiDeskripsi,
          updated_at: new Date().toISOString(),
        })
        .eq('id', activeBank.id);

      await recalculateAutoBobot(activeBank.id);

      setIsModalAiOpen(false);
      await fetchSoal(String(activeBank.id));
      await fetchBankSoal();

      Alert.alert(
        'Generate Soal AI Berhasil!',
        `Berhasil membuat dan menyimpan ${formattedSoal.length} butir soal (${pgCount} PG, ${isianCount} Isian, ${esaiCount} Esai) dari ${chosenTps.length} Tujuan Pembelajaran.\n\n🖼️ ${totalWithImages} butir soal dilengkapi gambar ilustrasi AI otomatis sesuai kebutuhan materi.\n\nBobot nilai per kategori telah diseimbangkan otomatis ke skala 100 poin.`,
        [
          { text: 'Tutup', style: 'cancel' },
          { text: 'Susun Kisi-Kisi Siswa', onPress: () => setIsKisiKisiModalOpen(true) },
        ]
      );
    } catch (err: any) {
      console.error('Error generating AI questions:', err);
      Alert.alert('Gagal Generate Soal', err.message || 'Terjadi kesalahan saat menyusun soal dengan AI.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const searchableBanksMobile = useMemo(() => {
    const q = bankPickerQuery.trim().toLowerCase();
    const list = bankList || [];
    if (!q) return list;
    return list.filter((b: any) => {
      const hay = `${b.kode_bank || ''} ${b.judul || ''} ${b.data_mapel?.nama_mapel || ''} kelas ${b.tingkat_kelas || ''} ${b.jenis_ujian || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [bankList, bankPickerQuery]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
      {/* Header Solid #1E257F (Standar SMP IT HM 4B) */}
      <View style={[styles.header, { backgroundColor: '#1E257F', paddingTop: Math.max(insets.top + 10, 44), paddingBottom: 15 }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backBtn}
            hitSlop={8}
            accessibilityLabel="Kembali"
          >
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {activeBank?.data_mapel?.nama_mapel
                ? `Butir Soal: ${activeBank.data_mapel.nama_mapel}`
                : 'Butir Soal Ujian'}
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {canCrud ? 'Kelola butir pertanyaan, kunci, & rubrik' : 'Tinjau butir soal & kunci jawaban (Read-only)'}
            </Text>
          </View>

          {canCrud && !activeBank && (
            <TouchableOpacity
              style={styles.headerAddBankBtn}
              onPress={handleOpenTambahBankPrefilled}
            >
              <Plus size={14} color="#fff" />
              <Text style={styles.headerAddBankBtnText}>Paket</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Searchable Pilihan Paket Soal (Mobile) */}
      {bankList.length > 0 && (
        <View style={{ backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#E2E8F0' }}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setIsBankPickerOpen(true)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: '#F8F9FA',
              borderWidth: 1,
              borderColor: '#E2E8F0',
              borderRadius: 12,
              paddingHorizontal: 12,
              minHeight: 42,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Search size={15} color="#1E257F" />
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#1A1818', flex: 1 }} numberOfLines={1}>
                {activeBank
                  ? `${activeBank.kode_bank} — ${activeBank.judul}`
                  : 'Cari & pilih paket soal...'}
              </Text>
            </View>
            <ChevronDown size={16} color="#64748B" />
          </TouchableOpacity>
        </View>
      )}

      {/* Bottom Sheet Pencarian Paket Soal */}
      <Modal
        visible={isBankPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsBankPickerOpen(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              paddingHorizontal: 16,
              paddingTop: 16,
              paddingBottom: Math.max(insets.bottom, 16),
              maxHeight: '85%',
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#1E257F' }}>
                Pilih Paket Soal ({searchableBanksMobile.length})
              </Text>
              <TouchableOpacity onPress={() => setIsBankPickerOpen(false)} hitSlop={8}>
                <X size={20} color="#334155" />
              </TouchableOpacity>
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: '#F8F9FA',
                borderWidth: 1,
                borderColor: '#E2E8F0',
                borderRadius: 12,
                paddingHorizontal: 12,
                minHeight: 42,
                marginBottom: 10,
              }}
            >
              <Search size={15} color="#64748B" />
              <TextInput
                style={{ flex: 1, fontSize: 13, color: '#1A1818', padding: 0 }}
                value={bankPickerQuery}
                onChangeText={setBankPickerQuery}
                placeholder="Cari kode paket, mapel, kelas..."
                placeholderTextColor="#94A3B8"
              />
              {bankPickerQuery ? (
                <TouchableOpacity onPress={() => setBankPickerQuery('')} hitSlop={8}>
                  <X size={15} color="#94A3B8" />
                </TouchableOpacity>
              ) : null}
            </View>
            <FlatList
              data={searchableBanksMobile}
              keyExtractor={(b) => String(b.id)}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <Text style={{ textAlign: 'center', color: '#64748B', fontSize: 12, paddingVertical: 24 }}>
                  Paket soal tidak ditemukan.
                </Text>
              }
              renderItem={({ item: b }) => {
                const isSelected = String(b.id) === String(selectedBankId);
                return (
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedBankId(String(b.id));
                      setIsBankPickerOpen(false);
                      setBankPickerQuery('');
                    }}
                    style={{
                      paddingVertical: 11,
                      paddingHorizontal: 10,
                      borderBottomWidth: 1,
                      borderBottomColor: '#F1F5F9',
                      backgroundColor: isSelected ? '#ECEEFF' : '#FFFFFF',
                      borderRadius: 10,
                      marginBottom: 4,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#1E257F' }}>
                        {b.kode_bank} • Kls {b.tingkat_kelas || '-'} • {b.data_mapel?.nama_mapel || '-'}
                      </Text>
                      <Text style={{ fontSize: 10, fontWeight: '700', color: '#047857' }}>
                        {b.total_soal || 0} Soal
                      </Text>
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#1A1818' }} numberOfLines={2}>
                      {b.judul}
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Hidden file input untuk Web */}
      {Platform.OS === 'web' && (
        <input
          type="file"
          ref={fileInputRef}
          accept=".xlsx, .xls"
          style={{ display: 'none' }}
          onChange={handleWebFileChange}
        />
      )}

      {/* Konten Utama (Zona 1 Paket Soal, Zona 2 Aksi/Filter/Bobot, Zona 3 Daftar Butir Soal) */}
      {loading || loadingSoal ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#1E257F" />
          <Text style={styles.loadingText}>Memuat butir pertanyaan...</Text>
        </View>
      ) : (
        <ScrollView refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} colors={['#1E257F']} tintColor="#1E257F" />}
          style={styles.content}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 100 + Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 12) },
          ]}
        >
          {/* ========================================================
              ZONA 1: CARD PAKET SOAL (Tergabung di Atas — Khusus Info & Aksi Paket Soal)
          ======================================================== */}
          {activeBank ? (
            <View style={styles.bankCardContainer}>
              {/* Baris 1: Badges Meta Info */}
              <View style={styles.bankBadgesRow}>
                <View style={[styles.badgeKode, { backgroundColor: '#7c3aed' }]}>
                  <Text style={styles.badgeKodeText}>{activeBank.jenis_ujian || 'PSTS'}</Text>
                </View>
                <View style={styles.badgeKode}>
                  <Text style={styles.badgeKodeText}>{activeBank.kode_bank}</Text>
                </View>
                <View style={styles.badgeKelas}>
                  <Text style={styles.badgeKelasText}>Tingkat Kelas {activeBank.tingkat_kelas || '-'}</Text>
                </View>
                <View style={styles.badgeMapel}>
                  <Text style={styles.badgeMapelText}>{activeBank.data_mapel?.nama_mapel || 'Mata Pelajaran'}</Text>
                </View>
                <View style={styles.badgePeriode}>
                  <Text style={styles.badgePeriodeText}>
                    Semester {activeBank.semester || runningPeriod.semester} • TP {activeBank.tahun_pelajaran || runningPeriod.tahunPelajaran}
                  </Text>
                </View>
                <View style={styles.badgeSoalCount}>
                  <Text style={styles.badgeSoalCountText}>{soalList.length} Butir Soal Terisi</Text>
                </View>
              </View>

              {/* Baris 2: Judul & Deskripsi */}
              <Text style={styles.bankCardTitle}>{activeBank.judul}</Text>
              {getBankPlainDeskripsi(activeBank.deskripsi) ? (
                <Text style={styles.bankCardDesc}>"{getBankPlainDeskripsi(activeBank.deskripsi)}"</Text>
              ) : null}

              {/* Baris 3: Status Pengacakan, Konversi & Kisi-Kisi */}
              <View style={styles.bankConfigBadgesRow}>
                <View style={[styles.configBadge, activeBank.acak_soal !== false ? styles.configBadgeGreen : styles.configBadgeGray]}>
                  <Text style={[styles.configBadgeText, activeBank.acak_soal !== false ? styles.configBadgeTextGreen : styles.configBadgeTextGray]}>
                    {activeBank.acak_soal !== false ? '✓ Acak Soal Aktif' : '✗ Soal Urut'}
                  </Text>
                </View>
                <View style={[styles.configBadge, activeBank.acak_opsi !== false ? styles.configBadgeGreen : styles.configBadgeGray]}>
                  <Text style={[styles.configBadgeText, activeBank.acak_opsi !== false ? styles.configBadgeTextGreen : styles.configBadgeTextGray]}>
                    {activeBank.acak_opsi !== false ? '✓ Acak Opsi Aktif' : '✗ Opsi Urut'}
                  </Text>
                </View>
                {(() => {
                  const matchedMapel = mapelList.find((m: any) => String(m.id) === String(activeBank.mapel_id));
                  const bankKkm = extractKkmAkademik(matchedMapel?.kkm_mapel, DEFAULT_CBT_KKM);
                  return (
                    <View style={[styles.configBadge, styles.configBadgeBlue]}>
                      <Text style={[styles.configBadgeText, styles.configBadgeTextBlue]}>
                        Konversi: {getSkemaKonversiLabel(activeBank.skema_konversi, bankKkm)}
                      </Text>
                    </View>
                  );
                })()}
                {parseBankDeskripsiMeta(activeBank.deskripsi).keyboardAman && (
                  <View style={[styles.configBadge, { backgroundColor: '#e0e7ff' }]}>
                    <Text style={[styles.configBadgeText, { color: '#1E257F' }]}>
                      ✓ Keyboard Aman (Anti-Terjemahan)
                    </Text>
                  </View>
                )}
                {(() => {
                  const kisiMeta = parseBankDeskripsiMeta(activeBank.deskripsi).kisiKisi;
                  const outdated = isKisiKisiOutdated(kisiMeta, soalList.length);
                  return (
                    <View
                      style={[
                        styles.configBadge,
                        kisiMeta?.status === 'published'
                          ? styles.configBadgeGreen
                          : kisiMeta
                          ? { backgroundColor: '#fef3c7' }
                          : styles.configBadgeGray,
                      ]}
                    >
                      <Text
                        style={[
                          styles.configBadgeText,
                          kisiMeta?.status === 'published'
                            ? styles.configBadgeTextGreen
                            : kisiMeta
                            ? { color: '#92400e' }
                            : styles.configBadgeTextGray,
                        ]}
                      >
                        {kisiMeta?.status === 'published'
                          ? outdated
                            ? '✓ Kisi-Kisi Terbit (Perlu Update)'
                            : '✓ Kisi-Kisi Terbit'
                          : kisiMeta
                          ? 'Kisi-Kisi Draf'
                          : 'Kisi-Kisi Belum Ada'}
                      </Text>
                    </View>
                  );
                })()}
              </View>

              {/* Baris 4: Aksi KHUSUS Level Paket Soal */}
              {canCrud && (
                <>
                  <View style={styles.bankCardDivider} />
                  <View style={styles.paketActionsRow}>
                    <TouchableOpacity
                      style={styles.paketActionBtnBlue}
                      onPress={handleOpenEditBank}
                      accessibilityLabel="Edit Paket Soal"
                    >
                      <Edit3 size={13} color="#1E257F" />
                      <Text style={styles.paketActionBtnBlueText}>Edit Paket</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.paketActionBtnNeutral}
                      onPress={() => setIsModalPengaturanOpen(true)}
                      accessibilityLabel="Pengaturan Paket Soal"
                    >
                      <Settings size={13} color="#475569" />
                      <Text style={styles.paketActionBtnNeutralText}>Atur</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.paketActionBtnDanger}
                      onPress={() => handleDeleteBank(activeBank.id)}
                      accessibilityLabel="Hapus Paket Soal"
                    >
                      <Trash2 size={13} color="#dc2626" />
                      <Text style={styles.paketActionBtnDangerText}>Hapus Paket</Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => {
                      if (soalList.length === 0) {
                        Alert.alert('Belum Ada Soal', 'Tambahkan minimal 1 butir soal terlebih dahulu sebelum menyusun kisi-kisi siswa.');
                        return;
                      }
                      setIsKisiKisiModalOpen(true);
                    }}
                    style={{
                      marginTop: 8,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      paddingVertical: 10,
                      borderRadius: 11,
                      backgroundColor: '#6d28d9',
                    }}
                  >
                    <ClipboardList size={15} color="#ffffff" />
                    <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '800' }}>
                      Susun / Kelola Kisi-Kisi Siswa
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          ) : null}

          {/* ========================================================
              ZONA 2: BAR AKSI BUTIR SOAL + FILTER TABS + SKEMA BOBOT
          ======================================================== */}
          {activeBank && (
            <>
              {/* Bar Aksi Massal Butir Soal (Templat, Impor, Generate AI — Berlabel Jelas) */}
              <View style={styles.butirActionsBar}>
                <TouchableOpacity
                  style={styles.butirActionBtnNeutral}
                  onPress={handleExportTemplate}
                  accessibilityLabel="Unduh Templat Format Excel"
                >
                  <Download size={14} color="#475569" />
                  <Text style={styles.butirActionBtnNeutralText}>Templat</Text>
                </TouchableOpacity>

                {canCrud && (
                  <>
                    <TouchableOpacity
                      style={styles.butirActionBtnEmerald}
                      onPress={triggerImportExcel}
                      accessibilityLabel="Impor Butir Soal Excel"
                    >
                      <Upload size={14} color="#059669" />
                      <Text style={styles.butirActionBtnEmeraldText}>Impor</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.butirActionBtnAi}
                      onPress={handleOpenAiGenerator}
                      accessibilityLabel="Generate Soal AI dari Tujuan Pembelajaran"
                    >
                      <Sparkles size={14} color="#fde047" />
                      <Text style={styles.butirActionBtnAiText}>Generate AI</Text>
                    </TouchableOpacity>
                  </>
                )}

                <TouchableOpacity
                  style={styles.butirActionBtnNeutral}
                  onPress={() => setIsPrintSheetOpen(true)}
                  accessibilityLabel="Cetak Butir Soal & Kunci Jawaban Terpisah"
                >
                  <Printer size={14} color="#1E257F" />
                  <Text style={[styles.butirActionBtnNeutralText, { color: '#1E257F' }]}>Cetak</Text>
                </TouchableOpacity>
              </View>

              {/* Filter Tabs Jenis Soal (Semua, PG, Isian, Esai) */}
              <View style={styles.filterTabsContainer}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterTabsScroll}>
                  <TouchableOpacity
                    style={[styles.filterTab, activeTabFilter === 'all' && styles.filterTabActiveAll]}
                    onPress={() => setActiveTabFilter('all')}
                  >
                    <Text style={[styles.filterTabText, activeTabFilter === 'all' && styles.filterTabTextActive]}>
                      Semua Butir Soal
                    </Text>
                    <View style={[styles.filterTabCountBadge, activeTabFilter === 'all' && styles.filterTabCountBadgeActive]}>
                      <Text style={[styles.filterTabCountText, activeTabFilter === 'all' && styles.filterTabCountTextActive]}>
                        {soalList.length}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  {(soalPolicy.allowPg || pgCount > 0) && (
                    <TouchableOpacity
                      style={[styles.filterTab, activeTabFilter === 'pg' && styles.filterTabActivePg]}
                      onPress={() => setActiveTabFilter('pg')}
                    >
                      <Text style={[styles.filterTabText, activeTabFilter === 'pg' && styles.filterTabTextActive]}>
                        Pilihan Ganda{!soalPolicy.allowPg ? ' (Nonaktif)' : ''}
                      </Text>
                      <View style={[styles.filterTabCountBadge, activeTabFilter === 'pg' && styles.filterTabCountBadgeActive]}>
                        <Text style={[styles.filterTabCountText, activeTabFilter === 'pg' && styles.filterTabCountTextActive]}>
                          {pgCount}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  )}

                  {(soalPolicy.allowIsian || isianCount > 0) && (
                    <TouchableOpacity
                      style={[styles.filterTab, activeTabFilter === 'isian' && styles.filterTabActiveIsian]}
                      onPress={() => setActiveTabFilter('isian')}
                    >
                      <Text style={[styles.filterTabText, activeTabFilter === 'isian' && styles.filterTabTextActive]}>
                        Jawaban Singkat{!soalPolicy.allowIsian ? ' (Nonaktif)' : ''}
                      </Text>
                      <View style={[styles.filterTabCountBadge, activeTabFilter === 'isian' && styles.filterTabCountBadgeActive]}>
                        <Text style={[styles.filterTabCountText, activeTabFilter === 'isian' && styles.filterTabCountTextActive]}>
                          {isianCount}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  )}

                  {(soalPolicy.allowEsai || esaiCount > 0) && (
                    <TouchableOpacity
                      style={[styles.filterTab, activeTabFilter === 'esai' && styles.filterTabActiveEsai]}
                      onPress={() => setActiveTabFilter('esai')}
                    >
                      <Text style={[styles.filterTabText, activeTabFilter === 'esai' && styles.filterTabTextActive]}>
                        Esai{!soalPolicy.allowEsai ? ' (Nonaktif)' : ''}
                      </Text>
                      <View style={[styles.filterTabCountBadge, activeTabFilter === 'esai' && styles.filterTabCountBadgeActive]}>
                        <Text style={[styles.filterTabCountText, activeTabFilter === 'esai' && styles.filterTabCountTextActive]}>
                          {esaiCount}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  )}
                </ScrollView>
              </View>
            </>
          )}

          {!activeBank ? (
            <View style={styles.emptyCard}>
              <FileQuestion size={56} color="#6366f1" />
              <Text style={[styles.emptyTitle, { fontSize: 18, textAlign: 'center' }]}>
                Paket Soal Belum Tersedia
              </Text>
              <Text style={styles.emptySubtitle}>
                {mapelId
                  ? `Belum ada paket soal untuk mata pelajaran ini pada ujian ${jenisUjian || 'PSTS'} (Kelas ${tingkat || '7'}).\nSilakan buat paket soal baru yang sesuai terlebih dahulu.`
                  : 'Belum ada paket soal untuk halaman ini. Silakan buat paket soal baru terlebih dahulu.'}
              </Text>
              {canCrud && (
                <TouchableOpacity
                  style={[styles.emptyAddBtn, { backgroundColor: '#1E257F', paddingVertical: 12, paddingHorizontal: 20 }]}
                  onPress={handleOpenTambahBankPrefilled}
                >
                  <Plus size={18} color="#fff" />
                  <Text style={[styles.emptyAddBtnText, { fontSize: 14 }]}>
                    Buat Paket Soal Baru ({jenisUjian || 'PSTS'})
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <>
              {/* Card Skema Bobot Mandiri + 2 Tombol Sejajar 50%:50% (Hanya muncul bila ada soal) */}
              {soalList.length > 0 && (
                <View style={styles.bobotSummaryCard}>
                  <Text style={[styles.bobotSummaryTitle, { marginBottom: 8 }]}>
                    Skema Bobot Mandiri (100 Poin/Jenis):
                  </Text>
                  <View style={styles.bobotBadgesRow}>
                    {pgCount > 0 && (
                      <View style={[styles.bobotPill, { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }]}>
                        <Text style={[styles.bobotPillText, { color: '#1d4ed8' }]}>
                          PG: {pgCount} Soal ({(100 / pgCount).toFixed(1)} Poin/butir = 100 Poin)
                        </Text>
                      </View>
                    )}
                    {isianCount > 0 && (
                      <View style={[styles.bobotPill, { backgroundColor: '#fffbeb', borderColor: '#fde68a' }]}>
                        <Text style={[styles.bobotPillText, { color: '#b45309' }]}>
                          Isian: {isianCount} Soal ({(100 / isianCount).toFixed(1)} Poin/butir = 100 Poin)
                        </Text>
                      </View>
                    )}
                    {esaiCount > 0 && (
                      <View style={[styles.bobotPill, { backgroundColor: '#faf5ff', borderColor: '#e9d5ff' }]}>
                        <Text style={[styles.bobotPillText, { color: '#7e22ce' }]}>
                          Esai: {esaiCount} Soal ({(100 / esaiCount).toFixed(1)} Poin/butir = 100 Poin)
                        </Text>
                      </View>
                    )}
                  </View>

                  {canCrud && (
                    <View style={styles.bobotActionsRow}>
                      <TouchableOpacity
                        style={[styles.bobotActionBtn, { backgroundColor: '#eef2ff', borderColor: '#c7d2fe' }]}
                        onPress={handleManualSyncBobot}
                      >
                        <RefreshCw size={13} color="#1E257F" />
                        <Text style={[styles.bobotActionBtnText, { color: '#1E257F' }]}>Seimbangkan Bobot</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.bobotActionBtn, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}
                        onPress={handleDeleteAllSoal}
                      >
                        <Trash2 size={13} color="#dc2626" />
                        <Text style={[styles.bobotActionBtnText, { color: '#dc2626' }]}>
                          Hapus Semua ({soalList.length})
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}

              {/* Banner Deteksi Otomatis Soal Esai Singkat (hanya saat Jawaban Singkat aktif & ada Esai < min kata) */}
              {shortEsaiSoalList.length > 0 && (
                <View
                  style={{
                    backgroundColor: '#fffbeb',
                    borderWidth: 1,
                    borderColor: '#fcd34d',
                    borderRadius: 14,
                    padding: 12,
                    marginBottom: 12,
                    gap: 8,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400e' }}>
                    Ditemukan {shortEsaiSoalList.length} soal Esai dengan rubrik di bawah minimal {soalPolicy.effectiveMinEsaiWords} kata
                  </Text>
                  <Text style={{ fontSize: 11, color: '#b45309', lineHeight: 16 }}>
                    {convertibleShortEsaiList.length > 0
                      ? `${convertibleShortEsaiList.length} soal di antaranya berkunci singkat (1–${soalPolicy.maxIsianWords} kata) dan dapat dipindahkan otomatis ke Jawaban Singkat dalam 1 klik.`
                      : `Silakan lengkapi uraian rubrik minimal ${soalPolicy.effectiveMinEsaiWords} kata pada soal Esai tersebut.`}
                  </Text>
                  {canCrud && convertibleShortEsaiList.length > 0 && (
                    <TouchableOpacity
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        backgroundColor: '#d97706',
                        paddingVertical: 8,
                        paddingHorizontal: 12,
                        borderRadius: 10,
                      }}
                      onPress={() => handleConvertShortEsaiToIsian(convertibleShortEsaiList)}
                    >
                      <RefreshCw size={13} color="#fff" />
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#fff' }}>
                        Pindahkan Semua ke Jawaban Singkat ({convertibleShortEsaiList.length})
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
          {(() => {
            if (visibleSoalSections.length === 0) {
              return (
                <View style={styles.emptyCard}>
                  <FileQuestion size={48} color="#9ca3af" />
                  <Text style={styles.emptyTitle}>
                    {soalList.length === 0 ? 'Paket Soal Masih Kosong' : 'Tidak Ada Soal untuk Kategori Ini'}
                  </Text>
                  <Text style={styles.emptySubtitle}>
                    {soalList.length === 0
                      ? canCrud
                        ? 'Belum ada butir pertanyaan. Tambahkan secara manual, generate dengan AI, atau impor dari Excel.'
                        : 'Belum ada butir pertanyaan yang diinputkan pada paket soal ini.'
                      : `Belum ada butir soal dengan jenis ${
                          activeTabFilter === 'pg'
                            ? 'Pilihan Ganda'
                            : activeTabFilter === 'isian'
                            ? 'Jawaban Singkat'
                            : 'Esai / Uraian'
                        }.`}
                  </Text>
                  {canCrud && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 }}>
                      <TouchableOpacity
                        style={[styles.emptyAddBtn, { marginTop: 0 }]}
                        onPress={() => handleOpenTambahSoal()}
                      >
                        <Plus size={15} color="#fff" />
                        <Text style={styles.emptyAddBtnText}>Tambah Manual</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.emptyAddBtn, { marginTop: 0, backgroundColor: '#6d28d9' }]}
                        onPress={handleOpenAiGenerator}
                      >
                        <Sparkles size={15} color="#fde047" />
                        <Text style={styles.emptyAddBtnText}>Generate AI</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.emptyAddBtn, { marginTop: 0, backgroundColor: '#059669' }]}
                        onPress={triggerImportExcel}
                      >
                        <Upload size={15} color="#fff" />
                        <Text style={styles.emptyAddBtnText}>Impor Excel</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            }

            return visibleSoalSections.map((section) => {
              const secTheme =
                section.key === 'pg'
                  ? {
                      bg: '#eff6ff',
                      border: '#bfdbfe',
                      badgeBg: '#2563eb',
                      titleColor: '#1e3a8a',
                      numBg: '#1E257F',
                      typeBg: '#eff6ff',
                      typeText: '#1d4ed8',
                    }
                  : section.key === 'isian'
                  ? {
                      bg: '#fffbeb',
                      border: '#fde68a',
                      badgeBg: '#d97706',
                      titleColor: '#78350f',
                      numBg: '#d97706',
                      typeBg: '#fffbeb',
                      typeText: '#b45309',
                    }
                  : {
                      bg: '#faf5ff',
                      border: '#e9d5ff',
                      badgeBg: '#7c3aed',
                      titleColor: '#581c87',
                      numBg: '#7c3aed',
                      typeBg: '#faf5ff',
                      typeText: '#6d28d9',
                    };

              return (
                <View key={section.key} style={styles.sectionGroupWrap}>
                  {/* Header Kelompok Jenis Soal */}
                  <View
                    style={[
                      styles.sectionGroupHeader,
                      { backgroundColor: secTheme.bg, borderColor: secTheme.border },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <View style={[styles.sectionCodePill, { backgroundColor: secTheme.badgeBg }]}>
                          <Text style={styles.sectionCodePillText}>BAGIAN {section.code}</Text>
                        </View>
                        <Text style={[styles.sectionGroupTitle, { color: secTheme.titleColor }]}>
                          {section.label}
                        </Text>
                        {!section.isAllowed && (
                          <View style={{ backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                            <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#92400e' }}>Dinonaktifkan</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.sectionGroupSubtitle}>
                        {section.count} butir • Nomor urut mandiri mulai No. 1
                        {section.key === 'isian' ? ` • Maks. ${soalPolicy.maxIsianWords} kata` : ''}
                        {section.key === 'esai'
                          ? soalPolicy.isEsaiMinRelaxed
                            ? ' • Min. 1 kata (keringanan)'
                            : ` • Min. ${soalPolicy.effectiveMinEsaiWords} kata`
                          : ''}
                      </Text>
                    </View>

                    {canCrud && section.isAllowed && (
                      <TouchableOpacity
                        style={[styles.sectionQuickAddBtn, { backgroundColor: secTheme.badgeBg }]}
                        onPress={() => handleOpenTambahSoal(section.key)}
                      >
                        <Plus size={12} color="#fff" />
                        <Text style={styles.sectionQuickAddBtnText}>{section.shortLabel}</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Daftar Butir Soal dalam Kelompok */}
                  {section.items.map((soal, idx) => {
                    const nomorTampil = soal.displayNomor || idx + 1;
                    return (
                      <View key={soal.id} style={styles.soalCard}>
                        {/* Header Kartu Soal */}
                        <View style={styles.soalHeader}>
                          <View style={[styles.numBadge, { backgroundColor: secTheme.numBg }]}>
                            <Text style={styles.numBadgeText}>No. {nomorTampil}</Text>
                          </View>
                          <View style={[styles.typeBadge, { backgroundColor: secTheme.typeBg }]}>
                            <Text style={[styles.typeBadgeText, { color: secTheme.typeText }]}>
                              {section.label}
                            </Text>
                          </View>
                          <Text style={styles.bobotText}>Bobot: {soal.bobot_nilai || 1}</Text>

                          {/* Tombol Aksi Edit & Hapus bagi Pengampu Mapel */}
                          {canCrud && (
                            <View style={styles.soalActionsRow}>
                              <TouchableOpacity
                                style={styles.actionIconBtn}
                                onPress={() => handleOpenEditSoal(soal)}
                              >
                                <Edit3 size={15} color="#2563eb" />
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.actionIconBtn}
                                onPress={() => handleDeleteSoal(soal)}
                              >
                                <Trash2 size={15} color="#dc2626" />
                              </TouchableOpacity>
                            </View>
                          )}
                        </View>

                        {/* Pertanyaan */}
                        <CbtMobileMathText text={soal.pertanyaan} style={styles.pertanyaanText} />

                        {/* Gambar Soal Jika Ada (Lebar Penuh 100% sampai border kanan card + Tap Zoom) */}
                        {soal.gambar_url ? (
                          <CbtZoomableImage
                            uri={soal.gambar_url}
                            caption={`Gambar ${section.label} No. ${nomorTampil}`}
                            borderRadius={10}
                            style={{ marginVertical: 8 }}
                          />
                        ) : null}

                        {/* Opsi PG */}
                        {soal.jenis_soal === 'pg' && (
                          <View style={styles.opsiList}>
                            {['A', 'B', 'C', 'D'].map((key) => {
                              let textVal = '';
                              let imgVal = '';
                              if (Array.isArray(soal.opsi_jawaban)) {
                                const found = soal.opsi_jawaban.find((o: any) => o.id === key);
                                textVal = found?.text || '';
                                imgVal = found?.gambar_url || '';
                              } else if (typeof soal.opsi_jawaban === 'object' && soal.opsi_jawaban !== null) {
                                textVal = soal.opsi_jawaban[key] || soal.opsi_jawaban[key.toLowerCase()] || '';
                              }
                              const isCorrect = (soal.kunci_jawaban || '').toUpperCase() === key;

                              return (
                                <View
                                  key={key}
                                  style={[styles.opsiItem, isCorrect && styles.opsiItemCorrect]}
                                >
                                  <View style={[styles.opsiKey, isCorrect && styles.opsiKeyCorrect]}>
                                    <Text style={[styles.opsiKeyText, isCorrect && styles.opsiKeyTextCorrect]}>
                                      {key}
                                    </Text>
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <CbtMobileMathText
                                      text={textVal || `Pilihan ${key}`}
                                      style={[styles.opsiVal, isCorrect && styles.opsiValCorrect]}
                                      inline
                                    />
                                    {imgVal ? (
                                      <CbtZoomableImage
                                        uri={imgVal}
                                        caption={`Gambar Opsi ${key} (${section.label} No. ${nomorTampil})`}
                                        borderRadius={8}
                                        compact
                                        style={{ marginTop: 6 }}
                                      />
                                    ) : null}
                                  </View>
                                  {isCorrect && (
                                    <CheckCircle size={16} color="#16a34a" style={{ marginLeft: 6 }} />
                                  )}
                                </View>
                              );
                            })}
                          </View>
                        )}

                        {/* Kunci Isian */}
                        {soal.jenis_soal === 'isian' && (
                          <View style={styles.kunciBox}>
                            <Text style={styles.kunciLabel}>Kunci Jawaban Singkat:</Text>
                            <CbtMobileMathText
                              text={soal.kunci_jawaban || '-'}
                              style={styles.kunciVal}
                              inline
                            />
                          </View>
                        )}

                        {/* Rubrik Esai */}
                        {soal.jenis_soal === 'esai' && (() => {
                          const rubrikWc = countPlainWords(soal.rubrik_esai);
                          const isShortEsai = !soalPolicy.isEsaiMinRelaxed && rubrikWc < soalPolicy.effectiveMinEsaiWords;
                          const canQuickConvert =
                            isShortEsai &&
                            canCrud &&
                            soalPolicy.allowIsian &&
                            Boolean(String(soal.rubrik_esai || '').trim()) &&
                            validateGuruSoalByWordPolicy('isian', soal.rubrik_esai, '', soalPolicy).valid;
                          return (
                            <View style={[styles.rubrikBox, isShortEsai && { backgroundColor: '#fffbeb', borderColor: '#fcd34d' }]}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                  <Sparkles size={14} color={isShortEsai ? '#d97706' : '#7c3aed'} />
                                  <Text style={[styles.rubrikLabel, isShortEsai && { color: '#92400e' }]}>
                                    Panduan Rubrik Penilaian:
                                  </Text>
                                </View>
                                {isShortEsai && (
                                  <View style={{ backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#92400e' }}>
                                      {rubrikWc} / min. {soalPolicy.effectiveMinEsaiWords} kata
                                    </Text>
                                  </View>
                                )}
                              </View>
                              <CbtMobileMathText
                                text={soal.rubrik_esai || '-'}
                                style={styles.rubrikVal}
                              />
                              {canQuickConvert && (
                                <TouchableOpacity
                                  style={{
                                    marginTop: 8,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: 6,
                                    backgroundColor: '#d97706',
                                    paddingVertical: 6,
                                    paddingHorizontal: 10,
                                    borderRadius: 8,
                                    alignSelf: 'flex-start',
                                  }}
                                  onPress={() => handleConvertShortEsaiToIsian([soal])}
                                >
                                  <RefreshCw size={11} color="#fff" />
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#fff' }}>
                                    Pindahkan ke Jawaban Singkat
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          );
                        })()}
                      </View>
                    );
                  })}
                </View>
              );
            });
          })()}
            </>
          )}
        </ScrollView>
      )}

      {/* Tombol Mengambang (FAB) Tambah Butir Soal — Selalu Terjangkau saat Scroll */}
      {canCrud && activeBank && !loading && !loadingSoal && (
        <TouchableOpacity
          style={[
            styles.fabAddSoal,
            { bottom: Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 16) + 12 },
          ]}
          onPress={handleOpenTambahSoal}
          activeOpacity={0.85}
          accessibilityLabel="Tambah Butir Soal"
        >
          <Plus size={18} color="#fff" />
          <Text style={styles.fabAddSoalText}>Tambah Soal</Text>
        </TouchableOpacity>
      )}

      {/* =========================================================================
          MODAL FORM CRUD BUTIR SOAL (Khusus Guru Pengampu & Panitia)
      ========================================================================= */}
      <Modal
        visible={isModalSoalOpen}
        transparent
        animationType="slide"
        onRequestClose={handleCloseSoalModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {soalForm.id ? `Edit Butir Soal No. ${soalForm.nomor_urut}` : 'Tambah Butir Soal Baru'}
              </Text>
              <TouchableOpacity onPress={handleCloseSoalModal} style={styles.modalCloseBtn}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Pintasan Generate Soal Massal dengan AI (Dari Tujuan Pembelajaran) */}
              {!soalForm.id && (
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    backgroundColor: '#f5f3ff',
                    borderWidth: 1,
                    borderColor: '#c4b5fd',
                    borderRadius: 12,
                    padding: 12,
                    marginBottom: 14,
                  }}
                  onPress={() => {
                    handleCloseSoalModal();
                    setTimeout(() => {
                      handleOpenAiGenerator();
                    }, 150);
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Sparkles size={15} color="#6d28d9" />
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#4c1d95' }}>
                        Ingin Buat Banyak Soal Otomatis dari TP?
                      </Text>
                    </View>
                    <Text style={{ fontSize: 11, color: '#6d28d9', marginTop: 2 }}>
                      Klik di sini untuk Generate Soal Massal dengan AI dari Tujuan Pembelajaran.
                    </Text>
                  </View>
                  <View
                    style={{
                      backgroundColor: '#6d28d9',
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      borderRadius: 8,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>Generate AI</Text>
                  </View>
                </TouchableOpacity>
              )}

              {/* Pilihan Jenis Soal */}
              <Text style={styles.inputLabel}>Jenis Soal:</Text>
              <View style={styles.typeSelectorRow}>
                {[
                  { key: 'pg', label: 'Pilihan Ganda', allowed: soalPolicy.allowPg },
                  { key: 'isian', label: 'Jawaban Singkat', allowed: soalPolicy.allowIsian },
                  { key: 'esai', label: 'Esai / Uraian', allowed: soalPolicy.allowEsai },
                ].map((t) => {
                  const isActive = soalForm.jenis_soal === t.key;
                  return (
                    <TouchableOpacity
                      key={t.key}
                      disabled={!t.allowed}
                      style={[
                        styles.typeSelectBtn,
                        isActive && styles.typeSelectBtnActive,
                        !t.allowed && { opacity: 0.4, backgroundColor: '#f1f5f9' },
                      ]}
                      onPress={() => {
                        if (!t.allowed) return;
                        const nextJenis = t.key as 'pg' | 'isian' | 'esai';
                        const remainingOthers = soalList.filter(
                          (item) => String(item.id) !== String(soalForm.id)
                        );
                        const nextNo = getNextNomorUrutForJenis(remainingOthers, nextJenis);
                        setSoalForm((prev) => ({
                          ...prev,
                          jenis_soal: nextJenis,
                          nomor_urut: nextNo,
                          kunci_jawaban:
                            nextJenis === 'pg'
                              ? ['A', 'B', 'C', 'D'].includes(String(prev.kunci_jawaban || '').toUpperCase())
                                ? String(prev.kunci_jawaban).toUpperCase()
                                : 'A'
                              : nextJenis === 'isian'
                              ? prev.jenis_soal === 'isian'
                                ? prev.kunci_jawaban
                                : ''
                              : '',
                        }));
                      }}
                    >
                      <Text style={[styles.typeSelectBtnText, isActive && styles.typeSelectBtnTextActive]}>
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Input Nomor Urut & Bobot */}
              <View style={{ flexDirection: 'row', gap: 12, marginBottom: 14 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Nomor Urut (per jenis):</Text>
                  <TextInput
                    style={styles.textInput}
                    keyboardType="numeric"
                    value={String(soalForm.nomor_urut)}
                    onChangeText={(v) => setSoalForm(prev => ({ ...prev, nomor_urut: parseInt(v, 10) || 1 }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Bobot Nilai (Poin):</Text>
                  <TextInput
                    style={styles.textInput}
                    keyboardType="decimal-pad"
                    value={soalForm.bobot_nilai}
                    onChangeText={(v) => setSoalForm(prev => ({ ...prev, bobot_nilai: v }))}
                    placeholder="1"
                  />
                </View>
              </View>

              {/* Bilah Alat Simbol Matematika SMP (Khusus Mata Pelajaran Matematika) */}
              {isMatematikaMapel && (
                <CbtMobileMathToolbar
                  onInsert={handleInsertMath}
                  activeTarget={activeMathTarget}
                  onChangeTarget={setActiveMathTarget}
                  jenisSoal={soalForm.jenis_soal}
                />
              )}

              {/* Pertanyaan */}
              <Text style={styles.inputLabel}>Teks Pertanyaan Soal:</Text>
              <TextInput
                style={[styles.textInput, styles.textArea]}
                multiline
                numberOfLines={4}
                value={soalForm.pertanyaan}
                onFocus={() => setActiveMathTarget('pertanyaan')}
                onChangeText={(v) => setSoalForm(prev => ({ ...prev, pertanyaan: v }))}
                placeholder={
                  isMatematikaMapel
                    ? 'Ketik teks pertanyaan soal di sini... (Gunakan $...$ untuk rumus matematika)'
                    : 'Ketik teks pertanyaan soal di sini...'
                }
                textAlignVertical="top"
              />

              {/* Live Preview Rumus Matematika Soal (Khusus Mata Pelajaran Matematika) */}
              {isMatematikaMapel && (
                <View style={styles.mathPreviewCard}>
                  <View style={styles.mathPreviewHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Eye size={13} color="#4f46e5" />
                      <Text style={styles.mathPreviewTitle}>Live Preview Tampilan Soal Siswa:</Text>
                    </View>
                    <View style={styles.mathPreviewBadge}>
                      <Text style={styles.mathPreviewBadgeText}>KaTeX Real-Time</Text>
                    </View>
                  </View>
                  <View style={styles.mathPreviewBody}>
                    {soalForm.pertanyaan ? (
                      <CbtMobileMathText text={soalForm.pertanyaan} style={styles.mathPreviewText} />
                    ) : (
                      <Text style={styles.mathPreviewPlaceholder}>
                        Tampilan visual soal beserta rumus matematika ($...$) akan langsung terlihat di sini saat {getSapaanPegawai()} mengetik...
                      </Text>
                    )}
                  </View>
                </View>
              )}

              {/* Upload Gambar Soal (Untuk Semua Jenis Soal) */}
              <View style={{ marginTop: 8, marginBottom: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={styles.inputLabel}>Gambar / Diagram Soal (Opsional):</Text>
                  {uploadingImage && <ActivityIndicator size="small" color="#1E257F" />}
                </View>
                {soalForm.gambar_url ? (
                  <View style={{ gap: 10, backgroundColor: '#f8fafc', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0' }}>
                    <CbtZoomableImage
                      uri={soalForm.gambar_url}
                      caption="Pratinjau Gambar Soal"
                      borderRadius={10}
                    />
                    <View style={{ gap: 6 }}>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        <TouchableOpacity
                          disabled={uploadingImage}
                          onPress={() => pickAndUploadImage('gambar_url')}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 6, opacity: uploadingImage ? 0.6 : 1 }}
                        >
                          <ImageIcon size={12} color="#1E257F" />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#1E257F' }}>Ganti Gambar</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          disabled={uploadingImage}
                          onPress={async () => {
                            const mObj =
                              activeBank?.data_mapel ||
                              mapelList.find((m) => String(m.id) === String(activeBank?.mapel_id || mapelId));
                            const promptSource = `${mObj?.nama_mapel || ''} ${soalForm.pertanyaan || activeBank?.judul || 'materi pelajaran'}`;
                            setUploadingImage(true);
                            try {
                              const newImgUrl = await generateAiDiagramImage(promptSource);
                              setSoalForm((prev) => ({ ...prev, gambar_url: newImgUrl }));
                            } catch (err: any) {
                              Alert.alert('Gagal Membuat Gambar AI', err?.message || 'Terjadi kesalahan.');
                            } finally {
                              setUploadingImage(false);
                            }
                          }}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#eef2ff', borderRadius: 6, opacity: uploadingImage ? 0.6 : 1 }}
                        >
                          <RefreshCw size={12} color="#4338ca" />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#4338ca' }}>
                            {uploadingImage ? 'Menyusun...' : 'Variasi AI'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setSoalForm(prev => ({ ...prev, gambar_url: '' }))}
                          style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#fee2e2', borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#dc2626' }}>Hapus</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => pickAndUploadImage('gambar_url')}
                      disabled={uploadingImage}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#eff6ff', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: '#bfdbfe' }}
                    >
                      <ImageIcon size={15} color="#2563eb" />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#2563eb' }}>Unggah Gambar</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      disabled={uploadingImage}
                      onPress={async () => {
                        if (!soalForm.pertanyaan || !soalForm.pertanyaan.trim()) {
                          Alert.alert(
                            'Teks Soal Kosong',
                            'Ketik teks pertanyaan soal terlebih dahulu agar AI dapat membuat gambar ilustrasi yang relevan.'
                          );
                          return;
                        }
                        const mObj =
                          activeBank?.data_mapel ||
                          mapelList.find((m) => String(m.id) === String(activeBank?.mapel_id || mapelId));
                        const promptSource = `${mObj?.nama_mapel || ''} ${soalForm.pertanyaan}`;
                        setUploadingImage(true);
                        try {
                          const aiUrl = await generateAiDiagramImage(promptSource);
                          setSoalForm((prev) => ({ ...prev, gambar_url: aiUrl }));
                        } catch (err: any) {
                          Alert.alert('Gagal Membuat Gambar AI', err?.message || 'Terjadi kesalahan.');
                        } finally {
                          setUploadingImage(false);
                        }
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#6d28d9', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, opacity: uploadingImage ? 0.6 : 1 }}
                    >
                      <Sparkles size={15} color="#fde047" />
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#fff' }}>
                        {uploadingImage ? 'Membuat Gambar...' : 'Generate Gambar AI'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* Form Khusus Pilihan Ganda (Opsi A - D, Gambar & Kunci) */}
              {soalForm.jenis_soal === 'pg' && (
                <View style={{ marginTop: 6 }}>
                  <Text style={styles.inputLabel}>Pilihan Jawaban (A, B, C, D) & Kunci:</Text>
                  <Text style={styles.inputHint}>Klik bulatan huruf untuk menandai kunci jawaban yang benar. Gunakan ikon gambar untuk upload gambar opsi.</Text>

                  {[
                    { key: 'A', field: 'opsi_a' as MathTargetField, imgField: 'opsi_a_gambar' as const },
                    { key: 'B', field: 'opsi_b' as MathTargetField, imgField: 'opsi_b_gambar' as const },
                    { key: 'C', field: 'opsi_c' as MathTargetField, imgField: 'opsi_c_gambar' as const },
                    { key: 'D', field: 'opsi_d' as MathTargetField, imgField: 'opsi_d_gambar' as const },
                  ].map(({ key, field, imgField }) => {
                    const isKey = soalForm.kunci_jawaban === key;
                    const currentImg = (soalForm as any)[imgField];
                    const currentText = (soalForm as any)[field];
                    return (
                      <View key={key} style={{ marginBottom: 10 }}>
                        <View style={styles.opsiInputRow}>
                          <TouchableOpacity
                            style={[styles.kunciSelectBtn, isKey && styles.kunciSelectBtnActive]}
                            onPress={() => setSoalForm(prev => ({ ...prev, kunci_jawaban: key }))}
                          >
                            <Text style={[styles.kunciSelectBtnText, isKey && styles.kunciSelectBtnTextActive]}>
                              {key}
                            </Text>
                          </TouchableOpacity>
                          <TextInput
                            style={[styles.textInput, { flex: 1 }, isKey && styles.textInputCorrect]}
                            value={currentText}
                            onFocus={() => setActiveMathTarget(field)}
                            onChangeText={(v) => setSoalForm(prev => ({ ...prev, [field]: v }))}
                            placeholder={
                              isMatematikaMapel
                                ? `Teks Pilihan ${key} (cth: $x = 5$ atau $\\frac{1}{2}$)`
                                : `Teks Pilihan ${key}`
                            }
                          />
                          <TouchableOpacity
                            onPress={() => pickAndUploadImage(imgField)}
                            disabled={uploadingImage}
                            style={{
                              padding: 9,
                              borderRadius: 8,
                              backgroundColor: currentImg ? '#dcfce7' : '#f1f5f9',
                              borderWidth: 1,
                              borderColor: currentImg ? '#86efac' : '#e2e8f0',
                            }}
                          >
                            <ImageIcon size={16} color={currentImg ? '#16a34a' : '#64748b'} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            disabled={uploadingImage}
                            onPress={async () => {
                              if (!String(currentText || '').trim() && !String(soalForm.pertanyaan || '').trim()) {
                                Alert.alert(
                                  'Teks Opsi Kosong',
                                  `Ketik teks pilihan ${key} atau pertanyaan soal terlebih dahulu agar AI dapat membuat gambar yang sesuai.`
                                );
                                return;
                              }
                              const mObj =
                                activeBank?.data_mapel ||
                                mapelList.find((m) => String(m.id) === String(activeBank?.mapel_id || mapelId));
                              const promptSource = `${mObj?.nama_mapel || ''} - Ilustrasi khusus untuk pilihan jawaban ${key}: "${currentText || ''}". Konteks pertanyaan: "${soalForm.pertanyaan || ''}"`;
                              setUploadingImage(true);
                              try {
                                const aiUrl = await generateAiDiagramImage(promptSource);
                                setSoalForm((prev) => ({ ...prev, [imgField]: aiUrl }));
                              } catch (err: any) {
                                Alert.alert('Gagal Membuat Gambar AI', err?.message || 'Terjadi kesalahan.');
                              } finally {
                                setUploadingImage(false);
                              }
                            }}
                            style={{
                              padding: 9,
                              borderRadius: 8,
                              backgroundColor: '#6d28d9',
                              opacity: uploadingImage ? 0.6 : 1,
                            }}
                            accessibilityLabel={`Generate Gambar AI untuk Opsi ${key}`}
                          >
                            <Sparkles size={16} color="#fde047" />
                          </TouchableOpacity>
                        </View>

                        {/* Live Preview Rumus Opsi jika ada teks (Khusus Matematika) */}
                        {isMatematikaMapel && currentText ? (
                          <View style={styles.opsiMathPreviewRow}>
                            <View style={styles.opsiMathPreviewBadge}>
                              <Text style={styles.opsiMathPreviewBadgeText}>Preview {key}:</Text>
                            </View>
                            <View style={{ flex: 1 }}>
                              <CbtMobileMathText text={currentText} style={styles.opsiMathPreviewText} inline />
                            </View>
                          </View>
                        ) : null}

                        {currentImg ? (
                          <View style={{ gap: 6, marginTop: 6 }}>
                            <CbtZoomableImage
                              uri={currentImg}
                              caption={`Pratinjau Gambar Opsi ${key}`}
                              borderRadius={8}
                              compact
                            />
                            <TouchableOpacity
                              onPress={() => setSoalForm(prev => ({ ...prev, [imgField]: '' }))}
                              style={{ alignSelf: 'flex-end', paddingHorizontal: 8, paddingVertical: 4, backgroundColor: '#fee2e2', borderRadius: 6 }}
                            >
                              <Text style={{ fontSize: 11, color: '#dc2626', fontWeight: '700' }}>Hapus gambar opsi {key}</Text>
                            </TouchableOpacity>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Form Khusus Isian Singkat */}
              {soalForm.jenis_soal === 'isian' && (() => {
                const isianCheck = validateGuruSoalByWordPolicy('isian', soalForm.kunci_jawaban, '', soalPolicy);
                const alts = splitIsianAlternatives(soalForm.kunci_jawaban);
                const maxAltWords = alts.reduce((m, a) => Math.max(m, countPlainWords(a)), 0);
                const isOver = Boolean(soalForm.kunci_jawaban.trim() && !isianCheck.valid);
                return (
                  <View style={{ marginTop: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={[styles.inputLabel, { marginBottom: 0 }]}>Kunci Jawaban Singkat:</Text>
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                          borderRadius: 8,
                          backgroundColor: isOver ? '#fee2e2' : '#fef3c7',
                          borderWidth: 1,
                          borderColor: isOver ? '#fca5a5' : '#fcd34d',
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: isOver ? '#b91c1c' : '#92400e' }}>
                          {maxAltWords} / maks. {soalPolicy.maxIsianWords} kata
                        </Text>
                      </View>
                    </View>
                    <TextInput
                      style={[styles.textInput, isOver && { borderColor: '#dc2626', backgroundColor: '#fef2f2' }]}
                      value={soalForm.kunci_jawaban}
                      onFocus={() => setActiveMathTarget('kunci_jawaban')}
                      onChangeText={(v) => setSoalForm(prev => ({ ...prev, kunci_jawaban: v }))}
                      placeholder={isMatematikaMapel ? 'Contoh: 25 cm atau $x = 4$' : 'Ketik kunci singkat (pisahkan alternatif dengan koma)...'}
                    />
                    <Text style={{ fontSize: 11, color: isOver ? '#b91c1c' : '#92400e', marginTop: 4, fontWeight: isOver ? '700' : '500' }}>
                      {isOver
                        ? isianCheck.message
                        : `Batas maksimal ${soalPolicy.maxIsianWords} kata per alternatif. Jika ≥ ${soalPolicy.minEsaiWords} kata, gunakan kategori Esai / Uraian.`}
                    </Text>
                    {isOver && soalPolicy.allowEsai && (
                      <TouchableOpacity
                        style={{
                          marginTop: 6,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          backgroundColor: '#7c3aed',
                          paddingVertical: 7,
                          paddingHorizontal: 10,
                          borderRadius: 9,
                          alignSelf: 'flex-start',
                        }}
                        onPress={() => {
                          const remainingOthers = soalList.filter((item) => String(item.id) !== String(soalForm.id));
                          setSoalForm((prev) => ({
                            ...prev,
                            jenis_soal: 'esai',
                            nomor_urut: getNextNomorUrutForJenis(remainingOthers, 'esai'),
                            rubrik_esai: String(prev.kunci_jawaban || '').trim(),
                            kunci_jawaban: '',
                          }));
                        }}
                      >
                        <RefreshCw size={12} color="#fff" />
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>
                          Pindahkan Teks Ini ke Esai / Uraian
                        </Text>
                      </TouchableOpacity>
                    )}
                    {isMatematikaMapel && soalForm.kunci_jawaban ? (
                      <View style={styles.isianMathPreviewBox}>
                        <Text style={styles.isianMathPreviewLabel}>Preview:</Text>
                        <CbtMobileMathText text={soalForm.kunci_jawaban} style={styles.isianMathPreviewText} inline />
                      </View>
                    ) : null}
                  </View>
                );
              })()}

              {/* Form Khusus Esai */}
              {soalForm.jenis_soal === 'esai' && (() => {
                const reqEsaiWords = soalPolicy.effectiveMinEsaiWords;
                const esaiWords = countPlainWords(soalForm.rubrik_esai);
                const isEnough = esaiWords >= reqEsaiWords;
                const canSwitchToIsian =
                  !isEnough &&
                  soalPolicy.allowIsian &&
                  Boolean(String(soalForm.rubrik_esai || '').trim()) &&
                  validateGuruSoalByWordPolicy('isian', soalForm.rubrik_esai, '', soalPolicy).valid;
                return (
                  <View style={{ marginTop: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={[styles.inputLabel, { marginBottom: 0 }]}>Rubrik &amp; Pedoman Jawaban Esai:</Text>
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                          borderRadius: 8,
                          backgroundColor: isEnough ? '#dcfce7' : '#fef3c7',
                          borderWidth: 1,
                          borderColor: isEnough ? '#86efac' : '#fcd34d',
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: isEnough ? '#15803d' : '#92400e' }}>
                          {esaiWords} / min. {reqEsaiWords} kata
                        </Text>
                      </View>
                    </View>
                    <TextInput
                      style={[styles.textInput, styles.textArea]}
                      multiline
                      numberOfLines={3}
                      value={soalForm.rubrik_esai}
                      onFocus={() => setActiveMathTarget('rubrik_esai')}
                      onChangeText={(v) => setSoalForm(prev => ({ ...prev, rubrik_esai: v }))}
                      placeholder={
                        soalPolicy.isEsaiMinRelaxed
                          ? 'Tuliskan kunci / pedoman penilaian esai (minimal 1 kata karena Jawaban Singkat nonaktif)...'
                          : `Tuliskan uraian pedoman jawaban minimal ${reqEsaiWords} kata (konsep kunci & langkah penyelesaian)...`
                      }
                      textAlignVertical="top"
                    />
                    <Text style={{ fontSize: 11, color: isEnough ? '#6b21a8' : '#b45309', marginTop: 4, fontWeight: isEnough ? '500' : '700' }}>
                      {soalPolicy.isEsaiMinRelaxed
                        ? 'Keringanan otomatis aktif karena Jawaban Singkat nonaktif (minimal 1 kata diterima untuk Esai).'
                        : isEnough
                        ? 'Memenuhi minimal kata Esai untuk evaluasi AI & guru.'
                        : `Wajib minimal ${reqEsaiWords} kata agar bukan sekadar jawaban singkat (maks. ${soalPolicy.maxIsianWords} kata).`}
                    </Text>
                    {canSwitchToIsian && (
                      <TouchableOpacity
                        style={{
                          marginTop: 6,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          backgroundColor: '#d97706',
                          paddingVertical: 7,
                          paddingHorizontal: 10,
                          borderRadius: 9,
                          alignSelf: 'flex-start',
                        }}
                        onPress={() => {
                          const remainingOthers = soalList.filter((item) => String(item.id) !== String(soalForm.id));
                          setSoalForm((prev) => ({
                            ...prev,
                            jenis_soal: 'isian',
                            nomor_urut: getNextNomorUrutForJenis(remainingOthers, 'isian'),
                            kunci_jawaban: String(prev.rubrik_esai || '').trim(),
                            rubrik_esai: '',
                          }));
                        }}
                      >
                        <RefreshCw size={12} color="#fff" />
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#fff' }}>
                          Pindahkan Teks Ini ke Jawaban Singkat
                        </Text>
                      </TouchableOpacity>
                    )}
                    {isMatematikaMapel && soalForm.rubrik_esai ? (
                      <View style={styles.rubrikMathPreviewBox}>
                        <Text style={styles.rubrikMathPreviewLabel}>Preview Rubrik:</Text>
                        <CbtMobileMathText text={soalForm.rubrik_esai} style={styles.rubrikMathPreviewText} />
                      </View>
                    ) : null}
                  </View>
                );
              })()}
            </ScrollView>

            {/* Footer Modal Soal */}
            <View
              style={[
                styles.modalFooter,
                { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 20) + 12 },
              ]}
            >
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={handleCloseSoalModal}
                disabled={savingSoal}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSaveSoal}
                disabled={savingSoal}
              >
                {savingSoal ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Check size={16} color="#fff" />
                    <Text style={styles.modalSubmitBtnText}>Simpan Soal</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* =========================================================================
          MODAL FORM TAMBAH PAKET BANK SOAL BARU
      ========================================================================= */}
      <Modal
        visible={isModalBankOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsModalBankOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {bankForm.id ? 'Edit Paket Soal' : 'Buat Paket Soal'}
              </Text>
              <TouchableOpacity onPress={() => setIsModalBankOpen(false)} style={styles.modalCloseBtn}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* 0. Jenis Ujian */}
              <Text style={styles.inputLabel}>Jenis Ujian:</Text>
              <View style={styles.typeSelectorRow}>
                {JENIS_UJIAN_OPTIONS.map((ju) => {
                  const isSel =
                    normalizeJenisUjian(bankForm.jenis_ujian || 'PSTS').toUpperCase() ===
                    ju.toUpperCase();
                  return (
                    <TouchableOpacity
                      key={ju}
                      style={[styles.typeSelectBtn, isSel && styles.typeSelectBtnActive]}
                      onPress={() => {
                        setBankForm((prev) => ({
                          ...prev,
                          jenis_ujian: ju,
                          judul: buildAutoPaketJudul({
                            jenisUjian: ju,
                            tingkatKelas: prev.tingkat_kelas,
                            mapelId: prev.mapel_id,
                          }),
                          kode_bank: prev.id
                            ? prev.kode_bank
                            : buildAutoPaketKode({
                                jenisUjian: ju,
                                tingkatKelas: prev.tingkat_kelas,
                                mapelId: prev.mapel_id,
                              }),
                        }));
                      }}
                    >
                      <Text style={[styles.typeSelectBtnText, isSel && styles.typeSelectBtnTextActive]}>
                        {ju}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 1. Tingkat Kelas */}
              <Text style={styles.inputLabel}>Tingkat Kelas:</Text>
              <View style={styles.typeSelectorRow}>
                {availableTingkatOptions.map((tk) => {
                  const isSel = bankForm.tingkat_kelas === tk;
                  return (
                    <TouchableOpacity
                      key={tk}
                      style={[styles.typeSelectBtn, isSel && styles.typeSelectBtnActive]}
                      onPress={() => handleTingkatKelasChange(tk)}
                    >
                      <Text style={[styles.typeSelectBtnText, isSel && styles.typeSelectBtnTextActive]}>
                        Kelas {tk}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 2. Mata Pelajaran (Sesuai Kelas Terpilih & Jadwal Mengajar Guru) */}
              <Text style={styles.inputLabel}>Mata Pelajaran:</Text>
              <View style={styles.mapelSelectChips}>
                {availableMapelOptions.map((m) => {
                  const isSel = String(bankForm.mapel_id) === String(m.id);
                  return (
                    <TouchableOpacity
                      key={m.id}
                      style={[styles.mapelChip, isSel && styles.mapelChipActive]}
                      onPress={() => {
                        setBankForm((prev) => ({
                          ...prev,
                          mapel_id: String(m.id),
                          judul: buildAutoPaketJudul({
                            jenisUjian: prev.jenis_ujian,
                            tingkatKelas: prev.tingkat_kelas,
                            mapelId: String(m.id),
                          }),
                          kode_bank: prev.id
                            ? prev.kode_bank
                            : buildAutoPaketKode({
                                jenisUjian: prev.jenis_ujian,
                                tingkatKelas: prev.tingkat_kelas,
                                mapelId: String(m.id),
                              }),
                        }));
                      }}
                    >
                      <Text style={[styles.mapelChipText, isSel && styles.mapelChipTextActive]}>
                        {m.nama_mapel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {availableMapelOptions.length === 0 && (
                  <Text style={{ fontSize: 11, color: '#94a3b8', fontStyle: 'italic', paddingVertical: 4 }}>
                    Tidak ada mata pelajaran yang diampu untuk kelas ini.
                  </Text>
                )}
              </View>

              {/* Info Periode Berjalan Otomatis */}
              <View style={styles.autoPeriodBanner}>
                <Sparkles size={14} color="#1E257F" />
                <Text style={styles.autoPeriodBannerText}>
                  Periode berjalan (otomatis):{' '}
                  <Text style={{ fontWeight: '800' }}>
                    Semester {runningPeriod.semester} • TP {runningPeriod.tahunPelajaran}
                  </Text>
                </Text>
              </View>

              <View style={styles.autoTitleHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[styles.inputLabel, { marginTop: 0, marginBottom: 0 }]}>
                    Judul Paket Soal:
                  </Text>
                  <View style={styles.autoBadgePill}>
                    <Text style={styles.autoBadgePillText}>Otomatis</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.autoSyncTitleBtn}
                  onPress={() =>
                    setBankForm((prev) => ({
                      ...prev,
                      judul: buildAutoPaketJudul({
                        jenisUjian: prev.jenis_ujian,
                        tingkatKelas: prev.tingkat_kelas,
                        mapelId: prev.mapel_id,
                      }),
                    }))
                  }
                >
                  <RefreshCw size={11} color="#1E257F" />
                  <Text style={styles.autoSyncTitleBtnText}>Sinkronkan</Text>
                </TouchableOpacity>
              </View>
              <TextInput
                style={styles.textInput}
                value={bankForm.judul}
                onChangeText={(v) => setBankForm((prev) => ({ ...prev, judul: v }))}
                placeholder={`Contoh: PSTS - Matematika - Kelas 7 (Semester ${runningPeriod.semester} TP ${runningPeriod.tahunPelajaran})`}
              />
              <Text style={styles.autoTitleHelperText}>
                Judul otomatis mengikuti Jenis Ujian, Kelas, Mata Pelajaran, serta Semester &amp; Tahun Pelajaran berjalan.
              </Text>

              <Text style={styles.inputLabel}>Kode Paket Soal:</Text>
              <TextInput
                style={styles.textInput}
                value={bankForm.kode_bank}
                onChangeText={(v) => setBankForm((prev) => ({ ...prev, kode_bank: v }))}
                placeholder="Contoh: PSTS-MTMTK-7-2026G1"
                autoCapitalize="characters"
              />

              <Text style={styles.inputLabel}>Deskripsi / Catatan (Opsional):</Text>
              <TextInput
                style={[styles.textInput, styles.textArea]}
                multiline
                numberOfLines={3}
                value={bankForm.deskripsi}
                onChangeText={(v) => setBankForm((prev) => ({ ...prev, deskripsi: v }))}
                placeholder="Deskripsi materi atau cakupan kompetensi dasar..."
                textAlignVertical="top"
              />
            </ScrollView>

            <View style={[styles.modalFooter, { paddingBottom: Math.max(16, insets.bottom) }]}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsModalBankOpen(false)}
                disabled={savingBank}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSaveBank}
                disabled={savingBank}
              >
                {savingBank ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Check size={16} color="#fff" />
                    <Text style={styles.modalSubmitBtnText}>
                      {bankForm.id ? 'Simpan Perubahan' : 'Buat Paket Soal'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* =========================================================================
          MODAL FORM PENGATURAN SOAL (ACAK & SKEMA KONVERSI NILAI)
      ========================================================================= */}
      <Modal
        visible={isModalPengaturanOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsModalPengaturanOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Settings size={20} color="#1E257F" />
                <Text style={styles.modalTitle}>Pengaturan Paket Soal CBT</Text>
              </View>
              <TouchableOpacity onPress={() => setIsModalPengaturanOpen(false)} style={styles.modalCloseBtn}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Opsi Switch Pengacakan */}
              <View style={styles.pengaturanBox}>
                <TouchableOpacity
                  style={styles.pengaturanRow}
                  onPress={() => setPengaturanSoal(p => ({ ...p, acak_soal: !p.acak_soal }))}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.pengaturanLabel}>Acak Nomor Soal</Text>
                    <Text style={styles.pengaturanHint}>Urutan butir pertanyaan akan diacak otomatis antar siswa</Text>
                  </View>
                  {pengaturanSoal.acak_soal ? (
                    <CheckSquare size={22} color="#16a34a" />
                  ) : (
                    <Square size={22} color="#94a3b8" />
                  )}
                </TouchableOpacity>

                <View style={styles.pengaturanDivider} />

                <TouchableOpacity
                  style={styles.pengaturanRow}
                  onPress={() => setPengaturanSoal(p => ({ ...p, acak_opsi: !p.acak_opsi }))}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.pengaturanLabel}>Acak Opsi Pilihan Ganda</Text>
                    <Text style={styles.pengaturanHint}>Pilihan A, B, C, D diacak posisinya antar siswa</Text>
                  </View>
                  {pengaturanSoal.acak_opsi ? (
                    <CheckSquare size={22} color="#16a34a" />
                  ) : (
                    <Square size={22} color="#94a3b8" />
                  )}
                </TouchableOpacity>

                <View style={styles.pengaturanDivider} />

                <TouchableOpacity
                  style={styles.pengaturanRow}
                  onPress={() => setPengaturanSoal(p => ({ ...p, wajib_dijawab: !p.wajib_dijawab }))}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.pengaturanLabel}>Wajib Dijawab Semua</Text>
                    <Text style={styles.pengaturanHint}>Siswa tidak dapat mengakhiri ujian jika masih ada nomor kosong</Text>
                  </View>
                  {pengaturanSoal.wajib_dijawab ? (
                    <CheckSquare size={22} color="#16a34a" />
                  ) : (
                    <Square size={22} color="#94a3b8" />
                  )}
                </TouchableOpacity>

                <View style={styles.pengaturanDivider} />

                <TouchableOpacity
                  style={styles.pengaturanRow}
                  onPress={() => setPengaturanSoal(p => ({ ...p, mode_berkelanjutan: !p.mode_berkelanjutan }))}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.pengaturanLabel}>Mode Berkelanjutan (Auto-Save)</Text>
                    <Text style={styles.pengaturanHint}>Jawaban siswa langsung tersimpan realtime saat dipilih</Text>
                  </View>
                  {pengaturanSoal.mode_berkelanjutan ? (
                    <CheckSquare size={22} color="#16a34a" />
                  ) : (
                    <Square size={22} color="#94a3b8" />
                  )}
                </TouchableOpacity>

                <View style={styles.pengaturanDivider} />

                <TouchableOpacity
                  style={styles.pengaturanRow}
                  onPress={() => setPengaturanSoal(p => ({ ...p, keyboard_aman: !p.keyboard_aman }))}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[styles.pengaturanLabel, { color: '#1E257F' }]}>
                      Keyboard Aman Aplikasi (Anti-Terjemahan)
                    </Text>
                    <Text style={styles.pengaturanHint}>
                      Ganti keyboard HP siswa (Gboard/Samsung Translate) dengan keyboard internal aplikasi. Disarankan untuk Bahasa Inggris / Bahasa Arab.
                    </Text>
                  </View>
                  {pengaturanSoal.keyboard_aman ? (
                    <CheckSquare size={22} color="#1E257F" />
                  ) : (
                    <Square size={22} color="#94a3b8" />
                  )}
                </TouchableOpacity>
              </View>

              {/* Skema Konversi Nilai */}
              {(() => {
                const matchedMapel = mapelList.find((m: any) => String(m.id) === String(activeBank?.mapel_id));
                const bankKkm = extractKkmAkademik(matchedMapel?.kkm_mapel, DEFAULT_CBT_KKM);
                const kompresFloor = getCbtKompresFloor(bankKkm);
                return (
                  <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 6 }}>
                      <Text style={[styles.inputLabel, { marginTop: 0, marginBottom: 0 }]}>Skema Konversi Nilai Ujian:</Text>
                      <View style={{ backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#a7f3d0', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#047857' }}>KKM Mapel: {bankKkm}</Text>
                      </View>
                    </View>
                    {[
                      {
                        key: 'asli' as const,
                        title: 'Asli (Skala Murni 0–100)',
                        desc: 'Nilai dihitung murni berdasarkan bobot soal yang dijawab benar.'
                      },
                      {
                        key: 'kkm' as const,
                        title: `Di atas KKM (${bankKkm}–100)`,
                        desc: `Nilai terendah disesuaikan menjadi ${bankKkm} (batas tuntas KKM mapel), benar semua 100.`
                      },
                      {
                        key: 'kompres' as const,
                        title: `Kompres (${kompresFloor}–100)`,
                        desc: `Nilai mentah 0 menjadi ${kompresFloor} (KKM - 10), benar semua tetap 100.`
                      },
                    ].map(opt => {
                      const isSel = pengaturanSoal.skema_konversi === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          style={[styles.skemaCard, isSel && styles.skemaCardActive]}
                          onPress={() => setPengaturanSoal(p => ({ ...p, skema_konversi: opt.key }))}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                            <Text style={[styles.skemaTitle, isSel && styles.skemaTitleActive]}>{opt.title}</Text>
                            <View style={[styles.radioCircle, isSel && styles.radioCircleActive]}>
                              {isSel && <View style={styles.radioInner} />}
                            </View>
                          </View>
                          <Text style={styles.skemaDesc}>{opt.desc}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </>
                );
              })()}
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsModalPengaturanOpen(false)}
                disabled={savingPengaturan}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSavePengaturanSoal}
                disabled={savingPengaturan}
              >
                {savingPengaturan ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Check size={16} color="#fff" />
                    <Text style={styles.modalSubmitBtnText}>Terapkan Pengaturan</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* =========================================================================
          MODAL GENERATE SOAL MASSAL DENGAN AI (BERBASIS TUJUAN PEMBELAJARAN)
      ========================================================================= */}
      <Modal
        visible={isModalAiOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!generatingAi) setIsModalAiOpen(false);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalContainer}>
            {/* Header Modal AI */}
            <LinearGradient
              colors={['#6d28d9', '#4338ca', '#1e40af']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.aiModalHeader}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={styles.aiModalIconBox}>
                  <Sparkles size={20} color="#fde047" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.aiModalTitle}>Generate Soal Massal AI (Dari TP)</Text>
                  <Text style={styles.aiModalSubtitle} numberOfLines={1}>
                    {activeBank?.judul || 'Paket Soal'} • Kelas {activeBank?.tingkat_kelas || '7'} • Maks {MAX_BULK_QUESTIONS} Soal
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                disabled={generatingAi}
                onPress={() => setIsModalAiOpen(false)}
                style={styles.aiModalCloseBtn}
              >
                <X size={18} color="#fff" />
              </TouchableOpacity>
            </LinearGradient>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* 1. Daftar Tujuan Pembelajaran (TP) */}
              <View style={styles.aiSectionCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <Target size={15} color="#4f46e5" />
                    <Text style={styles.aiSectionTitle}>1. Pilih Tujuan Pembelajaran (TP)</Text>
                  </View>
                  <View style={styles.aiTpCountBadge}>
                    <Text style={styles.aiTpCountBadgeText}>
                      {filteredTpForModal.filter((t) => selectedTpIds.includes(Number(t.id))).length}/{filteredTpForModal.length} TP
                    </Text>
                  </View>
                </View>

                {/* Filter Semester & Pilih Semua / Reset */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                  {(['Semua', 'Ganjil', 'Genap'] as const).map((sem) => {
                    const isSel = tpFilterSemester === sem;
                    return (
                      <TouchableOpacity
                        key={sem}
                        style={[styles.aiFilterChip, isSel && styles.aiFilterChipActive]}
                        onPress={() => setTpFilterSemester(sem)}
                      >
                        <Text style={[styles.aiFilterChipText, isSel && styles.aiFilterChipTextActive]}>
                          {sem === 'Semua' ? 'Semua Sem.' : `Sem. ${sem}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={[styles.aiFilterChip, { marginLeft: 'auto', backgroundColor: '#eef2ff', borderColor: '#c7d2fe' }]}
                    onPress={() => setSelectedTpIds(filteredTpForModal.map((t) => Number(t.id)))}
                  >
                    <Text style={[styles.aiFilterChipText, { color: '#4338ca' }]}>Pilih Semua</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.aiFilterChip}
                    onPress={() => setSelectedTpIds([])}
                  >
                    <Text style={styles.aiFilterChipText}>Reset</Text>
                  </TouchableOpacity>
                </View>

                {loadingTp ? (
                  <View style={{ paddingVertical: 20, alignItems: 'center', gap: 6 }}>
                    <ActivityIndicator size="small" color="#4f46e5" />
                    <Text style={{ fontSize: 12, color: '#64748b' }}>Memuat Tujuan Pembelajaran...</Text>
                  </View>
                ) : filteredTpForModal.length === 0 ? (
                  <View style={styles.aiEmptyTpBox}>
                    <Text style={styles.aiEmptyTpTitle}>
                      Belum ada Tujuan Pembelajaran (TP) untuk Mapel ini
                      {activeBank?.tingkat_kelas && String(activeBank.tingkat_kelas) !== 'Semua'
                        ? ` pada Kelas ${activeBank.tingkat_kelas}`
                        : ''}
                      .
                    </Text>
                    <Text style={styles.aiEmptyTpDesc}>
                      Ketik TP baru pada kolom tambah cepat di bawah, atau buka menu{' '}
                      <Text
                        style={{ color: '#4338ca', fontWeight: '700', textDecorationLine: 'underline' }}
                        onPress={() => {
                          setIsModalAiOpen(false);
                          router.push('/tujuan-pembelajaran' as any);
                        }}
                      >
                        Tujuan Pembelajaran
                      </Text>.
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 6, marginBottom: 10 }}>
                    {filteredTpForModal.map((tp, idx) => {
                      const isChecked = selectedTpIds.includes(Number(tp.id));
                      return (
                        <TouchableOpacity
                          key={tp.id}
                          style={[styles.aiTpRow, isChecked && styles.aiTpRowActive]}
                          onPress={() => {
                            const idNum = Number(tp.id);
                            setSelectedTpIds((prev) =>
                              prev.includes(idNum) ? prev.filter((i) => i !== idNum) : [...prev, idNum]
                            );
                          }}
                        >
                          {isChecked ? (
                            <CheckSquare size={18} color="#4f46e5" style={{ marginTop: 1 }} />
                          ) : (
                            <Square size={18} color="#94a3b8" style={{ marginTop: 1 }} />
                          )}
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.aiTpText, isChecked && styles.aiTpTextActive]}>
                              <Text style={{ fontWeight: '800', color: '#4338ca' }}>TP {idx + 1}: </Text>
                              {tp.tujuan_pembelajaran}
                            </Text>
                            <Text style={styles.aiTpMetaText}>
                              Kelas {tp.id_kelas} • Semester {tp.semester}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {/* Tambah TP Cepat */}
                <View style={styles.aiQuickTpRow}>
                  <TextInput
                    style={[styles.textInput, { flex: 1, marginBottom: 0, paddingVertical: 8 }]}
                    value={quickTpText}
                    onChangeText={setQuickTpText}
                    placeholder="Tambah TP baru secara cepat di sini..."
                  />
                  <TouchableOpacity
                    style={[styles.aiQuickTpBtn, (!quickTpText.trim() || savingQuickTp) && { opacity: 0.5 }]}
                    disabled={!quickTpText.trim() || savingQuickTp}
                    onPress={handleAddQuickTp}
                  >
                    {savingQuickTp ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <Plus size={14} color="#fff" />
                        <Text style={styles.aiQuickTpBtnText}>Simpan TP</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* 2. Komposisi Jumlah Soal Massal */}
              <View style={styles.aiSectionCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <Text style={styles.aiSectionTitle}>2. Komposisi Jumlah Soal Massal</Text>
                  {(() => {
                    const totalReq =
                      (soalPolicy.allowPg ? parseInt(aiGenConfig.jumlah_pg, 10) || 0 : 0) +
                      (soalPolicy.allowIsian ? parseInt(aiGenConfig.jumlah_isian, 10) || 0 : 0) +
                      (soalPolicy.allowEsai ? parseInt(aiGenConfig.jumlah_esai, 10) || 0 : 0);
                    const isOver = totalReq > MAX_BULK_QUESTIONS;
                    return (
                      <View
                        style={[
                          styles.aiTotalBadge,
                          isOver ? { backgroundColor: '#fee2e2', borderColor: '#fca5a5' } : { backgroundColor: '#dcfce7', borderColor: '#86efac' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.aiTotalBadgeText,
                            isOver ? { color: '#b91c1c' } : { color: '#15803d' },
                          ]}
                        >
                          Total: {totalReq} / {MAX_BULK_QUESTIONS} Soal
                        </Text>
                      </View>
                    );
                  })()}
                </View>

                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  <View style={[styles.aiCountBox, { borderColor: '#bfdbfe', opacity: soalPolicy.allowPg ? 1 : 0.5 }]}>
                    <Text style={[styles.aiCountLabel, { color: '#1d4ed8' }]}>Pilihan Ganda</Text>
                    <TextInput
                      style={styles.aiCountInput}
                      keyboardType="numeric"
                      editable={soalPolicy.allowPg}
                      value={soalPolicy.allowPg ? String(aiGenConfig.jumlah_pg) : '0'}
                      onChangeText={(v) => setAiGenConfig((prev) => ({ ...prev, jumlah_pg: v }))}
                    />
                    <Text style={styles.aiCountSub}>{soalPolicy.allowPg ? 'Opsi A-D + Kunci' : 'Nonaktif'}</Text>
                  </View>

                  <View style={[styles.aiCountBox, { borderColor: '#fde68a', opacity: soalPolicy.allowIsian ? 1 : 0.5 }]}>
                    <Text style={[styles.aiCountLabel, { color: '#b45309' }]}>Jawaban Singkat</Text>
                    <TextInput
                      style={styles.aiCountInput}
                      keyboardType="numeric"
                      editable={soalPolicy.allowIsian}
                      value={soalPolicy.allowIsian ? String(aiGenConfig.jumlah_isian) : '0'}
                      onChangeText={(v) => setAiGenConfig((prev) => ({ ...prev, jumlah_isian: v }))}
                    />
                    <Text style={styles.aiCountSub}>
                      {soalPolicy.allowIsian ? `Maks. ${soalPolicy.maxIsianWords} kata` : 'Nonaktif'}
                    </Text>
                  </View>

                  <View style={[styles.aiCountBox, { borderColor: '#e9d5ff', opacity: soalPolicy.allowEsai ? 1 : 0.5 }]}>
                    <Text style={[styles.aiCountLabel, { color: '#7e22ce' }]}>Esai (AI)</Text>
                    <TextInput
                      style={styles.aiCountInput}
                      keyboardType="numeric"
                      editable={soalPolicy.allowEsai}
                      value={soalPolicy.allowEsai ? String(aiGenConfig.jumlah_esai) : '0'}
                      onChangeText={(v) => setAiGenConfig((prev) => ({ ...prev, jumlah_esai: v }))}
                    />
                    <Text style={styles.aiCountSub}>
                      {soalPolicy.allowEsai
                        ? soalPolicy.isEsaiMinRelaxed
                          ? 'Min. 1 kata (ringan)'
                          : `Min. ${soalPolicy.effectiveMinEsaiWords} kata`
                        : 'Nonaktif'}
                    </Text>
                  </View>
                </View>

                {/* Preset Cepat */}
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748b', marginBottom: 6 }}>
                  Preset Cepat Komposisi Soal:
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {[
                    { label: '20 Soal (15 PG + 5 Esai)', pg: '15', isian: '0', esai: '5' },
                    { label: '30 Soal (20 PG + 5 Isian + 5 Esai)', pg: '20', isian: '5', esai: '5' },
                    { label: '40 Soal (30 PG + 5 Isian + 5 Esai)', pg: '30', isian: '5', esai: '5' },
                    { label: 'Maks 50 Soal (40 PG + 5 Isian + 5 Esai)', pg: '40', isian: '5', esai: '5' },
                  ].map((preset) => (
                    <TouchableOpacity
                      key={preset.label}
                      style={styles.aiPresetBtn}
                      onPress={() =>
                        setAiGenConfig((prev) => ({
                          ...prev,
                          jumlah_pg: soalPolicy.allowPg ? preset.pg : '0',
                          jumlah_isian: soalPolicy.allowIsian ? preset.isian : '0',
                          jumlah_esai: soalPolicy.allowEsai ? preset.esai : '0',
                        }))
                      }
                    >
                      <Text style={styles.aiPresetBtnText}>{preset.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* 3. Tingkat Kesulitan, Gambar Ilustrasi Otomatis & Catatan Tambahan */}
              <View style={styles.aiSectionCard}>
                <Text style={styles.aiSectionTitle}>3. Tingkat Kesulitan & Gambar Ilustrasi AI</Text>
                <View style={{ gap: 6, marginTop: 8, marginBottom: 12 }}>
                  {[
                    'Campuran Proporsional (Mudah, Menengah, Susah)',
                    'Mudah - Pemahaman & Ingatan Dasar',
                    'Menengah - Penerapan & Aplikasi Konsep',
                    'Susah - Penalaran & Analisis Kritis',
                  ].map((lvl) => {
                    const isSel = aiGenConfig.cognitive_level === lvl;
                    return (
                      <TouchableOpacity
                        key={lvl}
                        style={[styles.aiLevelBtn, isSel && styles.aiLevelBtnActive]}
                        onPress={() => setAiGenConfig((prev) => ({ ...prev, cognitive_level: lvl }))}
                      >
                        <Text style={[styles.aiLevelBtnText, isSel && styles.aiLevelBtnTextActive]}>
                          {lvl}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.inputLabel}>Mode Gambar Ilustrasi AI:</Text>
                <View style={{ gap: 6, marginTop: 2, marginBottom: 12 }}>
                  {[
                    {
                      key: 'auto' as const,
                      label: '✨ Otomatis Sesuai Kebutuhan Soal (Rekomendasi)',
                      desc: 'AI otomatis menyertakan gambar hanya pada butir soal yang membutuhkan ilustrasi/diagram.',
                    },
                    {
                      key: 'none' as const,
                      label: '📝 Tanpa Gambar (Hanya Teks Soal)',
                      desc: 'Semua butir soal dibuat dalam bentuk teks tanpa gambar.',
                    },
                    {
                      key: 'all' as const,
                      label: '🖼️ Sertakan Gambar di Semua Butir Soal',
                      desc: 'Setiap butir soal dilengkapi gambar ilustrasi pendukung.',
                    },
                  ].map((modeOpt) => {
                    const isSel = (aiGenConfig.image_mode || 'auto') === modeOpt.key;
                    return (
                      <TouchableOpacity
                        key={modeOpt.key}
                        style={[styles.aiLevelBtn, isSel && styles.aiLevelBtnActive]}
                        onPress={() => setAiGenConfig((prev) => ({ ...prev, image_mode: modeOpt.key }))}
                      >
                        <Text style={[styles.aiLevelBtnText, isSel && styles.aiLevelBtnTextActive]}>
                          {modeOpt.label}
                        </Text>
                        <Text style={{ fontSize: 10, color: isSel ? '#4338ca' : '#64748b', marginTop: 2 }}>
                          {modeOpt.desc}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.inputLabel}>Instruksi / Konteks Tambahan (Opsional):</Text>
                <TextInput
                  style={[styles.textInput, { marginBottom: 6 }]}
                  value={aiGenConfig.custom_instruction}
                  onChangeText={(v) => setAiGenConfig((prev) => ({ ...prev, custom_instruction: v }))}
                  placeholder="Contoh: Gunakan soal cerita kehidupan sehari-hari..."
                />

                {/* Status Engine AI Sekolah (Dikelola Terpusat oleh Operator di Identitas Lembaga) */}
                <View style={styles.aiApiKeyBox}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <CheckCircle size={13} color={geminiApiKeyInput?.trim() ? '#15803d' : '#b45309'} />
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: geminiApiKeyInput?.trim() ? '#15803d' : '#b45309',
                        flex: 1,
                      }}
                    >
                      {geminiApiKeyInput?.trim()
                        ? 'Google Gemini AI Sekolah Aktif (Terpusat)'
                        : 'API Key AI sekolah belum diatur Operator di menu Identitas Lembaga.'}
                    </Text>
                  </View>
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                disabled={generatingAi}
                onPress={() => setIsModalAiOpen(false)}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: '#4f46e5' }, generatingAi && { opacity: 0.6 }]}
                disabled={generatingAi}
                onPress={handleGenerateAndSaveAiSoal}
              >
                {generatingAi ? (
                  <>
                    <ActivityIndicator size="small" color="#fff" />
                    <Text style={styles.modalSubmitBtnText}>Menyusun Soal...</Text>
                  </>
                ) : (
                  <>
                    <Sparkles size={16} color="#fde047" />
                    <Text style={styles.modalSubmitBtnText}>Generate & Simpan Soal</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Bar Indikator Loading Mengambang di Tengah Layar Saat AI Sedang Men-generate Soal */}
          {generatingAi && (
            <View style={styles.aiFloatingOverlay}>
              <View style={styles.aiFloatingCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                  <View style={styles.aiFloatingSpinnerBox}>
                    <ActivityIndicator size="small" color="#fde047" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <Sparkles size={14} color="#fde047" />
                        <Text style={styles.aiFloatingTitle}>AI Sedang Menyusun Soal...</Text>
                      </View>
                      <View style={styles.aiFloatingPercentBadge}>
                        <Text style={styles.aiFloatingPercentText}>
                          {aiProgress.total > 0
                            ? `${Math.max(5, Math.round((aiProgress.completed / aiProgress.total) * 100))}%`
                            : '15%'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.aiFloatingText}>
                      {aiProgress.stageText || 'Menyusun butir soal & ilustrasi dari Tujuan Pembelajaran...'}
                    </Text>
                  </View>
                </View>

                <View style={styles.aiProgressBarTrack}>
                  <View
                    style={[
                      styles.aiProgressBarFill,
                      {
                        width: `${
                          aiProgress.total > 0
                            ? Math.max(10, Math.round((aiProgress.completed / aiProgress.total) * 100))
                            : 18
                        }%`,
                      },
                    ]}
                  />
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
                  <Text style={styles.aiFloatingSubText}>
                    {aiProgress.totalBatches > 0
                      ? `Gelombang ${aiProgress.batchIndex}/${aiProgress.totalBatches}`
                      : 'Memproses Tujuan Pembelajaran'}
                  </Text>
                  <Text style={styles.aiFloatingSubText}>
                    {aiProgress.total > 0
                      ? `${aiProgress.completed} dari ${aiProgress.total} butir soal`
                      : 'Mohon tunggu sebentar...'}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>

      <CbtKisiKisiModal
        visible={isKisiKisiModalOpen}
        onClose={() => setIsKisiKisiModalOpen(false)}
        bank={activeBank}
        initialSoalList={soalList}
        canEdit={canCrud}
        onSaved={(updatedBank) => {
          setBankList((prev) =>
            prev.map((b) => (Number(b.id) === Number(updatedBank.id) ? { ...b, ...updatedBank } : b))
          );
        }}
      />

      {/* Bottom Sheet Cetak PDF Butir Soal (Terpisah dari Kartu Paket Soal) */}
      <Modal
        visible={isPrintSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !printingPdf && setIsPrintSheetOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' }}>
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              paddingHorizontal: 16,
              paddingTop: 16,
              paddingBottom: Math.max(insets.bottom, 16),
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingBottom: 12,
                marginBottom: 12,
                borderBottomWidth: 1,
                borderBottomColor: '#F1F5F9',
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#1E257F' }}>
                Cetak Butir Soal ({activeBank?.kode_bank || '-'})
              </Text>
              <TouchableOpacity
                disabled={printingPdf}
                onPress={() => setIsPrintSheetOpen(false)}
                hitSlop={8}
              >
                <X size={20} color="#334155" />
              </TouchableOpacity>
            </View>

            <View style={{ gap: 8, marginBottom: 14 }}>
              {[
                {
                  id: 'soal' as PaketPrintMode,
                  title: 'Naskah Soal Saja (Tanpa Kunci)',
                  desc: 'Mencetak seluruh butir soal PG, Jawaban Singkat, & Esai',
                },
                {
                  id: 'both' as PaketPrintMode,
                  title: 'Naskah Soal + Kunci Jawaban Terpisah',
                  desc: 'Kunci jawaban & rubrik dicetak di halaman baru tersendiri',
                },
                {
                  id: 'kunci' as PaketPrintMode,
                  title: 'Kunci Jawaban & Rubrik Saja',
                  desc: 'Hanya mencetak kunci PG, jawaban singkat, & rubrik esai',
                },
              ].map((opt) => {
                const active = printMode === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    activeOpacity={0.8}
                    disabled={printingPdf}
                    onPress={() => setPrintMode(opt.id)}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      borderWidth: 1.5,
                      borderColor: active ? '#1E257F' : '#E2E8F0',
                      backgroundColor: active ? '#ECEEFF' : '#F8F9FA',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: active ? '#1E257F' : '#1A1818' }}>
                      {opt.title}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>{opt.desc}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                disabled={printingPdf || soalList.length === 0}
                onPress={() => handleExecutePrintButir('share')}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 12,
                  backgroundColor: '#ECEEFF',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  opacity: printingPdf || soalList.length === 0 ? 0.5 : 1,
                }}
              >
                {printingPdf ? (
                  <ActivityIndicator color="#1E257F" />
                ) : (
                  <>
                    <Share2 size={15} color="#1E257F" />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#1E257F' }}>Bagikan PDF</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                disabled={printingPdf || soalList.length === 0}
                onPress={() => handleExecutePrintButir('print')}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 12,
                  backgroundColor: '#1E257F',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  opacity: printingPdf || soalList.length === 0 ? 0.5 : 1,
                }}
              >
                {printingPdf ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <>
                    <Printer size={15} color="#FFF" />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFF' }}>Cetak / PDF</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    paddingTop: Platform.OS === 'ios' ? 52 : 44,
    paddingBottom: 20,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 2,
  },
  headerBottomRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerAddBankBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  headerAddBankBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
  },
  bankChipsContainer: {
    backgroundColor: '#fff',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  bankChipsScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  bankChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
  },
  bankChipActive: {
    backgroundColor: '#1E257F',
  },
  bankChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  bankChipTextActive: {
    color: '#fff',
  },
  emptyBankText: {
    fontSize: 12,
    color: '#94a3b8',
    fontStyle: 'italic',
  },
  bankInfoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  bankInfoTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  bankInfoMeta: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  bankBadge: {
    backgroundColor: '#ede9fe',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  bankBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E257F',
  },
  addSoalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1E257F',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  addSoalBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
  },
  emptyBankBanner: {
    padding: 16,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
  },
  emptyBankBannerText: {
    fontSize: 13,
    color: '#1e40af',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
    color: '#64748b',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    marginTop: 30,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e293b',
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  emptyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 16,
  },
  emptyAddBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  soalCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  soalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  numBadge: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  numBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#fff',
  },
  typeBadge: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  bobotText: {
    fontSize: 12,
    color: '#64748b',
  },
  soalActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
  },
  actionIconBtn: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  pertanyaanText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#1e293b',
    lineHeight: 21,
    marginBottom: 12,
  },
  opsiList: {
    gap: 8,
  },
  opsiItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  opsiItemCorrect: {
    backgroundColor: '#f0fdf4',
    borderColor: '#86efac',
  },
  opsiKey: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  opsiKeyCorrect: {
    backgroundColor: '#16a34a',
  },
  opsiKeyText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  opsiKeyTextCorrect: {
    color: '#fff',
  },
  opsiVal: {
    flex: 1,
    fontSize: 13,
    color: '#334155',
  },
  opsiValCorrect: {
    color: '#166534',
    fontWeight: '600',
  },
  kunciBox: {
    backgroundColor: '#eff6ff',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  kunciLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1e40af',
    marginBottom: 2,
  },
  kunciVal: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1d4ed8',
  },
  rubrikBox: {
    backgroundColor: '#f5f3ff',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#ddd6fe',
  },
  rubrikLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6d28d9',
  },
  rubrikVal: {
    fontSize: 13,
    color: '#4c1d95',
    lineHeight: 18,
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    paddingBottom: Platform.OS === 'ios' ? 28 : 22,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalBody: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  inputHint: {
    fontSize: 11,
    color: '#64748b',
    marginBottom: 8,
  },
  textInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0f172a',
  },
  textInputCorrect: {
    borderColor: '#16a34a',
    backgroundColor: '#f0fdf4',
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
    marginBottom: 12,
  },
  typeSelectorRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  typeSelectBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  typeSelectBtnActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  typeSelectBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  typeSelectBtnTextActive: {
    color: '#fff',
    fontWeight: '700',
  },
  opsiInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  kunciSelectBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  kunciSelectBtnActive: {
    backgroundColor: '#16a34a',
    borderColor: '#16a34a',
  },
  kunciSelectBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  kunciSelectBtnTextActive: {
    color: '#fff',
  },
  mapelSelectChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 14,
  },
  mapelChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  mapelChipActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  mapelChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  mapelChipTextActive: {
    color: '#fff',
    fontWeight: '700',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 34 : 36,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    backgroundColor: '#fff',
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
  },
  modalCancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b',
  },
  modalSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#1E257F',
  },
  modalSubmitBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },

  // ========================================================
  // Bank Card Container & Action Buttons (Persis Web App)
  // ========================================================
  bankCardContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#dbeafe',
    padding: 16,
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  bankBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  badgeKode: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeKodeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
  badgeKelas: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeKelasText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
  },
  badgeMapel: {
    backgroundColor: '#f3e8ff',
    borderColor: '#e9d5ff',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeMapelText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6b21a8',
  },
  badgeSoalCount: {
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeSoalCountText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1E257F',
  },
  bankCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 2,
  },
  bankCardDesc: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#64748b',
    marginTop: 4,
  },
  bankConfigBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  configBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  configBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  configBadgeGreen: {
    backgroundColor: '#dcfce7',
  },
  configBadgeTextGreen: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
  },
  configBadgeGray: {
    backgroundColor: '#f1f5f9',
  },
  configBadgeTextGray: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
  },
  configBadgeBlue: {
    backgroundColor: '#dbeafe',
  },
  configBadgeTextBlue: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1e40af',
  },
  bankCardDivider: {
    height: 1,
    backgroundColor: '#e2e8f0',
    marginVertical: 12,
  },
  bankActionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bankActionsLeft: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  bankActionsRight: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  actionBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnOutlineText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E257F',
  },
  actionBtnDanger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fecaca',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnDangerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#dc2626',
  },
  actionBtnEmerald: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnEmeraldText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  actionBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1E257F',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  actionBtnPrimaryText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
  // Icon-only Action Button Styles
  actionIconBtnOutline: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 9,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 1,
    elevation: 1,
  },
  actionIconBtnDanger: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 9,
    shadowColor: '#dc2626',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 1,
    elevation: 1,
  },
  actionIconBtnEmerald: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 9,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 1,
    elevation: 1,
  },
  actionIconBtnPrimary: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    backgroundColor: '#1E257F',
    borderRadius: 9,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },

  // ========================================================
  // Filter Tabs
  // ========================================================
  filterTabsContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingVertical: 6,
  },
  filterTabsScroll: {
    paddingHorizontal: 8,
    gap: 6,
  },
  filterTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
  },
  filterTabActiveAll: {
    backgroundColor: '#1E257F',
  },
  filterTabActivePg: {
    backgroundColor: '#2563eb',
  },
  filterTabActiveIsian: {
    backgroundColor: '#d97706',
  },
  filterTabActiveEsai: {
    backgroundColor: '#7c3aed',
  },
  filterTabText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  filterTabTextActive: {
    color: '#ffffff',
  },
  filterTabCountBadge: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
  },
  filterTabCountBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  filterTabCountText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#475569',
  },
  filterTabCountTextActive: {
    color: '#ffffff',
  },

  // ========================================================
  // Pengaturan Soal Modal Styles
  // ========================================================
  pengaturanBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
  },
  pengaturanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  pengaturanLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
  },
  pengaturanHint: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  pengaturanDivider: {
    height: 1,
    backgroundColor: '#e2e8f0',
    marginVertical: 6,
  },
  skemaCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
  },
  skemaCardActive: {
    borderColor: '#1E257F',
    backgroundColor: '#f5f7ff',
  },
  skemaTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  skemaTitleActive: {
    color: '#1E257F',
  },
  skemaDesc: {
    fontSize: 11,
    color: '#64748b',
    lineHeight: 15,
  },
  radioCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleActive: {
    borderColor: '#1E257F',
  },
  radioInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#1E257F',
  },
  bobotSummaryCard: {
    backgroundColor: '#ffffff',
    marginHorizontal: 0,
    marginTop: 0,
    marginBottom: 2,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  bobotSummaryTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  syncBobotBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#eef2ff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  syncBobotBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1E257F',
  },
  bobotBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  bobotPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  bobotPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  // Live Preview Matematika Soal & Opsi Styles
  mathPreviewCard: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
    gap: 6,
  },
  mathPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mathPreviewTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#312e81',
  },
  mathPreviewBadge: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  mathPreviewBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#4f46e5',
  },
  mathPreviewBody: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e0e7ff',
    padding: 10,
    minHeight: 42,
    justifyContent: 'center',
  },
  mathPreviewText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
  },
  mathPreviewPlaceholder: {
    fontSize: 11,
    fontStyle: 'italic',
    color: '#94a3b8',
  },
  opsiMathPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 46,
    marginTop: 2,
    backgroundColor: '#eef2ff',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  opsiMathPreviewBadge: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  opsiMathPreviewBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#4338ca',
  },
  opsiMathPreviewText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1e1b4b',
  },
  isianMathPreviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    backgroundColor: '#fef3c7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fcd34d',
  },
  isianMathPreviewLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#d97706',
  },
  isianMathPreviewText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#78350f',
  },
  rubrikMathPreviewBox: {
    marginTop: 6,
    backgroundColor: '#faf5ff',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e9d5ff',
    gap: 4,
  },
  rubrikMathPreviewLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#7e22ce',
  },
  rubrikMathPreviewText: {
    fontSize: 12,
    color: '#581c87',
  },
  actionBtnAi: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 36,
    backgroundColor: '#6d28d9',
    paddingHorizontal: 10,
    borderRadius: 9,
    shadowColor: '#6d28d9',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  actionBtnAiText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
  aiModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  aiModalIconBox: {
    padding: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  aiModalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#ffffff',
  },
  aiModalSubtitle: {
    fontSize: 11,
    color: '#e0e7ff',
    marginTop: 2,
  },
  aiModalCloseBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  aiSectionCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 12,
  },
  aiSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1e293b',
  },
  aiTpCountBadge: {
    backgroundColor: '#e0e7ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  aiTpCountBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#3730a3',
  },
  aiFilterChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  aiFilterChipActive: {
    backgroundColor: '#4f46e5',
    borderColor: '#4f46e5',
  },
  aiFilterChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
  },
  aiFilterChipTextActive: {
    color: '#ffffff',
  },
  aiEmptyTpBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  aiEmptyTpTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400e',
    marginBottom: 4,
  },
  aiEmptyTpDesc: {
    fontSize: 11,
    color: '#b45309',
    lineHeight: 16,
  },
  aiTpRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 10,
  },
  aiTpRowActive: {
    backgroundColor: '#eef2ff',
    borderColor: '#818cf8',
  },
  aiTpText: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 17,
  },
  aiTpTextActive: {
    color: '#1e1b4b',
    fontWeight: '600',
  },
  aiTpMetaText: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 3,
    fontWeight: '600',
  },
  aiQuickTpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  aiQuickTpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#4f46e5',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  aiQuickTpBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ffffff',
  },
  aiTotalBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  aiTotalBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  aiCountBox: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  aiCountLabel: {
    fontSize: 10,
    fontWeight: '800',
    marginBottom: 4,
  },
  aiCountInput: {
    width: '100%',
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingVertical: 4,
  },
  aiCountSub: {
    fontSize: 9,
    color: '#94a3b8',
    marginTop: 3,
  },
  aiPresetBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  aiPresetBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#4338ca',
  },
  aiLevelBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  aiLevelBtnActive: {
    backgroundColor: '#eef2ff',
    borderColor: '#6366f1',
  },
  aiLevelBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  aiLevelBtnTextActive: {
    color: '#312e81',
    fontWeight: '800',
  },
  aiApiKeyBox: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 10,
    padding: 10,
    marginTop: 4,
  },
  aiProgressBox: {
    backgroundColor: '#1e1b4b',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  aiFloatingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    zIndex: 999,
  },
  aiFloatingCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#1e1b4b',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.35)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 16,
  },
  aiFloatingSpinnerBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(99, 102, 241, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiFloatingTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#ffffff',
  },
  aiFloatingPercentBadge: {
    backgroundColor: 'rgba(253, 224, 71, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(253, 224, 71, 0.45)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  aiFloatingPercentText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#fde047',
  },
  aiFloatingText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#c7d2fe',
    marginTop: 4,
    lineHeight: 16,
  },
  aiFloatingSubText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#a5b4fc',
  },
  aiProgressText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ffffff',
    flex: 1,
  },
  aiProgressBarTrack: {
    height: 9,
    backgroundColor: '#0f172a',
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#312e81',
  },
  aiProgressBarFill: {
    height: '100%',
    backgroundColor: '#fde047',
    borderRadius: 6,
  },
  // Zona 1: Aksi Khusus Level Paket Soal (3 tombol berlabel)
  paketActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  paketActionBtnBlue: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  paketActionBtnBlueText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E257F',
  },
  paketActionBtnNeutral: {
    flex: 0.85,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  paketActionBtnNeutralText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  paketActionBtnDanger: {
    flex: 1.1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  paketActionBtnDangerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#dc2626',
  },
  // Zona 2: Bar Aksi Massal Butir Soal (Templat, Impor, Generate AI)
  butirActionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  butirActionBtnNeutral: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  butirActionBtnNeutralText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  butirActionBtnEmerald: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  butirActionBtnEmeraldText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#059669',
  },
  butirActionBtnAi: {
    flex: 1.25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#5b21b6',
  },
  butirActionBtnAiText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ffffff',
  },
  // Zona 2: Bar Tombol Seimbangkan Bobot & Hapus Semua (50%:50%)
  bobotActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  bobotActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  bobotActionBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  // FAB Mengambang Tambah Butir Soal
  fabAddSoal: {
    position: 'absolute',
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1E257F',
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 30,
    elevation: 8,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
  },
  fabAddSoalText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#ffffff',
  },
  // Info Periode & Judul Otomatis pada Modal Paket Soal
  autoPeriodBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
    marginBottom: 4,
  },
  autoPeriodBannerText: {
    flex: 1,
    fontSize: 11,
    color: '#1E257F',
  },
  autoTitleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    marginBottom: 6,
  },
  autoBadgePill: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  autoBadgePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1E257F',
  },
  autoSyncTitleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  autoSyncTitleBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1E257F',
  },
  autoTitleHelperText: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 4,
    marginBottom: 4,
  },
  badgePeriode: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgePeriodeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#92400e',
  },
  // Kelompok Jenis Soal (Bagian A/B/C)
  sectionGroupWrap: {
    marginBottom: 14,
  },
  sectionGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  sectionCodePill: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  sectionCodePillText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.4,
  },
  sectionGroupTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  sectionGroupSubtitle: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  sectionQuickAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  sectionQuickAddBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
});
