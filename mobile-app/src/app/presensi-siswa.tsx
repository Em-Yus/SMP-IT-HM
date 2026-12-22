import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  DeviceEventEmitter,
  ToastAndroid,
  Modal,
  RefreshControl,
  StatusBar,
  KeyboardAvoidingView,
  Animated,
} from 'react-native';
import { supabase } from '../../services/supabaseClient';
import { CameraView, useCameraPermissions } from 'expo-camera';
import CryptoJS from 'crypto-js';
import * as Animatable from 'react-native-animatable';
import {
  Clock,
  Search,
  QrCode,
  CheckCircle,
  AlertCircle,
  Calendar,
  FileText,
  ChevronLeft,
  ChevronRight,
  XCircle,
  PieChart,
  Settings,
  AlertTriangle,
  Send,
  Printer,
  CalendarDays,
  CalendarOff,
  Eye,
  X,
  ShieldAlert,
  SwitchCamera,
  RefreshCw,
  Edit3,
  RotateCcw,
  FileSpreadsheet,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CustomDatePicker from '../components/CustomDatePicker';
import { Picker } from '@react-native-picker/picker';
import DateTimePicker from '@react-native-community/datetimepicker';
import { getLocalDate } from '../utils/dateUtils';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { exportRekapPresensiSiswaMobile } from '../utils/presensiSiswaExcel';
import {
  DEFAULT_PENGATURAN_HARI_PRESENSI,
  fetchPengaturanHariPresensi,
  checkHariLibur,
  getJamPulangEfektif,
  PengaturanHariPresensi,
} from '../utils/presensiHariHelper';

const BULAN_NAMA_LIST = [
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

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  leading: { xs: 16, sm: 21, base: 26, md: 26, lg: 34 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

const MANUAL_STATUS_LIST = ['Sakit', 'Izin', 'Dispensasi', 'Alfa', 'Bolos'] as const;

const MAIN_TABS = [
  { id: 'scan', label: 'Scan QR', Icon: QrCode },
  { id: 'manual', label: 'Manual', Icon: Edit3 },
  { id: 'rekap', label: 'Rekap', Icon: FileText },
  { id: 'peringatan', label: 'Peringatan', Icon: ShieldAlert },
] as const;

const REKAP_MODES = [
  { id: 'harian', label: 'Harian' },
  { id: 'mingguan', label: 'Mingguan' },
  { id: 'bulanan', label: 'Bulanan' },
  { id: 'semester', label: 'Semester' },
] as const;

const PERINGATAN_MODES = [
  { id: 'semua', label: 'Semua' },
  { id: '7_hari', label: '7 Hari (≥3x)' },
  { id: 'mingguan', label: 'Mingguan (≥3x)' },
  { id: '30_hari', label: '30 Hari (≥6x)' },
  { id: 'bulanan', label: 'Bulanan (≥6x)' },
] as const;

type RekapBucket = 'Hadir' | 'Dispensasi' | 'Terlambat' | 'Sakit' | 'Izin' | 'Bolos' | 'Alfa';

const STATUS_OPTIONS_7: RekapBucket[] = [
  'Hadir',
  'Dispensasi',
  'Terlambat',
  'Sakit',
  'Izin',
  'Bolos',
  'Alfa',
];

const REKAP_THEME_MAP: Record<RekapBucket, { bg: string; text: string; border: string }> = {
  Dispensasi: { bg: '#ECEEFF', text: '#1E257F', border: '#C7D2FE' },
  Hadir: { bg: '#ECFDF5', text: '#047857', border: '#A7F3D0' },
  Terlambat: { bg: '#FFFBEB', text: '#92400E', border: '#FDE68A' },
  Sakit: { bg: '#FFFBEB', text: '#92400E', border: '#FDE68A' },
  Izin: { bg: '#ECEEFF', text: '#1E257F', border: '#C7D2FE' },
  Bolos: { bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA' },
  Alfa: { bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA' },
};

const SCAN_RESULT_THEME = {
  success: { border: '#059669', title: '#047857', iconColor: '#059669', Icon: CheckCircle },
  warning: { border: '#D97706', title: '#92400E', iconColor: '#D97706', Icon: AlertTriangle },
  info: { border: '#1E257F', title: '#1E257F', iconColor: '#1E257F', Icon: AlertCircle },
  error: { border: '#DC2626', title: '#B91C1C', iconColor: '#DC2626', Icon: XCircle },
} as const;

function classifyRekapBucket(status?: string): RekapBucket {
  const st = (status || '').toLowerCase();
  if (st.includes('dispensasi')) return 'Dispensasi';
  if (st.includes('terlambat')) return 'Terlambat';
  if (st.includes('hadir')) return 'Hadir';
  if (st.includes('sakit')) return 'Sakit';
  if (st.includes('izin')) return 'Izin';
  if (st.includes('bolos')) return 'Bolos';
  return 'Alfa';
}

const getRekapStatusTheme = (status?: string) => REKAP_THEME_MAP[classifyRekapBucket(status)];

async function fetchAllPresensiRange({
  startDate,
  endDate,
  selectCols = '*',
  statuses = null,
  nipds = null,
}: {
  startDate: string;
  endDate: string;
  selectCols?: string;
  statuses?: string[] | null;
  nipds?: string[] | null;
}): Promise<any[]> {
  const PAGE_SIZE = 1000;
  const allRows: any[] = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from('presensi_siswa')
      .select(selectCols)
      .gte('tanggal', startDate)
      .lte('tanggal', endDate)
      .order('tanggal', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (statuses && statuses.length > 0) query = query.in('status', statuses);
    if (nipds && nipds.length > 0 && nipds.length <= 200) query = query.in('nipd', nipds);

    const { data, error } = await query;
    if (error) throw error;

    const chunk = data || [];
    allRows.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return allRows;
}

export default function PresensiSiswa() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
  const insets = useSafeAreaInsets();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;

  const [currentTab, setCurrentTab] = useState<'scan' | 'manual' | 'rekap' | 'peringatan'>('scan');
  const [tanggal, setTanggal] = useState(getLocalDate());

  // Camera & Scan
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [scanResult, setScanResult] = useState<{
    id?: number;
    type: 'success' | 'warning' | 'info' | 'error';
    title: string;
    nama?: string;
    kelas?: string;
    waktu?: string;
    status?: string;
    message: string;
  } | null>(null);

  // Settings Kedisiplinan & Master Jam Global
  const [jamMasuk, setJamMasuk] = useState('07:00');
  const [baseJamPulang, setBaseJamPulang] = useState('13:00');
  const [jamPulang, setJamPulang] = useState('13:00');
  const [namaOpsi, setNamaOpsi] = useState('Reguler');
  const [pengaturanHari, setPengaturanHari] = useState<PengaturanHariPresensi>(
    DEFAULT_PENGATURAN_HARI_PRESENSI
  );
  const [isPengaturanHariLoaded, setIsPengaturanHariLoaded] = useState(false);

  const holidayInfo = useMemo(
    () => checkHariLibur(tanggal, pengaturanHari),
    [tanggal, pengaturanHari]
  );

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonAnim, { toValue: 1, duration: 750, useNativeDriver: true }),
        Animated.timing(skeletonAnim, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [skeletonAnim]);

  const fetchActiveMasterJam = async () => {
    try {
      const [jamRes, hariRes] = await Promise.all([
        supabase
          .from('master_jam_presensi')
          .select('jam_masuk, jam_pulang, tipe_hari')
          .eq('is_active', true)
          .maybeSingle(),
        fetchPengaturanHariPresensi(supabase),
      ]);
      const loadedHari = hariRes.data;
      setPengaturanHari(loadedHari);

      const data = jamRes.data;
      if (data) {
        if (data.jam_masuk) setJamMasuk(data.jam_masuk.substring(0, 5));
        const basePulang = data.jam_pulang ? data.jam_pulang.substring(0, 5) : '13:00';
        setBaseJamPulang(basePulang);
        setJamPulang(getJamPulangEfektif(tanggal, basePulang, loadedHari));
        if (data.tipe_hari) setNamaOpsi(data.tipe_hari);
      } else {
        setJamPulang(getJamPulangEfektif(tanggal, '13:00', loadedHari));
      }
    } catch (err) {
      console.log('Error loading active master jam presensi:', err);
    } finally {
      setIsPengaturanHariLoaded(true);
    }
  };

  useEffect(() => {
    fetchActiveMasterJam();
    const settingsListener = DeviceEventEmitter.addListener('presensiSettingsUpdated', () => {
      fetchActiveMasterJam();
    });
    return () => settingsListener.remove();
  }, []);

  useEffect(() => {
    setJamPulang(getJamPulangEfektif(tanggal, baseJamPulang, pengaturanHari));
  }, [tanggal, baseJamPulang, pengaturanHari]);

  // Manual Mode
  const [siswaList, setSiswaList] = useState<any[]>([]);
  const [availableKelas, setAvailableKelas] = useState<string[]>([]);
  const [manualKelas, setManualKelas] = useState('');
  const [isManualLoading, setIsManualLoading] = useState(false);
  const [hasLoadedManual, setHasLoadedManual] = useState(false);
  const [selectedSiswaIds, setSelectedSiswaIds] = useState<string[]>([]);
  const [manualStatus, setManualStatus] = useState('Sakit');
  const [manualAlasan, setManualAlasan] = useState('');
  const [showManualDatePicker, setShowManualDatePicker] = useState(false);

  const nowMonth = new Date().getMonth() + 1;
  const nowYear = new Date().getFullYear();
  const yearOptions = useMemo(() => Array.from({ length: 5 }, (_, i) => nowYear - i), [nowYear]);

  // Rekap Advanced Filter State
  const [rekapFilterMode, setRekapFilterMode] = useState<
    'harian' | 'mingguan' | 'bulanan' | 'semester'
  >('harian');
  const [rekapTanggal, setRekapTanggal] = useState(getLocalDate());
  const [rekapWeekOffset, setRekapWeekOffset] = useState(0);
  const [rekapBulan, setRekapBulan] = useState(nowMonth);
  const [rekapTahun, setRekapTahun] = useState(nowYear);
  const [rekapSemester, setRekapSemester] = useState<'ganjil' | 'genap'>(
    nowMonth >= 7 ? 'ganjil' : 'genap'
  );
  const [rekapTahunSemester, setRekapTahunSemester] = useState(nowYear);
  const [rekapFilterKelas, setRekapFilterKelas] = useState('Semua');
  const [rekapFilterStatus, setRekapFilterStatus] = useState('Semua');
  const [rekapSearch, setRekapSearch] = useState('');
  const [availableRekapKelas, setAvailableRekapKelas] = useState<string[]>([]);
  const [rekapData, setRekapData] = useState<any[]>([]);
  const [visibleRekapLimit, setVisibleRekapLimit] = useState(60);
  const [isRekapLoading, setIsRekapLoading] = useState(false);
  const [hasLoadedRekap, setHasLoadedRekap] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  // Peringatan Mode State
  const [peringatanFilterMode, setPeringatanFilterMode] = useState<
    'semua' | '7_hari' | 'mingguan' | '30_hari' | 'bulanan'
  >('semua');
  const [peringatanWeekOffset, setPeringatanWeekOffset] = useState(0);
  const [peringatanBulan, setPeringatanBulan] = useState(new Date().getMonth() + 1);
  const [peringatanTahun, setPeringatanTahun] = useState(new Date().getFullYear());
  const [peringatanFilterKelas, setPeringatanFilterKelas] = useState('Semua');
  const [peringatanSearch, setPeringatanSearch] = useState('');
  const [peringatanData, setPeringatanData] = useState<any[]>([]);
  const [isPeringatanLoading, setIsPeringatanLoading] = useState(false);
  const [hasLoadedPeringatan, setHasLoadedPeringatan] = useState(false);
  const [warningSummary, setWarningSummary] = useState({
    totalSiswa: 0,
    count7Days: 0,
    count30Days: 0,
    mingguanCount: 0,
    bulananCount: 0,
    totalKasus: 0,
  });
  const [selectedViolator, setSelectedViolator] = useState<any | null>(null);

  // Identitas Lembaga & Kepala Sekolah dari Database
  const [dataLembaga, setDataLembaga] = useState<any>({
    nama_lembaga: 'SMP IT Hidayatul Mubtadi-ien',
    nama_yayasan: 'Yayasan Hidayatul Mubtadi-ien',
    npsn: '70004822',
    akreditasi: 'C',
    alamat: 'Dusun Sukaseneng RT 025 RW 010 Desa Compreng Kec. Compreng Kab. Subang',
    kode_pos: '41258',
    telepon: '',
    email: '',
    website: '',
    logo_url: '',
    kepala_sekolah: 'Abdul Manaf, S.Pd',
    nip_kepsek: '-',
  });
  const [dataKepsek, setDataKepsek] = useState({
    nama: 'Abdul Manaf, S.Pd',
    nip: '',
    nuptk: '',
    niy: '',
    nipLabel: '',
  });

  const fetchLembagaAndKepsek = async () => {
    try {
      const { data: lemb } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
      if (lemb) {
        setDataLembaga(lemb);
      }

      let kepsekGuru: any = null;
      try {
        const { data: jg } = await supabase
          .from('jabatan_guru')
          .select('guru_id, jabatan_utama')
          .ilike('jabatan_utama', '%kepala sekolah%')
          .limit(1)
          .maybeSingle();

        if (jg?.guru_id) {
          const { data: g } = await supabase
            .from('data_guru')
            .select('id, nama, nip, nuptk, niy, no_wa')
            .eq('id', jg.guru_id)
            .maybeSingle();
          if (g) kepsekGuru = g;
        }
      } catch (e) {
        console.warn('Gagal fetch jabatan_guru:', e);
      }

      if (!kepsekGuru && lemb?.kepala_sekolah) {
        const cleanName = lemb.kepala_sekolah.split(',')[0].trim();
        const { data: g } = await supabase
          .from('data_guru')
          .select('id, nama, nip, nuptk, niy, no_wa')
          .ilike('nama', `%${cleanName}%`)
          .limit(1)
          .maybeSingle();
        if (g) kepsekGuru = g;
      }

      if (kepsekGuru) {
        let nipLabel = '';
        if (kepsekGuru.nip && kepsekGuru.nip !== '-') nipLabel = `NIP. ${kepsekGuru.nip}`;
        else if (kepsekGuru.niy && kepsekGuru.niy !== '-') nipLabel = `NIY. ${kepsekGuru.niy}`;
        else if (kepsekGuru.nuptk && kepsekGuru.nuptk !== '-')
          nipLabel = `NUPTK. ${kepsekGuru.nuptk}`;

        setDataKepsek({
          nama: kepsekGuru.nama || lemb?.kepala_sekolah || 'Abdul Manaf, S.Pd',
          nip: kepsekGuru.nip || '',
          nuptk: kepsekGuru.nuptk || '',
          niy: kepsekGuru.niy || '',
          nipLabel,
        });
      } else if (lemb?.kepala_sekolah) {
        setDataKepsek({
          nama: lemb.kepala_sekolah,
          nip: lemb.nip_kepsek && lemb.nip_kepsek !== '-' ? lemb.nip_kepsek : '',
          nuptk: '',
          niy: '',
          nipLabel:
            lemb.nip_kepsek && lemb.nip_kepsek !== '-' ? `NIP. ${lemb.nip_kepsek}` : '',
        });
      }
    } catch (err) {
      console.error('Error fetching data lembaga/kepsek:', err);
    }
  };

  const getWeekRangeByOffset = (offset = 0) => {
    const today = new Date();
    const dayOfWeek = today.getDay() || 7;
    const monday = new Date(today);
    monday.setDate(today.getDate() - dayOfWeek + 1 + offset * 7);
    const saturday = new Date(monday);
    saturday.setDate(monday.getDate() + 5);

    const startStr = getLocalDate(monday);
    const endStr = getLocalDate(saturday);
    return { monday, saturday, startStr, endStr };
  };

  const formatWeekRangeLabel = (arg1: any, arg2?: any) => {
    let monday: Date;
    let saturday: Date;
    if (typeof arg1 === 'number') {
      const range = getWeekRangeByOffset(arg1);
      monday = range.monday;
      saturday = range.saturday;
    } else {
      monday = arg1;
      saturday = arg2;
    }
    if (!monday || !saturday) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${monday.getDate()} ${months[monday.getMonth()]} - ${saturday.getDate()} ${
      months[saturday.getMonth()]
    } ${saturday.getFullYear()}`;
  };

  const SECRET_KEY = process.env.EXPO_PUBLIC_KARTU_SISWA_SECRET || 'KARTU_SISWA_SECRET';
  const FONNTE_TOKEN = process.env.EXPO_PUBLIC_FONNTE_TOKEN || '';

  useEffect(() => {
    if (currentTab === 'manual') fetchSiswaData();
    else if (currentTab === 'rekap') fetchRekapData();
    else if (currentTab === 'peringatan') fetchPeringatanData();
  }, [
    currentTab,
    tanggal,
    rekapFilterMode,
    rekapTanggal,
    rekapWeekOffset,
    rekapBulan,
    rekapTahun,
    rekapSemester,
    rekapTahunSemester,
    peringatanFilterMode,
    peringatanWeekOffset,
    peringatanBulan,
    peringatanTahun,
  ]);

  useEffect(() => {
    setVisibleRekapLimit(60);
  }, [
    rekapFilterMode,
    rekapTanggal,
    rekapWeekOffset,
    rekapBulan,
    rekapTahun,
    rekapSemester,
    rekapTahunSemester,
    rekapFilterKelas,
    rekapFilterStatus,
    rekapSearch,
  ]);

  useEffect(() => {
    fetchPeringatanData();
    fetchLembagaAndKepsek();
    (async () => {
      try {
        const { data: kelasRows } = await supabase
          .from('data_kelas')
          .select('nama_kelas')
          .order('nama_kelas');
        if (kelasRows && kelasRows.length > 0) {
          setAvailableRekapKelas(kelasRows.map((k: any) => String(k.nama_kelas)).filter(Boolean));
          return;
        }
        const { data: siswaRows } = await supabase
          .from('data_siswa')
          .select('kelas')
          .ilike('status_keaktifan', 'aktif');
        if (siswaRows) {
          setAvailableRekapKelas(
            [...new Set(siswaRows.map((s: any) => String(s.kelas)).filter(Boolean))].sort()
          );
        }
      } catch (e) {
        console.warn('Gagal memuat daftar kelas awal:', e);
      }
    })();
  }, []);

  useEffect(() => {
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchActiveMasterJam();
      if (currentTab === 'manual') fetchSiswaData();
      else if (currentTab === 'rekap') fetchRekapData();
      else if (currentTab === 'peringatan') fetchPeringatanData();
    });
    return () => listener.remove();
  }, [
    currentTab,
    tanggal,
    rekapFilterMode,
    rekapTanggal,
    rekapWeekOffset,
    rekapBulan,
    rekapTahun,
    rekapSemester,
    rekapTahunSemester,
    peringatanFilterMode,
    peringatanWeekOffset,
    peringatanBulan,
    peringatanTahun,
  ]);

  const timeToMinutes = (timeStr: string) => {
    if (!timeStr) return 0;
    const parts = timeStr.split(':');
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  };

  const getTahunAjaranSemester = () => {
    const d = new Date(`${tanggal}T00:00:00`);
    const m = d.getMonth() + 1;
    const y = d.getFullYear();
    const semester = m >= 7 ? 'Ganjil' : 'Genap';
    const tahun_ajaran = m >= 7 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
    return { tahun_ajaran, semester };
  };

  const sendPushNotification = async (nipd: string, title: string, body: string) => {
    try {
      const { data } = await supabase
        .from('user_push_tokens')
        .select('expo_push_token')
        .eq('nipd', nipd)
        .maybeSingle();
      if (data && data.expo_push_token) {
        await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: data.expo_push_token,
            sound: 'default',
            title,
            body,
            data: { route: '/dashboard' },
          }),
        });
      }
    } catch (e) {
      console.log('Gagal Push Notif:', e);
    }
  };

  // ===============================
  // SCAN LOGIC
  // ===============================
  const toggleCameraFacing = () => {
    setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
    setScanned(false);
    setIsProcessing(false);
  };

  const showScanResult = (result: {
    type: 'success' | 'warning' | 'info' | 'error';
    title: string;
    nama?: string;
    kelas?: string;
    waktu?: string;
    status?: string;
    message: string;
  }) => {
    const scanId = Date.now();
    setScanResult({ ...result, id: scanId });
    setIsProcessing(false);
    setTimeout(() => {
      setScanResult((prev) => (prev?.id === scanId ? null : prev));
      setScanned(false);
    }, 1000);
  };

  const handleBarcodeScanned = async (data: string) => {
    if (scanned || isProcessing) return;
    if (holidayInfo.isLibur) {
      showScanResult({
        type: 'error',
        title: 'HARI LIBUR — DITUTUP',
        message: `Tanggal ${tanggal} tercatat sebagai ${holidayInfo.alasan}. Presensi QR dinonaktifkan.`,
      });
      return;
    }
    setScanned(true);
    setIsProcessing(true);

    let nipd = '';
    try {
      const bytes = CryptoJS.AES.decrypt(data, SECRET_KEY);
      nipd = bytes.toString(CryptoJS.enc.Utf8).trim();
      if (!nipd) throw new Error('Dekripsi kosong');
    } catch {
      showScanResult({
        type: 'error',
        title: 'QR TIDAK VALID',
        message: 'QR Code tidak dikenali atau bukan format resmi aplikasi.',
      });
      return;
    }

    try {
      const { data: dataSiswa, error: errSiswa } = await supabase
        .from('data_siswa')
        .select('nipd, nama, kelas, wa_ortu')
        .eq('nipd', nipd)
        .maybeSingle();

      if (errSiswa || !dataSiswa) {
        showScanResult({
          type: 'error',
          title: 'SISWA TIDAK DITEMUKAN',
          message: `Siswa dengan NIPD ${nipd} tidak ada di database.`,
        });
        return;
      }

      const { data: existingDataList, error: errCheck } = await supabase
        .from('presensi_siswa')
        .select('*')
        .eq('nipd', nipd)
        .eq('tanggal', tanggal)
        .order('created_at', { ascending: false })
        .limit(1);

      if (errCheck) throw errCheck;
      const existingData =
        existingDataList && existingDataList.length > 0 ? existingDataList[0] : null;

      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      const jM = timeToMinutes(jamMasuk);
      const jP = timeToMinutes(jamPulang);

      if (!existingData || ['Alfa', 'Bolos'].includes(existingData.status)) {
        let actStatus = 'Hadir (Blm Pulang)';
        if (timeToMinutes(currentTime) > jM) actStatus = 'Terlambat';

        const { tahun_ajaran, semester } = getTahunAjaranSemester();
        const payload = {
          nipd: dataSiswa.nipd,
          nama: dataSiswa.nama,
          kelas: dataSiswa.kelas,
          tanggal,
          waktu_masuk: currentTime,
          status: actStatus,
          alasan: '-',
          tahun_ajaran,
          semester,
        };

        if (!existingData) {
          const { error: errInsert } = await supabase.from('presensi_siswa').insert(payload);
          if (errInsert) throw errInsert;
        } else {
          const { error: errUpdate } = await supabase
            .from('presensi_siswa')
            .update(payload)
            .eq('id', existingData.id);
          if (errUpdate) throw errUpdate;
        }

        showScanResult({
          type: 'success',
          title: 'TAP MASUK BERHASIL',
          nama: dataSiswa.nama,
          kelas: dataSiswa.kelas,
          waktu: currentTime,
          status: actStatus,
          message: `Berhasil tap masuk pada ${currentTime} WIB`,
        });

        if (Platform.OS === 'android') {
          ToastAndroid.show(`Tap Masuk: ${dataSiswa.nama}`, ToastAndroid.SHORT);
        }
        sendPushNotification(
          dataSiswa.nipd,
          'Tap Masuk Berhasil',
          `Ananda ${dataSiswa.nama} telah melakukan tap masuk pada ${currentTime} dengan status: ${actStatus}.`
        );
      } else {
        if (
          existingData.status.includes('Izin') ||
          existingData.status.includes('Sakit') ||
          existingData.status.includes('Dispensasi')
        ) {
          showScanResult({
            type: 'info',
            title: 'SUDAH DIABSEN',
            nama: dataSiswa.nama,
            kelas: dataSiswa.kelas,
            status: existingData.status,
            message: `Siswa ini sudah diabsen dengan status "${existingData.status}" hari ini.`,
          });
          return;
        }

        if (existingData.waktu_masuk && existingData.waktu_pulang) {
          showScanResult({
            type: 'info',
            title: 'SUDAH TAP PULANG',
            nama: dataSiswa.nama,
            kelas: dataSiswa.kelas,
            waktu: existingData.waktu_pulang,
            status: existingData.status,
            message: `Siswa sudah melakukan Tap Pulang pada ${existingData.waktu_pulang} WIB hari ini.`,
          });
          return;
        }

        if (existingData.waktu_masuk) {
          const diffMins = timeToMinutes(currentTime) - timeToMinutes(existingData.waktu_masuk);
          if (diffMins < 5) {
            showScanResult({
              type: 'warning',
              title: 'TAP TERLALU CEPAT',
              nama: dataSiswa.nama,
              kelas: dataSiswa.kelas,
              message: 'Beri jeda minimal 5 menit dari waktu Tap Masuk sebelumnya.',
            });
            return;
          }

          if (timeToMinutes(currentTime) < timeToMinutes('10:00')) {
            showScanResult({
              type: 'warning',
              title: 'BELUM WAKTUNYA PULANG',
              nama: dataSiswa.nama,
              kelas: dataSiswa.kelas,
              message: `Sudah Tap Masuk pada pukul ${existingData.waktu_masuk}. Saat ini belum waktunya Tap Pulang!`,
            });
            return;
          }

          let actStatus = 'Hadir';
          if (timeToMinutes(existingData.waktu_masuk) > jM) actStatus = 'Terlambat';
          else if (timeToMinutes(currentTime) < jP) actStatus = 'Bolos';

          const { error: errUpdate } = await supabase
            .from('presensi_siswa')
            .update({ waktu_pulang: currentTime, status: actStatus })
            .eq('id', existingData.id);

          if (errUpdate) throw errUpdate;

          showScanResult({
            type: 'success',
            title: 'TAP PULANG BERHASIL',
            nama: dataSiswa.nama,
            kelas: dataSiswa.kelas,
            waktu: currentTime,
            status: actStatus,
            message: `Berhasil tap pulang pada ${currentTime} WIB`,
          });

          if (Platform.OS === 'android') {
            ToastAndroid.show(`Tap Pulang: ${dataSiswa.nama}`, ToastAndroid.SHORT);
          }
          sendPushNotification(
            dataSiswa.nipd,
            'Tap Pulang Berhasil',
            `Ananda ${dataSiswa.nama} telah melakukan tap pulang pada ${currentTime}.`
          );
        }
      }
    } catch (e: any) {
      console.error(e);
      showScanResult({
        type: 'error',
        title: 'GAGAL MEMPROSES',
        message: `Gagal memproses presensi: ${e.message || 'Terjadi kesalahan'}`,
      });
    }
  };

  // ===============================
  // MANUAL LOGIC
  // ===============================
  const fetchSiswaData = async () => {
    setIsManualLoading(true);
    try {
      const { data: dataSiswa, error: errSiswa } = await supabase
        .from('data_siswa')
        .select('id, nipd, nama, kelas, status_keaktifan, wa_ortu')
        .ilike('status_keaktifan', 'aktif')
        .order('nama');
      if (errSiswa) throw errSiswa;

      const { data: dataAbsen, error: errAbsen } = await supabase
        .from('presensi_siswa')
        .select('nipd')
        .eq('tanggal', tanggal);
      if (errAbsen) throw errAbsen;

      const absenNipds = (dataAbsen || []).map((a) => a.nipd);
      const siswaBelumAbsen = (dataSiswa || []).filter((s) => !absenNipds.includes(s.nipd));

      setSiswaList(siswaBelumAbsen);
      const uniqueKelas = [
        ...new Set(siswaBelumAbsen.map((s) => s.kelas).filter(Boolean)),
      ].sort() as string[];
      setAvailableKelas(uniqueKelas);
      if (uniqueKelas.length > 0 && (!manualKelas || !uniqueKelas.includes(manualKelas))) {
        setManualKelas(uniqueKelas[0]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsManualLoading(false);
      setHasLoadedManual(true);
    }
  };

  const submitBulkManual = async () => {
    if (holidayInfo.isLibur) {
      return Alert.alert(
        'Hari Libur — Presensi Ditutup',
        `Tanggal ${tanggal} tercatat sebagai ${holidayInfo.alasan}. Input presensi manual dinonaktifkan.`
      );
    }
    if (selectedSiswaIds.length === 0) {
      return Alert.alert('Perhatian', 'Pilih minimal 1 siswa.');
    }

    setIsProcessing(true);
    try {
      const { tahun_ajaran, semester } = getTahunAjaranSemester();
      const selectedSiswaList = siswaList.filter((s) => selectedSiswaIds.includes(s.nipd));
      const payloadArray = selectedSiswaList.map((siswa) => ({
        nipd: siswa.nipd,
        nama: siswa.nama,
        kelas: siswa.kelas,
        tanggal,
        waktu_masuk: null,
        waktu_pulang: null,
        status: manualStatus,
        alasan: manualAlasan || '-',
        tahun_ajaran,
        semester,
      }));

      const nipdList = payloadArray.map((p) => p.nipd);
      await supabase.from('presensi_siswa').delete().in('nipd', nipdList).eq('tanggal', tanggal);

      const { error } = await supabase.from('presensi_siswa').insert(payloadArray);
      if (error) throw error;

      Alert.alert(
        'Berhasil',
        `Presensi ${manualStatus} untuk ${payloadArray.length} siswa berhasil disimpan.`
      );

      setSelectedSiswaIds([]);
      setManualAlasan('');
      fetchSiswaData();
    } catch (e: any) {
      Alert.alert('Gagal', e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const filteredSiswa = useMemo(
    () => (manualKelas ? siswaList.filter((s) => String(s.kelas) === manualKelas) : []),
    [siswaList, manualKelas]
  );

  // ===============================
  // REKAP LOGIC
  // ===============================
  const getRekapSemesterBounds = () => {
    const isGanjil = rekapSemester === 'ganjil';
    return {
      semLabel: isGanjil ? 'Ganjil' : 'Genap',
      taLabel: isGanjil
        ? `${rekapTahunSemester}/${rekapTahunSemester + 1}`
        : `${rekapTahunSemester - 1}/${rekapTahunSemester}`,
      semStart: isGanjil ? `${rekapTahunSemester}-07-01` : `${rekapTahunSemester}-01-01`,
      semEnd: isGanjil ? `${rekapTahunSemester}-12-31` : `${rekapTahunSemester}-06-30`,
    };
  };

  const evaluateBolosStatus = (records: any[]) => {
    const todayStr = getLocalDate();
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const pulangMinutes = timeToMinutes(jamPulang);

    return (records || []).map((d) => {
      let evalStatus = d.status || '';
      const isHadirOrTerlambat = /hadir|terlambat/i.test(evalStatus);
      if (
        d.waktu_masuk &&
        !d.waktu_pulang &&
        isHadirOrTerlambat &&
        (d.tanggal < todayStr || (d.tanggal === todayStr && currentMinutes > pulangMinutes))
      ) {
        evalStatus = 'Bolos';
      }
      return { ...d, status: evalStatus };
    });
  };

  const fetchRekapData = async () => {
    setIsRekapLoading(true);
    try {
      let startDateStr = '';
      let endDateStr = '';

      if (rekapFilterMode === 'harian') {
        startDateStr = rekapTanggal;
        endDateStr = rekapTanggal;
      } else if (rekapFilterMode === 'mingguan') {
        const { startStr, endStr } = getWeekRangeByOffset(rekapWeekOffset);
        startDateStr = startStr;
        endDateStr = endStr;
      } else if (rekapFilterMode === 'bulanan') {
        const firstDay = new Date(rekapTahun, rekapBulan - 1, 1);
        const lastDay = new Date(rekapTahun, rekapBulan, 0);
        startDateStr = getLocalDate(firstDay);
        endDateStr = getLocalDate(lastDay);
      } else {
        ({ semStart: startDateStr, semEnd: endDateStr } = getRekapSemesterBounds());
      }

      const rawRows = await fetchAllPresensiRange({
        startDate: startDateStr,
        endDate: endDateStr,
      });

      const finalData = evaluateBolosStatus(rawRows);
      setRekapData(finalData);
      const uniqueKelas = [
        ...new Set(finalData.map((d) => String(d.kelas)).filter(Boolean)),
      ].sort() as string[];
      if (uniqueKelas.length > 0) {
        setAvailableRekapKelas((prev) => Array.from(new Set([...prev, ...uniqueKelas])).sort());
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsRekapLoading(false);
      setHasLoadedRekap(true);
    }
  };

  const handleExportRekapExcel = async () => {
    if (isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      let targetMonth = rekapBulan;
      let targetYear = rekapTahun;

      if (rekapFilterMode === 'harian') {
        const d = new Date(`${rekapTanggal}T00:00:00`);
        if (!Number.isNaN(d.getTime())) {
          targetMonth = d.getMonth() + 1;
          targetYear = d.getFullYear();
        }
      } else if (rekapFilterMode === 'mingguan') {
        const { monday } = getWeekRangeByOffset(rekapWeekOffset);
        targetMonth = monday.getMonth() + 1;
        targetYear = monday.getFullYear();
      } else if (rekapFilterMode === 'semester') {
        targetMonth = rekapSemester === 'ganjil' ? 12 : 6;
        targetYear = rekapTahunSemester;
      }

      let siswaQuery = supabase
        .from('data_siswa')
        .select('nipd, nama, kelas, jenis_kelamin')
        .ilike('status_keaktifan', 'aktif')
        .order('kelas')
        .order('nama');
      if (rekapFilterKelas !== 'Semua') {
        siswaQuery = siswaQuery.eq('kelas', rekapFilterKelas);
      }

      const { data: siswaListExport, error: siswaErr } = await siswaQuery;
      if (siswaErr) throw siswaErr;

      if (!siswaListExport || siswaListExport.length === 0) {
        Alert.alert('Informasi', 'Tidak ada data siswa aktif untuk diekspor pada filter ini.');
        return;
      }

      const scopedNipds =
        rekapFilterKelas !== 'Semua'
          ? siswaListExport.map((s: any) => s.nipd).filter(Boolean)
          : null;

      let monthlyRecords: any[] = [];
      let semesterRecords: any[] = [];
      const { semLabel, taLabel, semStart, semEnd } = getRekapSemesterBounds();

      if (rekapFilterMode === 'semester') {
        const rawSem = await fetchAllPresensiRange({
          startDate: semStart,
          endDate: semEnd,
          selectCols: 'id, nipd, tanggal, waktu_masuk, waktu_pulang, status',
          nipds: scopedNipds,
        });
        semesterRecords = evaluateBolosStatus(rawSem);
      } else {
        const monthStart = getLocalDate(new Date(targetYear, targetMonth - 1, 1));
        const monthEnd = getLocalDate(new Date(targetYear, targetMonth, 0));
        const rawMonth = await fetchAllPresensiRange({
          startDate: monthStart,
          endDate: monthEnd,
          selectCols: 'id, nipd, tanggal, waktu_masuk, waktu_pulang, status',
          nipds: scopedNipds,
        });
        monthlyRecords = evaluateBolosStatus(rawMonth);
      }

      const { data: latestPengaturanHari } = await fetchPengaturanHariPresensi(supabase);
      setPengaturanHari(latestPengaturanHari);

      await exportRekapPresensiSiswaMobile({
        mode: rekapFilterMode,
        bulan1Based: targetMonth,
        tahun: targetYear,
        semesterLabel: semLabel,
        tahunAjaran: taLabel,
        tahunSemester: rekapTahunSemester,
        kelasFilter: rekapFilterKelas,
        siswaList: siswaListExport,
        monthlyPresensiList: monthlyRecords,
        semesterPresensiList: semesterRecords,
        schoolName: dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien',
        pengaturanHari: latestPengaturanHari,
      });
    } catch (err: any) {
      console.error('Gagal ekspor Excel rekap presensi:', err);
      Alert.alert('Gagal', `Tidak dapat membuat file Excel: ${err?.message || 'Terjadi kesalahan'}`);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const baseFilteredRekap = useMemo(() => {
    const q = rekapSearch.trim().toLowerCase();
    return rekapData.filter((d) => {
      if (rekapFilterKelas !== 'Semua' && String(d.kelas) !== rekapFilterKelas) return false;
      if (q) {
        const mNama = (d.nama || '').toLowerCase().includes(q);
        const mNipd = String(d.nipd || '').includes(q);
        if (!mNama && !mNipd) return false;
      }
      return true;
    });
  }, [rekapData, rekapFilterKelas, rekapSearch]);

  const rekapCounts = useMemo(() => {
    const counts: Record<RekapBucket, number> = {
      Hadir: 0,
      Dispensasi: 0,
      Terlambat: 0,
      Sakit: 0,
      Izin: 0,
      Bolos: 0,
      Alfa: 0,
    };
    baseFilteredRekap.forEach((d) => {
      counts[classifyRekapBucket(d.status)] += 1;
    });
    return counts;
  }, [baseFilteredRekap]);

  const filteredRekapData = useMemo(() => {
    if (rekapFilterStatus === 'Semua') return baseFilteredRekap;
    return baseFilteredRekap.filter((d) => classifyRekapBucket(d.status) === rekapFilterStatus);
  }, [baseFilteredRekap, rekapFilterStatus]);

  const visibleRekapData = useMemo(
    () => filteredRekapData.slice(0, visibleRekapLimit),
    [filteredRekapData, visibleRekapLimit]
  );

  const classOptions = useMemo(() => {
    const set = new Set<string>();
    availableKelas.forEach((k) => {
      if (k) set.add(String(k));
    });
    availableRekapKelas.forEach((k) => {
      if (k) set.add(String(k));
    });
    peringatanData.forEach((p) => {
      if (p.kelas) set.add(String(p.kelas));
    });
    return Array.from(set).sort();
  }, [availableKelas, availableRekapKelas, peringatanData]);

  // ===============================
  // PERINGATAN LOGIC
  // ===============================
  const fetchPeringatanData = async () => {
    setIsPeringatanLoading(true);
    try {
      const todayObj = new Date();
      const todayStr = getLocalDate(todayObj);

      const d7 = new Date(todayObj);
      d7.setDate(todayObj.getDate() - 6);
      const start7Str = getLocalDate(d7);

      const d30 = new Date(todayObj);
      d30.setDate(todayObj.getDate() - 29);
      const start30Str = getLocalDate(d30);

      const firstDayMonth = new Date(peringatanTahun, peringatanBulan - 1, 1);
      const lastDayMonth = new Date(peringatanTahun, peringatanBulan, 0);
      const monthStartStr = getLocalDate(firstDayMonth);
      const monthEndStr = getLocalDate(lastDayMonth);

      const { startStr: weekStartStr, endStr: weekEndStr } =
        getWeekRangeByOffset(peringatanWeekOffset);

      const allStarts = [start7Str, start30Str, weekStartStr, monthStartStr].sort();
      const allEnds = [todayStr, weekEndStr, monthEndStr].sort();
      const minDate = allStarts[0];
      const maxDate = allEnds[allEnds.length - 1];

      const rawPresensi = await fetchAllPresensiRange({
        startDate: minDate,
        endDate: maxDate,
        statuses: ['Terlambat', 'Bolos', 'Alfa', 'Hadir (Blm Pulang)'],
      });

      const { data: siswaData } = await supabase
        .from('data_siswa')
        .select('nipd, nama, kelas, wa_ortu')
        .ilike('status_keaktifan', 'aktif');

      const siswaMap: Record<string, any> = {};
      (siswaData || []).forEach((s) => {
        siswaMap[s.nipd] = s;
      });

      const now = new Date();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const pulangMinutes = timeToMinutes(jamPulang);

      const evaluasiList = (rawPresensi || [])
        .map((d) => {
          let st = d.status;
          if (st === 'Hadir (Blm Pulang)') {
            const isPastDate = d.tanggal < todayStr;
            const isPastJamPulang = currentMinutes > pulangMinutes;
            if (isPastDate || (d.tanggal === todayStr && isPastJamPulang)) {
              st = 'Bolos';
            }
          }
          return {
            ...d,
            status: st,
            nama: siswaMap[d.nipd]?.nama || d.nama || 'Siswa',
            kelas: siswaMap[d.nipd]?.kelas || d.kelas || '-',
            wa_ortu: siswaMap[d.nipd]?.wa_ortu || '',
          };
        })
        .filter((d) => ['Terlambat', 'Bolos', 'Alfa'].includes(d.status));

      const violatorMap: Record<string, any> = {};
      evaluasiList.forEach((p) => {
        if (!violatorMap[p.nipd]) {
          violatorMap[p.nipd] = {
            nipd: p.nipd,
            nama: p.nama,
            kelas: p.kelas,
            wa_ortu: p.wa_ortu,
            violationsMonth: [],
            violationsWeek: [],
            violations7Days: [],
            violations30Days: [],
            allViolations: [],
          };
        }
        if (p.tanggal >= monthStartStr && p.tanggal <= monthEndStr) {
          violatorMap[p.nipd].violationsMonth.push(p);
        }
        if (p.tanggal >= weekStartStr && p.tanggal <= weekEndStr) {
          violatorMap[p.nipd].violationsWeek.push(p);
        }
        if (p.tanggal >= start7Str && p.tanggal <= todayStr) {
          violatorMap[p.nipd].violations7Days.push(p);
        }
        if (p.tanggal >= start30Str && p.tanggal <= todayStr) {
          violatorMap[p.nipd].violations30Days.push(p);
        }
        violatorMap[p.nipd].allViolations.push(p);
      });

      const result: any[] = [];
      let mCount = 0;
      let bCount = 0;
      let count7DaysTotal = 0;
      let count30DaysTotal = 0;
      let totalKasus = 0;

      Object.values(violatorMap).forEach((v: any) => {
        const countMinggu = v.violationsWeek.length;
        const countBulan = v.violationsMonth.length;
        const count7Days = v.violations7Days.length;
        const count30Days = v.violations30Days.length;

        const isMingguan = countMinggu >= 3;
        const isBulanan = countBulan >= 6;
        const is7Days = count7Days >= 3;
        const is30Days = count30Days >= 6;

        if (isMingguan) mCount++;
        if (isBulanan) bCount++;
        if (is7Days) count7DaysTotal++;
        if (is30Days) count30DaysTotal++;

        if (isMingguan || isBulanan || is7Days || is30Days) {
          const candidateLists = [
            v.violations30Days,
            v.violationsMonth,
            v.violations7Days,
            v.violationsWeek,
          ];
          candidateLists.sort((a, b) => b.length - a.length);
          const vList = candidateLists[0] || v.allViolations;

          const jmlTerlambat = vList.filter((x: any) => x.status === 'Terlambat').length;
          const jmlBolos = vList.filter((x: any) => x.status === 'Bolos').length;
          const jmlAlfa = vList.filter((x: any) => x.status === 'Alfa').length;
          totalKasus += vList.length;

          let levelPeringatan = 'Peringatan Kedisiplinan';
          if (isBulanan || is30Days) {
            levelPeringatan = 'Peringatan Bulanan (≥6x)';
          } else if (isMingguan || is7Days) {
            levelPeringatan = 'Peringatan Mingguan (≥3x)';
          }

          result.push({
            nipd: v.nipd,
            nama: v.nama,
            kelas: v.kelas,
            wa_ortu: v.wa_ortu,
            countMinggu,
            countBulan,
            count7Days,
            count30Days,
            isMingguan,
            isBulanan,
            is7Days,
            is30Days,
            levelPeringatan,
            jmlTerlambat,
            jmlBolos,
            jmlAlfa,
            totalPelanggaran: Math.max(countBulan, countMinggu, count7Days, count30Days),
            violationsList: v.allViolations,
          });
        }
      });

      result.sort((a, b) => b.totalPelanggaran - a.totalPelanggaran);

      setPeringatanData(result);
      setWarningSummary({
        totalSiswa: result.length,
        count7Days: count7DaysTotal,
        count30Days: count30DaysTotal,
        mingguanCount: mCount,
        bulananCount: bCount,
        totalKasus,
      });
    } catch (e) {
      console.error(e);
    } finally {
      setIsPeringatanLoading(false);
      setHasLoadedPeringatan(true);
    }
  };

  const filteredPeringatanData = useMemo(() => {
    return peringatanData.filter((item) => {
      if (peringatanFilterMode === '7_hari' && !item.is7Days) return false;
      if (peringatanFilterMode === '30_hari' && !item.is30Days) return false;
      if (peringatanFilterMode === 'mingguan' && !item.isMingguan) return false;
      if (peringatanFilterMode === 'bulanan' && !item.isBulanan) return false;

      if (peringatanFilterKelas !== 'Semua' && String(item.kelas) !== peringatanFilterKelas) {
        return false;
      }

      if (peringatanSearch) {
        const q = peringatanSearch.toLowerCase();
        const mNama = (item.nama || '').toLowerCase().includes(q);
        const mNipd = (item.nipd || '').includes(q);
        if (!mNama && !mNipd) return false;
      }

      return true;
    });
  }, [peringatanData, peringatanFilterMode, peringatanFilterKelas, peringatanSearch]);

  const sendSPWA = (siswa: any) => {
    const namaSekolah = (dataLembaga.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN').toUpperCase();
    const text = `*SURAT PERINGATAN KEDISIPLINAN SISWA*\n*${namaSekolah}*\n\nYth. Bapak/Ibu Wali Murid dari:\nNama: *${siswa.nama}*\nKelas: *${siswa.kelas}*\n\nMemberitahukan bahwa ananda telah tercatat melanggar kedisiplinan presensi sekolah sebanyak *${siswa.totalPelanggaran} kali*:\n- Terlambat: ${siswa.jmlTerlambat}x\n- Bolos: ${siswa.jmlBolos}x\n- Alfa: ${siswa.jmlAlfa}x\n\nKategori Peringatan: *${siswa.levelPeringatan}*\n\nMohon bimbingan dan kerja sama Bapak/Ibu agar ananda hadir tertib dan tepat waktu di sekolah.\n\nTerima kasih.`;
    if (!siswa.wa_ortu) {
      Alert.alert('Gagal', 'Nomor WA orang tua tidak ditemukan.');
      return;
    }
    Alert.alert(
      'Kirim SP',
      `Kirim Surat Peringatan via WA ke ortu ${siswa.nama} (${siswa.wa_ortu})?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Kirim',
          onPress: () => {
            let noWa = (siswa.wa_ortu || '').toString().replace(/\D/g, '');
            if (noWa.startsWith('0')) noWa = '62' + noWa.substring(1);
            const formData = new FormData();
            formData.append('target', noWa);
            formData.append('message', text);
            fetch('https://api.fonnte.com/send', {
              method: 'POST',
              headers: { Authorization: FONNTE_TOKEN },
              body: formData,
            })
              .then(() => Alert.alert('Berhasil', 'Surat Peringatan telah dikirim via WhatsApp.'))
              .catch(() => Alert.alert('Gagal', 'Terjadi kesalahan pengiriman WA.'));
          },
        },
      ]
    );
  };

  const handleCetakSuratPeringatan = async (siswa: any) => {
    let Print;
    try {
      Print = require('expo-print');
    } catch {
      Alert.alert(
        'Update Diperlukan',
        'Fitur cetak membutuhkan build APK terbaru. Silakan jalankan "eas build".'
      );
      return;
    }

    let currentLembaga = dataLembaga;
    let currentKepsek = dataKepsek;
    try {
      const { data: lemb } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
      if (lemb) {
        currentLembaga = lemb;
        setDataLembaga(lemb);
      }
      const { data: jg } = await supabase
        .from('jabatan_guru')
        .select('guru_id, jabatan_utama')
        .ilike('jabatan_utama', '%kepala sekolah%')
        .limit(1)
        .maybeSingle();
      if (jg?.guru_id) {
        const { data: g } = await supabase
          .from('data_guru')
          .select('id, nama, nip, nuptk, niy')
          .eq('id', jg.guru_id)
          .maybeSingle();
        if (g) {
          let nipLabel = '';
          if (g.nip && g.nip !== '-') nipLabel = `NIP. ${g.nip}`;
          else if (g.niy && g.niy !== '-') nipLabel = `NIY. ${g.niy}`;
          else if (g.nuptk && g.nuptk !== '-') nipLabel = `NUPTK. ${g.nuptk}`;
          currentKepsek = {
            nama: g.nama,
            nip: g.nip || '',
            nuptk: g.nuptk || '',
            niy: g.niy || '',
            nipLabel,
          };
          setDataKepsek(currentKepsek);
        }
      }
    } catch (e) {
      console.warn('Fallback to current state:', e);
    }

    const d = new Date();
    const tglSekarang = `${d.getDate()} ${BULAN_NAMA_LIST[d.getMonth()]} ${d.getFullYear()}`;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no" />
          <style>
            @page { size: A4 portrait; margin: 15mm; }
            body { font-family: 'Times New Roman', serif; color: #111; line-height: 1.5; padding: 15px; }
            .content { font-size: 12px; text-align: justify; }
            .table { margin-left: 15px; margin-bottom: 12px; font-size: 12px; }
            .table td { padding: 2px 4px; }
            .rekap-box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; margin: 10px 0; font-size: 12px; }
          </style>
        </head>
        <body>
          <div style="width: 100%; margin-bottom: 16px; font-family: 'Times New Roman', serif;">
            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
              <tr>
                <td width="75" align="center" valign="middle">
                  ${currentLembaga.logo_url ? `<img src="${currentLembaga.logo_url}" style="width: 70px; height: 70px; object-fit: contain; display: block;" />` : ''}
                </td>
                <td align="center" valign="middle" style="padding: 0 10px; line-height: 1.25;">
                  <div style="font-size: 13px; font-weight: bold; text-transform: uppercase; color: #111; letter-spacing: 0.5px; white-space: nowrap;">${(currentLembaga.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN').toUpperCase()}</div>
                  <div style="font-size: 19px; font-weight: 900; text-transform: uppercase; color: #000; letter-spacing: 0.5px; margin: 3px 0; white-space: nowrap;">${(currentLembaga.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN').toUpperCase()}</div>
                  <div style="font-size: 12px; font-weight: bold; color: #222; white-space: nowrap;">NPSN: ${currentLembaga.npsn || '70004822'}</div>
                  <div style="font-size: 10.5px; color: #333; margin-top: 2px; white-space: nowrap;">${currentLembaga.alamat || 'Dusun Sukaseneng RT 025 RW 010 Desa Compreng Kec. Compreng Kab. Subang'}${currentLembaga.kode_pos ? ` - Kode Pos ${currentLembaga.kode_pos}` : ''}</div>
                  ${
                    currentLembaga.telepon || currentLembaga.email || currentLembaga.website
                      ? `<div style="font-size: 9.5px; color: #444; margin-top: 2px; white-space: nowrap;">${[
                          currentLembaga.telepon ? `Telp: ${currentLembaga.telepon}` : '',
                          currentLembaga.email ? `Email: ${currentLembaga.email}` : '',
                          (currentLembaga.website || '')
                            .replace(/^https?:\/\//i, '')
                            .replace(/\/$/, '')
                            ? `Website: ${(currentLembaga.website || '')
                                .replace(/^https?:\/\//i, '')
                                .replace(/\/$/, '')}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')}</div>`
                      : ''
                  }
                </td>
                <td width="75">&nbsp;</td>
              </tr>
            </table>
            <div style="border-top: 2.5px solid #000; width: 100%; margin-top: 8px;"></div>
            <div style="border-top: 1px solid #000; width: 100%; margin-top: 2px;"></div>
          </div>

          <table style="width: 100%; font-size: 12px; margin-bottom: 14px;">
            <tr>
              <td style="vertical-align: top;">
                <b>Nomor</b> : 042/SMPIT-HM/BK-DISP/${d.getFullYear()}<br>
                <b>Lampiran</b> : 1 (Satu) Lembar Rekap Presensi<br>
                <b>Perihal</b> : <u>Surat Panggilan Orang Tua / Wali Murid</u>
              </td>
              <td style="text-align: right; vertical-align: top;">
                Subang, ${tglSekarang}
              </td>
            </tr>
          </table>

          <div class="content">
            <p>Kepada Yth.<br><b>Bapak/Ibu Orang Tua / Wali dari:</b></p>
            <table class="table">
              <tr><td width="90">Nama Siswa</td><td width="10">:</td><td><b>${siswa.nama}</b></td></tr>
              <tr><td>NIPD</td><td>:</td><td>${siswa.nipd}</td></tr>
              <tr><td>Kelas</td><td>:</td><td>${siswa.kelas}</td></tr>
            </table>
            <p>di Tempat</p>

            <p><i>Assalamu'alaikum Warahmatullahi Wabarakatuh,</i></p>
            <p>Dengan hormat, sehubungan dengan evaluasi ketertiban dan kedisiplinan belajar di ${currentLembaga.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien'}, bersama surat ini kami memberitahukan bahwa ananda yang bersangkutan telah tercatat melakukan pelanggaran disiplin kehadiran sebagai berikut:</p>

            <div class="rekap-box">
              <ul>
                ${siswa.jmlTerlambat > 0 ? `<li>Terlambat Masuk Sekolah: <b>${siswa.jmlTerlambat} kali</b></li>` : ''}
                ${siswa.jmlBolos > 0 ? `<li>Bolos / Meninggalkan Sekolah: <b>${siswa.jmlBolos} kali</b></li>` : ''}
                ${siswa.jmlAlfa > 0 ? `<li>Alfa / Tanpa Keterangan: <b>${siswa.jmlAlfa} kali</b></li>` : ''}
              </ul>
              <p style="margin: 4px 0 0 0; color: #dc2626; font-weight: bold;">Status: ${siswa.levelPeringatan}</p>
            </div>

            <p>Mengingat pentingnya pembinaan karakter ananda, kami mengharapkan kehadiran Bapak/Ibu ke sekolah untuk memenuhi panggilan ini:</p>
            <table class="table" style="margin-left: 20px;">
              <tr><td width="110">Hari / Tanggal</td><td width="10">:</td><td>Senin s.d. Kamis (Jam Kerja Sekolah)</td></tr>
              <tr><td>Waktu</td><td>:</td><td>08.00 - 11.00 WIB</td></tr>
              <tr><td>Tempat</td><td>:</td><td>Ruang BK ${currentLembaga.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien'}</td></tr>
              <tr><td>Menemui</td><td>:</td><td>Guru BK &amp; Wali Kelas</td></tr>
            </table>

            <p>Demikian surat ini kami sampaikan. Atas kerja sama dan perhatian Bapak/Ibu, kami ucapkan terima kasih.</p>
            <p><i>Wassalamu'alaikum Warahmatullahi Wabarakatuh.</i></p>
          </div>

          <table style="width: 100%; margin-top: 35px; text-align: center; font-size: 11px;">
            <tr>
              <td style="width: 33%;">
                <p>Wali Kelas ${siswa.kelas},</p>
                <br><br><br>
                <p>( ................................ )</p>
              </td>
              <td style="width: 33%;">
                <p>Guru BK,</p>
                <br><br><br>
                <p>( ................................ )</p>
              </td>
              <td style="width: 33%;">
                <p>Kepala Sekolah,</p>
                <br><br><br>
                <p><b>${currentKepsek.nama || currentLembaga.kepala_sekolah || 'Abdul Manaf, S.Pd'}</b></p>
                ${currentKepsek.nipLabel ? `<p style="font-size: 10px; margin-top: 4px;">${currentKepsek.nipLabel}</p>` : ''}
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;

    try {
      await Print.printAsync({ html });
    } catch (err) {
      console.error(err);
      Alert.alert('Gagal', 'Terjadi kesalahan saat mencetak surat.');
    }
  };

  const headerSubtitle = useMemo(() => {
    if (currentTab === 'scan') return `${namaOpsi} • Masuk ${jamMasuk} | Pulang ${jamPulang}`;
    if (currentTab === 'manual') return `Input manual • Tanggal ${tanggal}`;
    if (currentTab === 'rekap') return 'Rekap & analisis kehadiran siswa';
    return 'Monitoring pelanggaran kedisiplinan siswa';
  }, [currentTab, namaOpsi, jamMasuk, jamPulang, tanggal]);

  const allManualSelected =
    filteredSiswa.length > 0 && selectedSiswaIds.length === filteredSiswa.length;

  const bottomSafePad = Math.max(insets.bottom, GOLDEN.space.md) + GOLDEN.space.lg;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED SOLID HEADER (Standar SKILL.md 4B — Stack Screen) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + GOLDEN.space.sm, 44) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.headerIconBtn}
          activeOpacity={0.75}
          hitSlop={8}
          accessibilityLabel="Kembali"
        >
          <ChevronLeft color="#FFFFFF" size={24} />
        </TouchableOpacity>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Presensi Siswa
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {headerSubtitle}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => router.push('/master-jam-presensi' as any)}
          style={styles.headerActionBtn}
          activeOpacity={0.75}
          hitSlop={8}
          accessibilityLabel="Master opsi jam presensi"
        >
          <Settings color="#FFFFFF" size={19} />
        </TouchableOpacity>
      </View>

      {/* TAB BAR BERSIH DI BODY (Di Luar Header Biru — SKILL.md 4B) */}
      <View style={styles.tabBarWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabBarContent}
        >
          {MAIN_TABS.map(({ id, label, Icon }) => {
            const active = currentTab === id;
            const isDanger = id === 'peringatan';
            const iconColor = isDanger ? '#B91C1C' : active ? '#1E257F' : '#6C757D';

            return (
              <TouchableOpacity
                key={id}
                style={[
                  styles.tabItem,
                  active && (isDanger ? styles.tabItemActiveDanger : styles.tabItemActive),
                ]}
                onPress={() => setCurrentTab(id)}
                activeOpacity={0.8}
              >
                <Icon size={16} color={iconColor} />
                <Text
                  style={[
                    styles.tabItemText,
                    active && styles.tabItemTextActive,
                    isDanger && styles.tabItemTextDanger,
                  ]}
                >
                  {label}
                </Text>
                {isDanger && warningSummary.totalSiswa > 0 && (
                  <View style={styles.tabBadge}>
                    <Text style={styles.tabBadgeText}>{warningSummary.totalSiswa}</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* ================= TAB 1: SCAN QR ================= */}
        {currentTab === 'scan' && (
          <ScrollView
            style={styles.flexOne}
            contentContainerStyle={[styles.scanScrollContent, { paddingBottom: bottomSafePad }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={pullRefreshing}
                onRefresh={onPullRefresh}
                colors={['#1E257F']}
                tintColor="#1E257F"
              />
            }
          >
            <TouchableOpacity
              onPress={() => router.push('/master-jam-presensi' as any)}
              style={styles.scheduleCard}
              activeOpacity={0.8}
            >
              <View style={styles.scheduleIconBox}>
                <Clock size={18} color="#1E257F" />
              </View>
              <View style={styles.flexOne}>
                <Text style={styles.scheduleTitle} numberOfLines={1}>
                  Opsi Jam: {namaOpsi}
                </Text>
                <Text style={styles.scheduleSub}>
                  Masuk ≤ {jamMasuk} WIB • Pulang ≥ {jamPulang} WIB
                </Text>
              </View>
              <Settings size={16} color="#6C757D" />
            </TouchableOpacity>

            {!isPengaturanHariLoaded ? (
              <View style={styles.permissionCard}>
                <Animated.View
                  style={[
                    {
                      width: '100%',
                      height: 220,
                      borderRadius: GOLDEN.radius.md,
                      backgroundColor: '#E2E8F0',
                    },
                    { opacity: skeletonAnim },
                  ]}
                />
                <Text style={styles.permissionDesc}>Memeriksa jadwal hari berangkat &amp; libur...</Text>
              </View>
            ) : holidayInfo.isLibur ? (
              <View style={styles.holidayBlockCard}>
                <View style={styles.holidayIconCircle}>
                  <CalendarOff size={28} color="#B91C1C" />
                </View>
                <Text style={styles.holidayBlockTitle}>Presensi Ditutup — Hari Libur</Text>
                <Text style={styles.holidayBlockDesc}>
                  Tanggal {tanggal} tercatat sebagai {holidayInfo.alasan}. Pemindaian QR
                  dinonaktifkan agar tidak ada presensi tercatat pada hari libur.
                </Text>
                <TouchableOpacity
                  style={styles.holidayManageBtn}
                  onPress={() => router.push('/master-jam-presensi' as any)}
                  activeOpacity={0.85}
                >
                  <Settings size={15} color="#B91C1C" />
                  <Text style={styles.holidayManageBtnText}>Kelola Hari &amp; Libur</Text>
                </TouchableOpacity>
              </View>
            ) : !permission?.granted ? (
              <View style={styles.permissionCard}>
                <QrCode size={40} color="#CBD5E1" />
                <Text style={styles.permissionTitle}>Izin Kamera Diperlukan</Text>
                <Text style={styles.permissionDesc}>
                  Aplikasi membutuhkan akses kamera untuk memindai kartu pelajar siswa.
                </Text>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={requestPermission}
                  activeOpacity={0.85}
                >
                  <Text style={styles.primaryBtnText}>Izinkan Akses Kamera</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.cameraCard}>
                <View style={styles.cameraWrapper}>
                  <CameraView
                    style={StyleSheet.absoluteFill}
                    facing={facing}
                    barcodeScannerSettings={{
                      barcodeTypes: ['qr'],
                    }}
                    onBarcodeScanned={
                      scanned
                        ? undefined
                        : ({ data }) => {
                            if (data) handleBarcodeScanned(data);
                          }
                    }
                    onMountError={(e) => console.warn('Camera Mount Error:', e.message)}
                  />
                  <View style={styles.overlayContainer} pointerEvents="box-none">
                    <TouchableOpacity
                      style={styles.cameraFloatingFlipBtn}
                      onPress={toggleCameraFacing}
                      activeOpacity={0.8}
                      hitSlop={8}
                    >
                      <SwitchCamera size={18} color="#FFFFFF" />
                    </TouchableOpacity>

                    <View style={styles.maskRow} pointerEvents="none">
                      <View style={styles.maskSide} />
                    </View>
                    <View style={styles.maskCenterRow} pointerEvents="none">
                      <View style={styles.maskSide} />
                      <View style={styles.transparentHole}>
                        <View style={[styles.corner, styles.cornerTL]} />
                        <View style={[styles.corner, styles.cornerTR]} />
                        <View style={[styles.corner, styles.cornerBL]} />
                        <View style={[styles.corner, styles.cornerBR]} />

                        {!isProcessing && (
                          <Animatable.View
                            animation={{
                              0: { translateY: 0 },
                              0.5: { translateY: 220 },
                              1: { translateY: 0 },
                            }}
                            iterationCount="infinite"
                            duration={3000}
                            easing="linear"
                            style={styles.scanLaser}
                          />
                        )}
                      </View>
                      <View style={styles.maskSide} />
                    </View>
                    <View style={styles.maskRow} pointerEvents="none">
                      <View style={styles.maskSide} />
                    </View>
                  </View>
                </View>

                <View style={styles.scanStatusRow}>
                  <View style={styles.scanReadyDot} />
                  <Text style={styles.scanStatusText}>
                    Kamera aktif • Arahkan QR Kartu Pelajar ke bingkai
                  </Text>
                </View>
              </View>
            )}
          </ScrollView>
        )}

        {/* ================= TAB 2: INPUT MANUAL ================= */}
        {currentTab === 'manual' && (
          <View style={styles.flexOne}>
            <FlatList
              data={isManualLoading && !hasLoadedManual ? [] : filteredSiswa}
              keyExtractor={(item) => String(item.nipd)}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.listContainer, { paddingBottom: bottomSafePad }]}
              refreshControl={
                <RefreshControl
                  refreshing={pullRefreshing}
                  onRefresh={onPullRefresh}
                  colors={['#1E257F']}
                  tintColor="#1E257F"
                />
              }
              ListHeaderComponent={
                <View style={styles.manualHeaderStack}>
                  {holidayInfo.isLibur && (
                    <View style={styles.holidayBannerCard}>
                      <CalendarOff size={18} color="#B91C1C" />
                      <View style={styles.flexOne}>
                        <Text style={styles.holidayBannerTitle}>
                          Presensi Manual Ditutup — Hari Libur
                        </Text>
                        <Text style={styles.holidayBannerDesc}>
                          {tanggal} tercatat sebagai {holidayInfo.alasan}. Ubah tanggal atau atur
                          hari libur di Master Jam &amp; Hari Presensi.
                        </Text>
                      </View>
                    </View>
                  )}

                  {/* Kartu Kontrol Manual */}
                  <View style={styles.whiteCard}>
                    <View style={styles.cardRowBetween}>
                      <View style={styles.rowCenterGap}>
                        <Calendar size={16} color="#1E257F" />
                        <Text style={styles.cardSectionLabel}>Tanggal: {tanggal}</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.secondaryPillBtn}
                        onPress={() => setShowManualDatePicker(true)}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.secondaryPillText}>Ubah Tanggal</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Pilih Kelas */}
                    <Text style={styles.fieldLabel}>Pilih Kelas</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.chipRow}
                    >
                      {availableKelas.map((k) => {
                        const active = manualKelas === k;
                        return (
                          <TouchableOpacity
                            key={k}
                            style={[styles.filterChip, active && styles.filterChipActive]}
                            onPress={() => {
                              setManualKelas(k);
                              setSelectedSiswaIds([]);
                            }}
                            activeOpacity={0.8}
                          >
                            <Text
                              style={[
                                styles.filterChipText,
                                active && styles.filterChipTextActive,
                              ]}
                            >
                              Kelas {k}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>

                    {/* Pilih Status */}
                    <Text style={styles.fieldLabel}>Status Presensi</Text>
                    <View style={styles.statusChipWrap}>
                      {MANUAL_STATUS_LIST.map((s) => {
                        const active = manualStatus === s;
                        return (
                          <TouchableOpacity
                            key={s}
                            style={[styles.filterChip, active && styles.filterChipActive]}
                            onPress={() => setManualStatus(s)}
                            activeOpacity={0.8}
                          >
                            <Text
                              style={[
                                styles.filterChipText,
                                active && styles.filterChipTextActive,
                              ]}
                            >
                              {s}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <Text style={styles.fieldLabel}>Keterangan Tambahan (Opsional)</Text>
                    <TextInput
                      style={styles.inputField}
                      placeholder="Contoh: Sakit demam, izin acara keluarga..."
                      placeholderTextColor="#94A3B8"
                      value={manualAlasan}
                      onChangeText={setManualAlasan}
                    />

                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        (holidayInfo.isLibur || selectedSiswaIds.length === 0 || isProcessing) &&
                          styles.primaryBtnDisabled,
                      ]}
                      onPress={submitBulkManual}
                      disabled={holidayInfo.isLibur || selectedSiswaIds.length === 0 || isProcessing}
                      activeOpacity={0.85}
                    >
                      {isProcessing ? (
                        <View style={styles.rowCenterGap}>
                          <ActivityIndicator size="small" color="#FFFFFF" />
                          <Text style={styles.primaryBtnText}>Menyimpan presensi...</Text>
                        </View>
                      ) : (
                        <Text style={styles.primaryBtnText}>
                          Simpan {manualStatus} ({selectedSiswaIds.length} Siswa)
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>

                  {/* Bar Pilih Semua */}
                  <View style={styles.selectAllBar}>
                    <TouchableOpacity
                      style={styles.selectAllTouch}
                      onPress={() => {
                        if (allManualSelected) setSelectedSiswaIds([]);
                        else setSelectedSiswaIds(filteredSiswa.map((s) => s.nipd));
                      }}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.checkbox, allManualSelected && styles.checkboxActive]}>
                        {allManualSelected && <CheckCircle color="#FFFFFF" size={14} />}
                      </View>
                      <Text style={styles.selectAllText}>
                        {allManualSelected ? 'Batal Pilih Semua' : 'Pilih Semua'}
                      </Text>
                    </TouchableOpacity>
                    <Text style={styles.countMetaText}>{filteredSiswa.length} belum absen</Text>
                  </View>
                </View>
              }
              renderItem={({ item, index }) => {
                const isSelected = selectedSiswaIds.includes(item.nipd);
                return (
                  <TouchableOpacity
                    style={[
                      styles.siswaRow,
                      index === 0 && styles.siswaRowFirst,
                      index === filteredSiswa.length - 1 && styles.siswaRowLast,
                      index > 0 && styles.rowDivider,
                      isSelected && styles.siswaRowSelected,
                    ]}
                    onPress={() => {
                      if (isSelected) {
                        setSelectedSiswaIds((prev) => prev.filter((id) => id !== item.nipd));
                      } else {
                        setSelectedSiswaIds((prev) => [...prev, item.nipd]);
                      }
                    }}
                    activeOpacity={0.78}
                  >
                    <View style={[styles.checkbox, isSelected && styles.checkboxActive]}>
                      {isSelected && <CheckCircle color="#FFFFFF" size={14} />}
                    </View>
                    <View style={styles.flexOne}>
                      <Text style={styles.siswaName} numberOfLines={1}>
                        {item.nama}
                      </Text>
                      <Text style={styles.siswaSub}>{item.nipd}</Text>
                    </View>
                    {isSelected && (
                      <View style={styles.selectedTag}>
                        <Text style={styles.selectedTagText}>{manualStatus}</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                isManualLoading && !hasLoadedManual ? (
                  <View style={styles.whiteCard}>
                    {[0, 1, 2, 3, 4].map((i) => (
                      <Animated.View
                        key={i}
                        style={[
                          styles.skeletonRow,
                          i > 0 && styles.rowDivider,
                          { opacity: skeletonAnim },
                        ]}
                      >
                        <View style={styles.skeletonBoxSq} />
                        <View style={{ flex: 1, gap: 6 }}>
                          <View style={[styles.skeletonLine, { width: '65%' }]} />
                          <View style={[styles.skeletonLine, { width: '38%' }]} />
                        </View>
                      </Animated.View>
                    ))}
                  </View>
                ) : (
                  <View style={styles.emptyCard}>
                    <CheckCircle size={38} color="#CBD5E1" />
                    <Text style={styles.emptyTitle}>Semua Siswa Sudah Tercatat</Text>
                    <Text style={styles.emptyDesc}>
                      Tidak ada siswa kelas {manualKelas || '-'} yang belum absen pada {tanggal}.
                    </Text>
                  </View>
                )
              }
            />

            {showManualDatePicker && (
              <DateTimePicker
                value={new Date(`${tanggal}T00:00:00`)}
                mode="date"
                display="default"
                accentColor="#1E257F"
                textColor="#1E257F"
                onChange={(event, selectedDate) => {
                  setShowManualDatePicker(false);
                  if (event.type === 'set' && selectedDate) {
                    setTanggal(getLocalDate(selectedDate));
                  }
                }}
              />
            )}
          </View>
        )}

        {/* ================= TAB 3: REKAP DATA ================= */}
        {currentTab === 'rekap' && (
          <ScrollView
            style={styles.flexOne}
            contentContainerStyle={[styles.listContainer, { paddingBottom: bottomSafePad }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={pullRefreshing}
                onRefresh={onPullRefresh}
                colors={['#1E257F']}
                tintColor="#1E257F"
              />
            }
          >
            {/* Kartu Filter Rekap */}
            <View style={styles.whiteCard}>
              <View style={styles.cardRowBetween}>
                <View style={styles.rowCenterGap}>
                  <PieChart color="#1E257F" size={18} />
                  <Text style={styles.cardHeading}>Filter Rekap Kehadiran</Text>
                </View>
                <TouchableOpacity
                  onPress={fetchRekapData}
                  disabled={isRekapLoading}
                  style={styles.secondaryPillBtn}
                  activeOpacity={0.8}
                >
                  <RefreshCw size={12} color="#1E257F" />
                  <Text style={styles.secondaryPillText}>
                    {isRekapLoading ? 'Memuat...' : 'Segarkan'}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.segmentTrack}>
                {REKAP_MODES.map((mode) => {
                  const active = rekapFilterMode === mode.id;
                  return (
                    <TouchableOpacity
                      key={mode.id}
                      style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                      onPress={() => setRekapFilterMode(mode.id)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                        {mode.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {rekapFilterMode === 'harian' && (
                <CustomDatePicker value={rekapTanggal} onChange={(d) => setRekapTanggal(d)} />
              )}

              {rekapFilterMode === 'mingguan' && (
                <View style={styles.navigatorRow}>
                  <TouchableOpacity
                    onPress={() => setRekapWeekOffset((prev) => prev - 1)}
                    style={styles.navArrowBtn}
                    hitSlop={6}
                  >
                    <ChevronLeft size={18} color="#1E257F" />
                  </TouchableOpacity>
                  <View style={styles.navLabelContainer}>
                    <CalendarDays size={14} color="#1E257F" />
                    <Text style={styles.navLabelText}>
                      {formatWeekRangeLabel(rekapWeekOffset)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setRekapWeekOffset((prev) => prev + 1)}
                    style={styles.navArrowBtn}
                    hitSlop={6}
                  >
                    <ChevronRight size={18} color="#1E257F" />
                  </TouchableOpacity>
                  {rekapWeekOffset !== 0 && (
                    <TouchableOpacity
                      onPress={() => setRekapWeekOffset(0)}
                      style={styles.resetNavBtn}
                    >
                      <Text style={styles.resetNavBtnText}>Pekan Ini</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {rekapFilterMode === 'bulanan' && (
                <View style={styles.twoColRow}>
                  <View style={[styles.pickerWrapper, { flex: 2 }]}>
                    <Picker
                      selectedValue={rekapBulan}
                      onValueChange={(val) => setRekapBulan(Number(val))}
                      style={{ color: '#1A1818' }}
                    >
                      {BULAN_NAMA_LIST.map((bln, idx) => (
                        <Picker.Item
                          key={idx + 1}
                          label={bln}
                          value={idx + 1}
                          style={{ fontSize: 13 }}
                        />
                      ))}
                    </Picker>
                  </View>
                  <View style={[styles.pickerWrapper, { flex: 1 }]}>
                    <Picker
                      selectedValue={rekapTahun}
                      onValueChange={(val) => setRekapTahun(Number(val))}
                      style={{ color: '#1A1818' }}
                    >
                      {yearOptions.map((y) => (
                        <Picker.Item key={y} label={String(y)} value={y} style={{ fontSize: 13 }} />
                      ))}
                    </Picker>
                  </View>
                </View>
              )}

              {rekapFilterMode === 'semester' && (
                <View style={styles.twoColRow}>
                  <View style={[styles.pickerWrapper, { flex: 1.4 }]}>
                    <Picker
                      selectedValue={rekapSemester}
                      onValueChange={(val) => setRekapSemester(val as 'ganjil' | 'genap')}
                      style={{ color: '#1A1818' }}
                    >
                      <Picker.Item label="Ganjil (Jul - Des)" value="ganjil" style={{ fontSize: 13 }} />
                      <Picker.Item label="Genap (Jan - Jun)" value="genap" style={{ fontSize: 13 }} />
                    </Picker>
                  </View>
                  <View style={[styles.pickerWrapper, { flex: 1 }]}>
                    <Picker
                      selectedValue={rekapTahunSemester}
                      onValueChange={(val) => setRekapTahunSemester(Number(val))}
                      style={{ color: '#1A1818' }}
                    >
                      {yearOptions.map((y) => (
                        <Picker.Item
                          key={y}
                          label={rekapSemester === 'ganjil' ? `${y}/${y + 1}` : `${y - 1}/${y}`}
                          value={y}
                          style={{ fontSize: 13 }}
                        />
                      ))}
                    </Picker>
                  </View>
                </View>
              )}

              <View style={styles.twoColRow}>
                <View style={[styles.pickerWrapper, styles.flexOne]}>
                  <Picker
                    selectedValue={rekapFilterKelas}
                    onValueChange={(v) => setRekapFilterKelas(v)}
                    style={{ color: '#1A1818' }}
                  >
                    <Picker.Item label="Semua Kelas" value="Semua" style={{ fontSize: 13 }} />
                    {classOptions.map((k) => (
                      <Picker.Item
                        key={k}
                        label={`Kelas ${k}`}
                        value={k}
                        style={{ fontSize: 13 }}
                      />
                    ))}
                  </Picker>
                </View>

                <View style={[styles.pickerWrapper, styles.flexOne]}>
                  <Picker
                    selectedValue={rekapFilterStatus}
                    onValueChange={(v) => setRekapFilterStatus(v)}
                    style={{ color: '#1A1818' }}
                  >
                    <Picker.Item label="Semua Status" value="Semua" style={{ fontSize: 13 }} />
                    {STATUS_OPTIONS_7.map((st) => (
                      <Picker.Item key={st} label={st} value={st} style={{ fontSize: 13 }} />
                    ))}
                  </Picker>
                </View>
              </View>

              <View style={styles.searchBar}>
                <Search size={16} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Cari nama atau NIPD siswa..."
                  placeholderTextColor="#94A3B8"
                  value={rekapSearch}
                  onChangeText={setRekapSearch}
                />
                {rekapSearch ? (
                  <TouchableOpacity onPress={() => setRekapSearch('')} hitSlop={8}>
                    <X size={16} color="#64748B" />
                  </TouchableOpacity>
                ) : null}
              </View>

              <TouchableOpacity
                onPress={handleExportRekapExcel}
                disabled={isExportingExcel}
                style={[styles.exportExcelBtn, isExportingExcel && styles.exportExcelBtnDisabled]}
                activeOpacity={0.85}
              >
                {isExportingExcel ? (
                  <View style={styles.rowCenterGap}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text style={styles.exportExcelBtnText}>Menyiapkan Excel...</Text>
                  </View>
                ) : (
                  <View style={styles.rowCenterGap}>
                    <FileSpreadsheet size={16} color="#FFFFFF" />
                    <Text style={styles.exportExcelBtnText}>Ekspor Excel Rekap Presensi</Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>

            {/* 7 Kartu KPI Seragam Putih (Grid Adaptif 4+3 — selaras Presensi Saya & Excel) */}
            <View style={styles.kpiGridWrap}>
              {(
                [
                  [
                    { key: 'Hadir' as RekapBucket, label: 'HADIR', color: '#047857' },
                    { key: 'Dispensasi' as RekapBucket, label: 'DISPEN', color: '#1E257F' },
                    { key: 'Terlambat' as RekapBucket, label: 'TELAT', color: '#92400E' },
                    { key: 'Sakit' as RekapBucket, label: 'SAKIT', color: '#92400E' },
                  ],
                  [
                    { key: 'Izin' as RekapBucket, label: 'IZIN', color: '#1A1818' },
                    { key: 'Bolos' as RekapBucket, label: 'BOLOS', color: '#B91C1C' },
                    { key: 'Alfa' as RekapBucket, label: 'ALFA', color: '#B91C1C' },
                  ],
                ] as const
              ).map((rowItems, rowIdx) => (
                <View key={rowIdx} style={styles.twoColRow}>
                  {rowItems.map((item) => (
                    <TouchableOpacity
                      key={item.key}
                      style={[
                        styles.kpiCard,
                        rekapFilterStatus === item.key && styles.kpiCardSelected,
                      ]}
                      onPress={() =>
                        setRekapFilterStatus((prev) => (prev === item.key ? 'Semua' : item.key))
                      }
                      activeOpacity={0.8}
                    >
                      <Text style={styles.kpiLabel} numberOfLines={1}>
                        {item.label}
                      </Text>
                      <Text style={[styles.kpiValue, { color: item.color }]}>
                        {rekapCounts[item.key]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
            </View>

            {/* Daftar Rekap Presensi (Section Card + Hairline Dividers) */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionHeaderLeft}>
                  <View style={styles.sectionIconBox}>
                    <FileText size={17} color="#1E257F" />
                  </View>
                  <View style={styles.flexOne}>
                    <Text style={styles.sectionTitle}>Daftar Presensi</Text>
                    <Text style={styles.sectionSubtitle}>
                      {filteredRekapData.length} data ditampilkan
                    </Text>
                  </View>
                </View>
                {(rekapFilterKelas !== 'Semua' ||
                  rekapFilterStatus !== 'Semua' ||
                  rekapSearch !== '') && (
                  <TouchableOpacity
                    style={styles.secondaryPillBtn}
                    onPress={() => {
                      setRekapFilterKelas('Semua');
                      setRekapFilterStatus('Semua');
                      setRekapSearch('');
                    }}
                  >
                    <RotateCcw size={12} color="#1E257F" />
                    <Text style={styles.secondaryPillText}>Reset</Text>
                  </TouchableOpacity>
                )}
              </View>

              {isRekapLoading && !hasLoadedRekap ? (
                <View style={styles.skeletonList}>
                  {[0, 1, 2, 3, 4].map((i) => (
                    <Animated.View
                      key={i}
                      style={[
                        styles.skeletonRow,
                        i > 0 && styles.rowDivider,
                        { opacity: skeletonAnim },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 6 }}>
                        <View style={[styles.skeletonLine, { width: '60%' }]} />
                        <View style={[styles.skeletonLine, { width: '42%' }]} />
                      </View>
                      <View style={styles.skeletonBadge} />
                    </Animated.View>
                  ))}
                </View>
              ) : filteredRekapData.length === 0 ? (
                <View style={styles.emptyBox}>
                  <FileText size={38} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>Tidak Ada Data Presensi</Text>
                  <Text style={styles.emptyDesc}>
                    Belum ada catatan presensi pada periode dan filter yang dipilih.
                  </Text>
                </View>
              ) : (
                <View style={isRekapLoading ? styles.dimmed : undefined}>
                  {visibleRekapData.map((d, idx) => {
                    const theme = getRekapStatusTheme(d.status || '');
                    return (
                      <View
                        key={d.id || idx}
                        style={[styles.rekapRow, idx > 0 && styles.rowDivider]}
                      >
                        <View style={styles.flexOne}>
                          <Text style={styles.rekapName} numberOfLines={1}>
                            {d.nama}
                          </Text>
                          <Text style={styles.rekapSub}>
                            Kelas {d.kelas} • NIPD: {d.nipd || '-'}
                          </Text>
                          <Text style={styles.rekapDate}>{d.tanggal}</Text>
                        </View>
                        <View style={styles.rekapRightCol}>
                          <View
                            style={[
                              styles.statusPill,
                              { backgroundColor: theme.bg, borderColor: theme.border },
                            ]}
                          >
                            <Text style={[styles.statusPillText, { color: theme.text }]}>
                              {d.status}
                            </Text>
                          </View>
                          <Text style={styles.timeSubText}>
                            {d.waktu_masuk ? d.waktu_masuk.substring(0, 5) : '-'} /{' '}
                            {d.waktu_pulang ? d.waktu_pulang.substring(0, 5) : '-'}
                          </Text>
                          {d.alasan && d.alasan !== '-' ? (
                            <Text style={styles.alasanSubText} numberOfLines={1}>
                              {d.alasan}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                  {filteredRekapData.length > visibleRekapLimit && (
                    <View style={styles.loadMoreWrap}>
                      <TouchableOpacity
                        style={styles.secondaryPillBtn}
                        onPress={() => setVisibleRekapLimit((prev) => prev + 60)}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.secondaryPillText}>
                          Tampilkan 60 Berikutnya ({filteredRekapData.length - visibleRekapLimit}{' '}
                          tersisa)
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </View>
          </ScrollView>
        )}

        {/* ================= TAB 4: PERINGATAN DISIPLIN ================= */}
        {currentTab === 'peringatan' && (
          <ScrollView
            style={styles.flexOne}
            contentContainerStyle={[styles.listContainer, { paddingBottom: bottomSafePad }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={pullRefreshing}
                onRefresh={onPullRefresh}
                colors={['#1E257F']}
                tintColor="#1E257F"
              />
            }
          >
            {/* Kartu Info Ambang Pelanggaran (Bersih, Tanpa Banner Neon) */}
            <View style={styles.alertInfoCard}>
              <View style={styles.alertInfoHeader}>
                <View style={styles.alertIconBox}>
                  <ShieldAlert size={18} color="#B91C1C" />
                </View>
                <View style={styles.flexOne}>
                  <Text style={styles.alertInfoTitle}>Monitoring Ambang Disiplin</Text>
                  <Text style={styles.alertInfoDesc}>
                    Otomatis menjaring siswa dengan pelanggaran ≥ 3x (7 hari/pekan) atau ≥ 6x (30
                    hari/bulan).
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={fetchPeringatanData}
                disabled={isPeringatanLoading}
                style={styles.alertRefreshBtn}
                activeOpacity={0.8}
              >
                <RefreshCw size={13} color="#B91C1C" />
                <Text style={styles.alertRefreshBtnText}>
                  {isPeringatanLoading ? 'Mengevaluasi...' : 'Segarkan Evaluasi'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* 6 Kartu KPI Seragam Putih (Grid 2×3 Rapi) */}
            <View style={styles.kpiGridWrap}>
              {[
                [
                  { label: 'TOTAL SISWA', value: warningSummary.totalSiswa, color: '#B91C1C' },
                  { label: '7 HARI (≥3x)', value: warningSummary.count7Days, color: '#92400E' },
                ],
                [
                  { label: 'MINGGUAN (≥3x)', value: warningSummary.mingguanCount, color: '#92400E' },
                  { label: '30 HARI (≥6x)', value: warningSummary.count30Days, color: '#B91C1C' },
                ],
                [
                  { label: 'BULANAN (≥6x)', value: warningSummary.bulananCount, color: '#B91C1C' },
                  { label: 'TOTAL KASUS', value: warningSummary.totalKasus, color: '#1E257F' },
                ],
              ].map((pair, rowIdx) => (
                <View key={rowIdx} style={styles.twoColRow}>
                  {pair.map((card) => (
                    <View key={card.label} style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>{card.label}</Text>
                      <Text style={[styles.kpiValue, { color: card.color }]}>{card.value}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>

            {/* Kartu Filter Peringatan */}
            <View style={styles.whiteCard}>
              <Text style={styles.fieldLabelNoTop}>Filter Periode Peringatan</Text>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {PERINGATAN_MODES.map((tab) => {
                  const active = peringatanFilterMode === tab.id;
                  return (
                    <TouchableOpacity
                      key={tab.id}
                      style={[styles.filterChip, active && styles.filterChipActive]}
                      onPress={() => setPeringatanFilterMode(tab.id)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[styles.filterChipText, active && styles.filterChipTextActive]}
                      >
                        {tab.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {peringatanFilterMode === '7_hari' && (
                <View style={styles.rollingInfoBadge}>
                  <Calendar size={14} color="#92400E" />
                  <Text style={styles.rollingInfoText}>
                    Rolling 7 Hari Terakhir s.d. Hari Ini (Batas ≥ 3 kali)
                  </Text>
                </View>
              )}

              {peringatanFilterMode === '30_hari' && (
                <View style={styles.rollingDangerBadge}>
                  <Calendar size={14} color="#B91C1C" />
                  <Text style={styles.rollingDangerText}>
                    Rolling 30 Hari Terakhir s.d. Hari Ini (Batas ≥ 6 kali)
                  </Text>
                </View>
              )}

              {peringatanFilterMode === 'mingguan' && (
                <View style={styles.navigatorRow}>
                  <TouchableOpacity
                    onPress={() => setPeringatanWeekOffset((prev) => prev - 1)}
                    style={styles.navArrowBtn}
                    hitSlop={6}
                  >
                    <ChevronLeft size={18} color="#1E257F" />
                  </TouchableOpacity>
                  <View style={styles.navLabelContainer}>
                    <CalendarDays size={14} color="#1E257F" />
                    <Text style={styles.navLabelText}>
                      {formatWeekRangeLabel(peringatanWeekOffset)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setPeringatanWeekOffset((prev) => prev + 1)}
                    style={styles.navArrowBtn}
                    hitSlop={6}
                  >
                    <ChevronRight size={18} color="#1E257F" />
                  </TouchableOpacity>
                  {peringatanWeekOffset !== 0 && (
                    <TouchableOpacity
                      onPress={() => setPeringatanWeekOffset(0)}
                      style={styles.resetNavBtn}
                    >
                      <Text style={styles.resetNavBtnText}>Pekan Ini</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {peringatanFilterMode === 'bulanan' && (
                <View style={styles.twoColRow}>
                  <View style={[styles.pickerWrapper, { flex: 2 }]}>
                    <Picker
                      selectedValue={peringatanBulan}
                      onValueChange={(val) => setPeringatanBulan(Number(val))}
                      style={{ color: '#1A1818' }}
                    >
                      {BULAN_NAMA_LIST.map((bln, idx) => (
                        <Picker.Item
                          key={idx + 1}
                          label={bln}
                          value={idx + 1}
                          style={{ fontSize: 13 }}
                        />
                      ))}
                    </Picker>
                  </View>
                  <View style={[styles.pickerWrapper, { flex: 1 }]}>
                    <Picker
                      selectedValue={peringatanTahun}
                      onValueChange={(val) => setPeringatanTahun(Number(val))}
                      style={{ color: '#1A1818' }}
                    >
                      {yearOptions.map((y) => (
                        <Picker.Item key={y} label={String(y)} value={y} style={{ fontSize: 13 }} />
                      ))}
                    </Picker>
                  </View>
                </View>
              )}

              <View style={styles.pickerWrapper}>
                <Picker
                  selectedValue={peringatanFilterKelas}
                  onValueChange={(v) => setPeringatanFilterKelas(v)}
                  style={{ color: '#1A1818' }}
                >
                  <Picker.Item label="Semua Kelas" value="Semua" style={{ fontSize: 13 }} />
                  {classOptions.map((k) => (
                    <Picker.Item
                      key={k}
                      label={`Kelas ${k}`}
                      value={k}
                      style={{ fontSize: 13 }}
                    />
                  ))}
                </Picker>
              </View>

              <View style={styles.searchBar}>
                <Search size={16} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Cari siswa terperingatkan..."
                  placeholderTextColor="#94A3B8"
                  value={peringatanSearch}
                  onChangeText={setPeringatanSearch}
                />
                {peringatanSearch ? (
                  <TouchableOpacity onPress={() => setPeringatanSearch('')} hitSlop={8}>
                    <X size={16} color="#64748B" />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Daftar Siswa Terjaring Peringatan */}
            {isPeringatanLoading && !hasLoadedPeringatan ? (
              <View style={styles.whiteCard}>
                {[0, 1, 2].map((i) => (
                  <Animated.View
                    key={i}
                    style={[
                      styles.skeletonRow,
                      i > 0 && styles.rowDivider,
                      { opacity: skeletonAnim },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 6 }}>
                      <View style={[styles.skeletonLine, { width: '55%' }]} />
                      <View style={[styles.skeletonLine, { width: '75%' }]} />
                    </View>
                    <View style={styles.skeletonBadge} />
                  </Animated.View>
                ))}
              </View>
            ) : filteredPeringatanData.length === 0 ? (
              <View style={styles.emptyCard}>
                <CheckCircle size={40} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Tidak Ada Pelanggaran Disiplin</Text>
                <Text style={styles.emptyDesc}>
                  Tidak ada siswa yang mencapai ambang batas pelanggaran pada filter saat ini.
                </Text>
              </View>
            ) : (
              <View style={[styles.violatorStack, isPeringatanLoading && styles.dimmed]}>
                {filteredPeringatanData.map((d) => (
                  <View key={d.nipd} style={styles.violatorCard}>
                    <View style={styles.violatorTopRow}>
                      <View style={styles.flexOne}>
                        <Text style={styles.violatorName}>{d.nama}</Text>
                        <Text style={styles.violatorSub}>
                          Kelas {d.kelas} • NIPD: {d.nipd}
                        </Text>
                        {d.wa_ortu ? (
                          <Text style={styles.violatorWa}>WA Ortu: {d.wa_ortu}</Text>
                        ) : (
                          <Text style={styles.violatorWaMuted}>Tanpa kontak WA</Text>
                        )}
                      </View>
                      <View
                        style={[
                          styles.spLevelBadge,
                          d.isBulanan || d.is30Days
                            ? styles.spLevelDanger
                            : styles.spLevelWarning,
                        ]}
                      >
                        <Text
                          style={[
                            styles.spLevelBadgeText,
                            d.isBulanan || d.is30Days
                              ? styles.spLevelDangerText
                              : styles.spLevelWarningText,
                          ]}
                        >
                          {d.levelPeringatan}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.triggerRow}>
                      {d.is7Days && (
                        <View style={styles.triggerAmber}>
                          <Text style={styles.triggerAmberText}>7 Hari: {d.count7Days}x</Text>
                        </View>
                      )}
                      {d.isMingguan && (
                        <View style={styles.triggerAmber}>
                          <Text style={styles.triggerAmberText}>Mingguan: {d.countMinggu}x</Text>
                        </View>
                      )}
                      {d.is30Days && (
                        <View style={styles.triggerRed}>
                          <Text style={styles.triggerRedText}>30 Hari: {d.count30Days}x</Text>
                        </View>
                      )}
                      {d.isBulanan && (
                        <View style={styles.triggerRed}>
                          <Text style={styles.triggerRedText}>Bulanan: {d.countBulan}x</Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.violationCountsRow}>
                      <View style={styles.miniAmber}>
                        <Text style={styles.miniAmberText}>Telat: {d.jmlTerlambat}</Text>
                      </View>
                      <View style={styles.miniRed}>
                        <Text style={styles.miniRedText}>Bolos: {d.jmlBolos}</Text>
                      </View>
                      <View style={styles.miniRed}>
                        <Text style={styles.miniRedText}>Alfa: {d.jmlAlfa}</Text>
                      </View>
                      <View style={styles.miniNeutral}>
                        <Text style={styles.miniNeutralText}>Total: {d.totalPelanggaran}x</Text>
                      </View>
                    </View>

                    <View style={styles.violatorActionRow}>
                      <TouchableOpacity
                        onPress={() => setSelectedViolator(d)}
                        style={styles.actionBtnOutline}
                        activeOpacity={0.8}
                      >
                        <Eye size={14} color="#1A1818" />
                        <Text style={styles.actionBtnOutlineText}>Log</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => handleCetakSuratPeringatan(d)}
                        style={styles.actionBtnBrand}
                        activeOpacity={0.8}
                      >
                        <Printer size={14} color="#1E257F" />
                        <Text style={styles.actionBtnBrandText}>Surat</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => sendSPWA(d)}
                        style={styles.actionBtnEmerald}
                        activeOpacity={0.8}
                      >
                        <Send size={14} color="#FFFFFF" />
                        <Text style={styles.actionBtnEmeraldText}>Kirim WA</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>

      {/* BOTTOM SHEET: DETAIL LOG PELANGGARAN (Standar SKILL.md 4H) */}
      <Modal
        visible={Boolean(selectedViolator)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedViolator(null)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity
            style={styles.sheetDismissArea}
            activeOpacity={1}
            onPress={() => setSelectedViolator(null)}
          />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <View style={styles.flexOne}>
                <Text style={styles.sheetEyebrow}>
                  LOG PELANGGARAN • KELAS {selectedViolator?.kelas}
                </Text>
                <Text style={styles.sheetTitle} numberOfLines={1}>
                  {selectedViolator?.nama}
                </Text>
                <Text style={styles.sheetSub}>
                  NIPD: {selectedViolator?.nipd}
                  {selectedViolator?.wa_ortu ? ` • WA: ${selectedViolator?.wa_ortu}` : ''}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setSelectedViolator(null)}
                style={styles.sheetCloseBtn}
                hitSlop={8}
              >
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <View style={styles.sheetSummaryRow}>
              <View style={styles.sheetSummaryBox}>
                <Text style={styles.sheetSummaryLabel}>TERLAMBAT</Text>
                <Text style={[styles.sheetSummaryValue, { color: '#92400E' }]}>
                  {selectedViolator?.jmlTerlambat || 0}
                </Text>
              </View>
              <View style={styles.sheetSummaryBox}>
                <Text style={styles.sheetSummaryLabel}>BOLOS</Text>
                <Text style={[styles.sheetSummaryValue, { color: '#B91C1C' }]}>
                  {selectedViolator?.jmlBolos || 0}
                </Text>
              </View>
              <View style={styles.sheetSummaryBox}>
                <Text style={styles.sheetSummaryLabel}>ALFA</Text>
                <Text style={[styles.sheetSummaryValue, { color: '#B91C1C' }]}>
                  {selectedViolator?.jmlAlfa || 0}
                </Text>
              </View>
            </View>

            <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetScrollBody}>
              <Text style={styles.sheetListHeading}>Riwayat Kejadian Terdata</Text>
              {selectedViolator?.violationsList && selectedViolator.violationsList.length > 0 ? (
                selectedViolator.violationsList.map((v: any, idx: number) => {
                  const isTelat = v.status === 'Terlambat';
                  return (
                    <View key={idx} style={[styles.logItemRow, idx > 0 && styles.rowDivider]}>
                      <View style={styles.flexOne}>
                        <Text style={styles.logItemDate}>{v.tanggal}</Text>
                        <Text style={styles.logItemTime}>
                          Jam: {v.waktu_masuk ? v.waktu_masuk.substring(0, 5) : '-'} s.d.{' '}
                          {v.waktu_pulang ? v.waktu_pulang.substring(0, 5) : '-'}
                        </Text>
                        {v.alasan && v.alasan !== '-' ? (
                          <Text style={styles.logItemAlasan}>{v.alasan}</Text>
                        ) : null}
                      </View>
                      <View style={[styles.logTag, isTelat ? styles.miniAmber : styles.miniRed]}>
                        <Text style={isTelat ? styles.miniAmberText : styles.miniRedText}>
                          {v.status}
                        </Text>
                      </View>
                    </View>
                  );
                })
              ) : (
                <Text style={styles.emptyDesc}>Tidak ada rincian riwayat.</Text>
              )}
            </ScrollView>

            <View
              style={[
                styles.sheetFooter,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              <TouchableOpacity
                onPress={() => {
                  const s = selectedViolator;
                  setSelectedViolator(null);
                  handleCetakSuratPeringatan(s);
                }}
                style={styles.actionBtnBrand}
                activeOpacity={0.8}
              >
                <Printer size={15} color="#1E257F" />
                <Text style={styles.actionBtnBrandText}>Cetak Surat</Text>
              </TouchableOpacity>

              {selectedViolator?.wa_ortu ? (
                <TouchableOpacity
                  onPress={() => {
                    const s = selectedViolator;
                    setSelectedViolator(null);
                    sendSPWA(s);
                  }}
                  style={styles.actionBtnEmerald}
                  activeOpacity={0.8}
                >
                  <Send size={15} color="#FFFFFF" />
                  <Text style={styles.actionBtnEmeraldText}>Kirim WA</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                onPress={() => setSelectedViolator(null)}
                style={styles.actionBtnOutline}
                activeOpacity={0.8}
              >
                <Text style={styles.actionBtnOutlineText}>Tutup</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* FLOATING CENTER OVERLAY HASIL SCAN & LOADING */}
      <Modal
        visible={(Boolean(scanResult) || isProcessing) && currentTab === 'scan'}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setScanResult(null);
          setScanned(false);
          setIsProcessing(false);
        }}
      >
        <TouchableOpacity
          style={styles.floatingCenterOverlay}
          activeOpacity={1}
          onPress={() => {
            if (!isProcessing) {
              setScanResult(null);
              setScanned(false);
            }
          }}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ width: '100%', maxWidth: 360, alignItems: 'center' }}
          >
            {isProcessing ? (
              <Animatable.View animation="zoomIn" duration={250} style={styles.floatingLoadingCard}>
                <ActivityIndicator size="large" color="#1E257F" style={{ marginBottom: 14 }} />
                <Text style={styles.floatingLoadingTitle}>Memproses Presensi Siswa...</Text>
                <Text style={styles.floatingLoadingSubtitle}>
                  Menyimpan catatan presensi ke sistem
                </Text>
              </Animatable.View>
            ) : scanResult ? (
              (() => {
                const theme = SCAN_RESULT_THEME[scanResult.type];
                const ResultIcon = theme.Icon;
                const isHadirStatus = Boolean(scanResult.status?.includes('Hadir'));
                return (
                  <Animatable.View
                    key={scanResult.id || scanResult.title + (scanResult.nama || '')}
                    animation="zoomIn"
                    duration={300}
                    style={[styles.floatingResultCard, { borderColor: theme.border }]}
                  >
                    <View style={styles.floatingIconContainer}>
                      <ResultIcon size={54} color={theme.iconColor} />
                    </View>

                    <Text style={[styles.floatingResultTitle, { color: theme.title }]}>
                      {scanResult.title}
                    </Text>

                    {scanResult.nama ? (
                      <Text style={styles.floatingNamaSiswa} numberOfLines={2}>
                        {scanResult.nama}
                      </Text>
                    ) : null}

                    <View style={styles.floatingMetaRow}>
                      {scanResult.kelas ? (
                        <View style={styles.floatingMetaBadge}>
                          <Text style={styles.floatingMetaBadgeText}>Kelas {scanResult.kelas}</Text>
                        </View>
                      ) : null}
                      {scanResult.status ? (
                        <View
                          style={[
                            styles.floatingMetaBadge,
                            { backgroundColor: isHadirStatus ? '#ECFDF5' : '#FFFBEB' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.floatingMetaBadgeText,
                              { color: isHadirStatus ? '#047857' : '#92400E' },
                            ]}
                          >
                            {scanResult.status}
                          </Text>
                        </View>
                      ) : null}
                      {scanResult.waktu ? (
                        <View style={styles.floatingTimeBadge}>
                          <Clock size={13} color="#1E257F" style={{ marginRight: 4 }} />
                          <Text style={styles.floatingTimeText}>{scanResult.waktu} WIB</Text>
                        </View>
                      ) : null}
                    </View>

                    {scanResult.message ? (
                      <Text style={styles.floatingMessageText}>{scanResult.message}</Text>
                    ) : null}
                  </Animatable.View>
                );
              })()
            ) : null}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  flexOne: {
    flex: 1,
  },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: GOLDEN.space.md,
    paddingBottom: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  headerIconBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -GOLDEN.space.xs,
  },
  headerTextWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: GOLDEN.text.md,
    lineHeight: GOLDEN.leading.md,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  headerSubtitle: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#E0E7FF',
    marginTop: GOLDEN.space['2xs'],
  },
  headerActionBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBarWrap: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  tabBarContent: {
    paddingHorizontal: GOLDEN.space.sm,
    gap: GOLDEN.space['2xs'],
  },
  tabItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    gap: GOLDEN.space.xs,
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
    minHeight: 46,
  },
  tabItemActive: {
    borderBottomColor: '#1E257F',
  },
  tabItemActiveDanger: {
    borderBottomColor: '#B91C1C',
  },
  tabItemText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#6C757D',
  },
  tabItemTextActive: {
    color: '#1E257F',
  },
  tabItemTextDanger: {
    color: '#B91C1C',
  },
  tabBadge: {
    backgroundColor: '#DC2626',
    borderRadius: GOLDEN.radius.pill,
    minWidth: 20,
    height: 20,
    paddingHorizontal: GOLDEN.space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeText: {
    color: '#FFFFFF',
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '800',
  },
  scanScrollContent: {
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.md,
    alignItems: 'center',
  },
  scheduleCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  scheduleIconBox: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
  },
  scheduleSub: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
    marginTop: GOLDEN.space['2xs'],
    fontVariant: ['tabular-nums'],
  },
  permissionCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.lg,
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  permissionTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
  },
  permissionDesc: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
    textAlign: 'center',
  },
  cameraCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  cameraWrapper: {
    width: '100%',
    maxWidth: 340,
    height: 370,
    borderRadius: GOLDEN.radius.lg,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#000000',
  },
  cameraFloatingFlipBtn: {
    position: 'absolute',
    top: GOLDEN.space.sm,
    right: GOLDEN.space.sm,
    zIndex: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  overlayContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  maskRow: {
    flex: 1,
  },
  maskCenterRow: {
    flexDirection: 'row',
    height: 220,
  },
  maskSide: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  transparentHole: {
    width: 220,
    height: 220,
    backgroundColor: 'transparent',
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: GOLDEN.space.lg,
    height: GOLDEN.space.lg,
    borderColor: '#84D43F',
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: GOLDEN.radius.md,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: GOLDEN.radius.md,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: GOLDEN.radius.md,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: GOLDEN.radius.md,
  },
  scanLaser: {
    width: '100%',
    height: 2,
    backgroundColor: '#84D43F',
  },
  scanStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    paddingHorizontal: GOLDEN.space.sm,
  },
  scanReadyDot: {
    width: 8,
    height: 8,
    borderRadius: GOLDEN.radius.pill,
    backgroundColor: '#059669',
  },
  scanStatusText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '600',
    color: '#6C757D',
  },
  listContainer: {
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.md,
  },
  manualHeaderStack: {
    gap: GOLDEN.space.sm,
    marginBottom: GOLDEN.space['2xs'],
  },
  whiteCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  cardRowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: GOLDEN.space.sm,
  },
  rowCenterGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
  },
  cardSectionLabel: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
  },
  cardHeading: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
  },
  secondaryPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
  },
  secondaryPillText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1E257F',
  },
  fieldLabel: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#475569',
    marginTop: GOLDEN.space['2xs'],
  },
  fieldLabelNoTop: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#475569',
  },
  chipRow: {
    gap: GOLDEN.space.xs,
    paddingVertical: GOLDEN.space['2xs'],
  },
  statusChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GOLDEN.space.xs,
  },
  filterChip: {
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    minHeight: GOLDEN.space.xl,
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  filterChipText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  inputField: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#1A1818',
  },
  primaryBtn: {
    width: '100%',
    backgroundColor: '#1E257F',
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.md,
    borderRadius: GOLDEN.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  primaryBtnDisabled: {
    backgroundColor: '#CBD5E1',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
  },
  exportExcelBtn: {
    width: '100%',
    backgroundColor: '#059669',
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.md,
    borderRadius: GOLDEN.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  exportExcelBtnDisabled: {
    opacity: 0.65,
  },
  exportExcelBtnText: {
    color: '#FFFFFF',
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
  },
  selectAllBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.xs,
  },
  selectAllTouch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
  },
  selectAllText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
  },
  countMetaText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '600',
    color: '#6C757D',
  },
  siswaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#E2E8F0',
  },
  siswaRowFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: GOLDEN.radius.lg,
    borderTopRightRadius: GOLDEN.radius.lg,
  },
  siswaRowLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: GOLDEN.radius.lg,
    borderBottomRightRadius: GOLDEN.radius.lg,
  },
  siswaRowSelected: {
    backgroundColor: '#F5F6FF',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: GOLDEN.radius.sm,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  siswaName: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
  },
  siswaSub: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
  },
  selectedTag: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    borderRadius: GOLDEN.radius.pill,
  },
  selectedTagText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#1E257F',
  },
  segmentTrack: {
    flexDirection: 'row',
    backgroundColor: '#F1F3F5',
    borderRadius: GOLDEN.radius.md,
    padding: GOLDEN.space['2xs'],
    gap: GOLDEN.space['2xs'],
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: GOLDEN.radius.sm,
    minHeight: GOLDEN.space.xl,
  },
  segmentBtnActive: {
    backgroundColor: '#1E257F',
  },
  segmentText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#6C757D',
  },
  segmentTextActive: {
    color: '#FFFFFF',
  },
  navigatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: GOLDEN.space['2xs'],
    minHeight: GOLDEN.space.xl,
  },
  navArrowBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: GOLDEN.radius.sm,
  },
  navLabelContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GOLDEN.space.xs,
  },
  navLabelText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1E257F',
  },
  resetNavBtn: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    minHeight: GOLDEN.space.xl,
    justifyContent: 'center',
    borderRadius: GOLDEN.radius.sm,
  },
  resetNavBtnText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#1E257F',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: GOLDEN.space.sm,
  },
  pickerWrapper: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    height: 48,
    justifyContent: 'center',
  },
  semesterInfoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECEEFF',
    padding: GOLDEN.space.sm,
    borderRadius: GOLDEN.radius.md,
    gap: GOLDEN.space.xs,
  },
  semesterInfoText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#1E257F',
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
    gap: GOLDEN.space.xs,
  },
  searchInput: {
    flex: 1,
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#1A1818',
    paddingVertical: GOLDEN.space.sm,
  },
  kpiGridWrap: {
    gap: GOLDEN.space.sm,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    elevation: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
  },
  kpiCardFull: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
  },
  kpiCardSelected: {
    borderColor: '#1E257F',
    borderWidth: 1.5,
    backgroundColor: '#F8F9FF',
  },
  kpiLabel: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#6C757D',
    letterSpacing: 0.4,
  },
  kpiValue: {
    fontSize: GOLDEN.text.lg,
    lineHeight: GOLDEN.leading.lg,
    fontWeight: '800',
    marginTop: GOLDEN.space['2xs'],
    fontVariant: ['tabular-nums'],
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  sectionHeader: {
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: GOLDEN.space.sm,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    flex: 1,
  },
  sectionIconBox: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
  },
  sectionSubtitle: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  dimmed: {
    opacity: 0.55,
  },
  rekapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
    backgroundColor: '#FFFFFF',
  },
  loadMoreWrap: {
    padding: GOLDEN.space.md,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    alignItems: 'center',
  },
  rekapName: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
  },
  rekapSub: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
    marginTop: GOLDEN.space['2xs'],
  },
  rekapDate: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    color: '#64748B',
    marginTop: GOLDEN.space['2xs'],
  },
  rekapRightCol: {
    alignItems: 'flex-end',
    gap: GOLDEN.space['2xs'],
  },
  statusPill: {
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    borderRadius: GOLDEN.radius.pill,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
  },
  timeSubText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    color: '#475569',
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  alasanSubText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    color: '#6C757D',
    maxWidth: 120,
  },
  alertInfoCard: {
    backgroundColor: '#FEF2F2',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
  },
  alertInfoHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: GOLDEN.space.sm,
  },
  alertIconBox: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertInfoTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#991B1B',
  },
  alertInfoDesc: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#991B1B',
    marginTop: GOLDEN.space['2xs'],
  },
  alertRefreshBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
  },
  alertRefreshBtnText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#B91C1C',
  },
  rollingInfoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.sm,
    borderRadius: GOLDEN.radius.md,
    gap: GOLDEN.space.xs,
  },
  rollingInfoText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#92400E',
    fontWeight: '600',
    flex: 1,
  },
  rollingDangerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.sm,
    borderRadius: GOLDEN.radius.md,
    gap: GOLDEN.space.xs,
  },
  rollingDangerText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#B91C1C',
    fontWeight: '600',
    flex: 1,
  },
  violatorStack: {
    gap: GOLDEN.space.sm,
  },
  violatorCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  violatorTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: GOLDEN.space.sm,
  },
  violatorName: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
  },
  violatorSub: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
    marginTop: GOLDEN.space['2xs'],
  },
  violatorWa: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#047857',
    fontWeight: '600',
    marginTop: GOLDEN.space['2xs'],
  },
  violatorWaMuted: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#64748B',
    marginTop: GOLDEN.space['2xs'],
  },
  spLevelBadge: {
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    borderRadius: GOLDEN.radius.pill,
    borderWidth: 1,
  },
  spLevelDanger: {
    backgroundColor: '#DC2626',
    borderColor: '#DC2626',
  },
  spLevelWarning: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  spLevelBadgeText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
  },
  spLevelDangerText: {
    color: '#FFFFFF',
  },
  spLevelWarningText: {
    color: '#92400E',
  },
  triggerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GOLDEN.space.xs,
  },
  triggerAmber: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space['2xs'],
    borderRadius: GOLDEN.radius.sm,
  },
  triggerAmberText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#92400E',
  },
  triggerRed: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space['2xs'],
    borderRadius: GOLDEN.radius.sm,
  },
  triggerRedText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#B91C1C',
  },
  violationCountsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
  },
  miniAmber: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space['2xs'],
    borderRadius: GOLDEN.radius.sm,
  },
  miniAmberText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#92400E',
  },
  miniRed: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space['2xs'],
    borderRadius: GOLDEN.radius.sm,
  },
  miniRedText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#B91C1C',
  },
  miniNeutral: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space['2xs'],
    borderRadius: GOLDEN.radius.sm,
    marginLeft: 'auto',
  },
  miniNeutralText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#1A1818',
  },
  violatorActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: GOLDEN.space.xs,
    paddingTop: GOLDEN.space.sm,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  actionBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    gap: GOLDEN.space.xs,
  },
  actionBtnOutlineText: {
    color: '#1A1818',
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
  },
  actionBtnBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    gap: GOLDEN.space.xs,
  },
  actionBtnBrandText: {
    color: '#1E257F',
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
  },
  actionBtnEmerald: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    gap: GOLDEN.space.xs,
  },
  actionBtnEmeraldText: {
    color: '#FFFFFF',
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: GOLDEN.space.xl,
    paddingHorizontal: GOLDEN.space.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    paddingVertical: GOLDEN.space.xl,
    paddingHorizontal: GOLDEN.space.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
    marginTop: GOLDEN.space.sm,
  },
  emptyDesc: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
    textAlign: 'center',
    marginTop: GOLDEN.space.xs,
  },
  skeletonList: {
    paddingHorizontal: GOLDEN.space.md,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.md,
  },
  skeletonBoxSq: {
    width: 22,
    height: 22,
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#E2E8F0',
  },
  skeletonLine: {
    height: 10,
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#E2E8F0',
  },
  skeletonBadge: {
    width: 68,
    height: 26,
    borderRadius: GOLDEN.radius.pill,
    backgroundColor: '#E2E8F0',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  sheetDismissArea: {
    flex: 1,
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: GOLDEN.radius.xl,
    borderTopRightRadius: GOLDEN.radius.xl,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  sheetHeader: {
    backgroundColor: '#1E257F',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: GOLDEN.space.sm,
  },
  sheetEyebrow: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#C7D2FE',
    letterSpacing: 0.5,
  },
  sheetTitle: {
    fontSize: GOLDEN.text.md,
    lineHeight: GOLDEN.leading.md,
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: GOLDEN.space['2xs'],
  },
  sheetSub: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#E0E7FF',
    marginTop: GOLDEN.space['2xs'],
  },
  sheetCloseBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSummaryRow: {
    flexDirection: 'row',
    gap: GOLDEN.space.sm,
    padding: GOLDEN.space.md,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  sheetSummaryBox: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingVertical: GOLDEN.space.sm,
    alignItems: 'center',
  },
  sheetSummaryLabel: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#6C757D',
  },
  sheetSummaryValue: {
    fontSize: GOLDEN.text.md,
    lineHeight: GOLDEN.leading.md,
    fontWeight: '800',
    marginTop: GOLDEN.space['2xs'],
    fontVariant: ['tabular-nums'],
  },
  sheetScroll: {
    maxHeight: 300,
  },
  sheetScrollBody: {
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
  },
  sheetListHeading: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
    marginBottom: GOLDEN.space.sm,
  },
  logItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: GOLDEN.space.sm,
    gap: GOLDEN.space.sm,
  },
  logItemDate: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
  },
  logItemTime: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
    marginTop: GOLDEN.space['2xs'],
    fontVariant: ['tabular-nums'],
  },
  logItemAlasan: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#475569',
    marginTop: GOLDEN.space['2xs'],
  },
  logTag: {
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    borderRadius: GOLDEN.radius.sm,
  },
  sheetFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.md,
    paddingTop: GOLDEN.space.md,
    backgroundColor: '#F8F9FA',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  floatingCenterOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: GOLDEN.space.lg,
    zIndex: 99999,
    elevation: 25,
  },
  floatingLoadingCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.xl,
    padding: GOLDEN.space.lg,
    alignItems: 'center',
    elevation: 12,
  },
  floatingLoadingTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1E257F',
    marginBottom: GOLDEN.space['2xs'],
  },
  floatingLoadingSubtitle: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
  },
  floatingResultCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.xl,
    padding: GOLDEN.space.lg,
    alignItems: 'center',
    borderWidth: 2,
    elevation: 16,
  },
  floatingIconContainer: {
    marginBottom: GOLDEN.space.sm,
  },
  floatingResultTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '800',
    letterSpacing: 0.4,
    textAlign: 'center',
    marginBottom: GOLDEN.space.xs,
  },
  floatingNamaSiswa: {
    fontSize: GOLDEN.text.md,
    lineHeight: GOLDEN.leading.md,
    fontWeight: '700',
    color: '#1A1818',
    textAlign: 'center',
    marginBottom: GOLDEN.space.sm,
  },
  floatingMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: GOLDEN.space.xs,
    marginBottom: GOLDEN.space.sm,
  },
  floatingMetaBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    borderRadius: GOLDEN.radius.pill,
  },
  floatingMetaBadgeText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#334155',
  },
  floatingTimeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    borderRadius: GOLDEN.radius.pill,
  },
  floatingTimeText: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#1E257F',
  },
  floatingMessageText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#475569',
    textAlign: 'center',
  },
  holidayBlockCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: GOLDEN.radius.lg,
    padding: GOLDEN.space.lg,
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  holidayIconCircle: {
    width: 56,
    height: 56,
    borderRadius: GOLDEN.radius.lg,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  holidayBlockTitle: {
    fontSize: GOLDEN.text.base,
    fontWeight: '700',
    color: '#991B1B',
    textAlign: 'center',
  },
  holidayBlockDesc: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#B91C1C',
    textAlign: 'center',
  },
  holidayManageBtn: {
    marginTop: 4,
    minHeight: GOLDEN.space.xl,
    paddingHorizontal: GOLDEN.space.md,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  holidayManageBtnText: {
    fontSize: GOLDEN.text.sm,
    fontWeight: '700',
    color: '#991B1B',
  },
  holidayBannerCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: GOLDEN.space.sm,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: GOLDEN.radius.lg,
    padding: 14,
  },
  holidayBannerTitle: {
    fontSize: GOLDEN.text.sm,
    fontWeight: '700',
    color: '#991B1B',
  },
  holidayBannerDesc: {
    fontSize: 12,
    lineHeight: 18,
    color: '#B91C1C',
    marginTop: 2,
  },
});
