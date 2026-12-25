import { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  Clock,
  Search,
  QrCode,
  CheckCircle,
  AlertCircle,
  Calendar,
  Edit3,
  XCircle,
  FileText,
  Settings,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Printer,
  Send,
  Eye,
  X,
  ShieldAlert,
  CalendarDays,
  CalendarOff,
  Sparkles,
  RefreshCw,
  SwitchCamera,
  Camera,
  Loader2,
  RotateCcw,
  Users,
  Info,
  FileSpreadsheet,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { Html5QrcodeSupportedFormats, Html5Qrcode } from 'html5-qrcode';
import CryptoJS from 'crypto-js';
import { Link } from 'react-router-dom';
import { getLocalDate } from '../utils/dateUtils';
import KopSurat from '../components/KopSurat';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { exportRekapPresensiSiswaExcel } from '../utils/presensiSiswaExcel';
import {
  DEFAULT_PENGATURAN_HARI_PRESENSI,
  fetchPengaturanHariPresensi,
  checkHariLibur,
  getJamPulangEfektif,
} from '../utils/presensiHariHelper';

const MAIN_TABS = [
  { id: 'scan', label: 'Scan QR', Icon: QrCode },
  { id: 'manual', label: 'Input Manual', Icon: Edit3 },
  { id: 'rekap', label: 'Rekap Data', Icon: FileText },
  { id: 'peringatan', label: 'Peringatan Disiplin', Icon: ShieldAlert },
];

const REKAP_MODES = [
  { id: 'harian', label: 'Harian' },
  { id: 'mingguan', label: 'Mingguan' },
  { id: 'bulanan', label: 'Bulanan' },
  { id: 'semester', label: 'Semester' },
];

const PERINGATAN_MODES = [
  { id: 'semua', label: 'Semua Peringatan' },
  { id: '7_hari', label: '7 Hari Terakhir (≥ 3x)' },
  { id: 'mingguan', label: 'Mingguan (≥ 3x)' },
  { id: '30_hari', label: '30 Hari Terakhir (≥ 6x)' },
  { id: 'bulanan', label: 'Bulanan (≥ 6x)' },
];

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

const TIPE_DEFAULTS = {
  reguler: { masuk: '07:00', pulang: '13:00', label: 'Hari Reguler' },
  ramadhan: { masuk: '07:30', pulang: '11:30', label: 'Bulan Ramadhan' },
  spesial: { masuk: '08:00', pulang: '11:00', label: 'Hari Spesial/Event' },
};

const STATUS_OPTIONS = ['Hadir', 'Dispensasi', 'Terlambat', 'Sakit', 'Izin', 'Bolos', 'Alfa'];

function classifyRekapStatus(status) {
  const st = (status || '').toLowerCase();
  if (st.includes('dispensasi')) return 'Dispensasi';
  if (st.includes('terlambat')) return 'Terlambat';
  if (st.includes('hadir')) return 'Hadir';
  if (st.includes('sakit')) return 'Sakit';
  if (st.includes('izin')) return 'Izin';
  if (st.includes('bolos')) return 'Bolos';
  return 'Alfa';
}

const REKAP_BADGE_MAP = {
  Hadir: { className: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle },
  Dispensasi: { className: 'bg-primaryContainer text-primary border-primary/20', Icon: Sparkles },
  Terlambat: { className: 'bg-amber-50 text-amber-800 border-amber-200', Icon: Clock },
  Sakit: { className: 'bg-amber-50 text-amber-800 border-amber-200', Icon: AlertCircle },
  Izin: { className: 'bg-primaryContainer text-primary border-primary/20', Icon: AlertCircle },
  Bolos: { className: 'bg-red-50 text-red-700 border-red-200', Icon: XCircle },
  Alfa: { className: 'bg-red-50 text-red-700 border-red-200', Icon: XCircle },
};

const getRekapBadgeMeta = (status) => REKAP_BADGE_MAP[classifyRekapStatus(status)];

/**
 * Mengambil seluruh baris presensi_siswa pada rentang tanggal secara berpaginasi (bebas limit 1000 baris Supabase).
 */
async function fetchAllPresensiRange({
  startDate,
  endDate,
  selectCols = '*',
  statuses = null,
  nipds = null,
}) {
  const PAGE_SIZE = 1000;
  const allRows = [];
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

    if (statuses?.length) query = query.in('status', statuses);
    if (nipds?.length && nipds.length <= 200) query = query.in('nipd', nipds);

    const { data, error } = await query;
    if (error) throw error;

    const chunk = data || [];
    allRows.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return allRows;
}

const timeToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const [h, m] = timeStr.split(':').map((n) => parseInt(n, 10));
  return h * 60 + m;
};

const getWeekRangeByOffset = (offset = 0) => {
  const today = new Date();
  const dayOfWeek = today.getDay() || 7;
  const monday = new Date(today);
  monday.setDate(today.getDate() - dayOfWeek + 1 + offset * 7);
  const saturday = new Date(monday);
  saturday.setDate(monday.getDate() + 5);
  return { monday, saturday, startStr: getLocalDate(monday), endStr: getLocalDate(saturday) };
};

const formatWeekRangeLabel = (offset) => {
  const { monday, saturday } = getWeekRangeByOffset(offset);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${monday.getDate()} ${months[monday.getMonth()]} - ${saturday.getDate()} ${months[saturday.getMonth()]} ${saturday.getFullYear()}`;
};

export default function PresensiSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const mainTabRefs = useRef({});

  const [currentTab, setCurrentTab] = useState('scan');
  const [tanggal, setTanggal] = useState(getLocalDate());
  const [isProcessing, setIsProcessing] = useState(false);
  const isProcessingRef = useRef(false);

  const [tipeHari, setTipeHari] = useState('reguler');
  const [jamMasuk, setJamMasuk] = useState('07:00');
  const [baseJamPulang, setBaseJamPulang] = useState('13:00');
  const [jamPulang, setJamPulang] = useState('13:00');
  const [masterOpsi, setMasterOpsi] = useState([]);
  const [pengaturanHari, setPengaturanHari] = useState(DEFAULT_PENGATURAN_HARI_PRESENSI);
  const [isPengaturanHariLoaded, setIsPengaturanHariLoaded] = useState(false);

  const holidayInfo = useMemo(
    () => checkHariLibur(tanggal, pengaturanHari),
    [tanggal, pengaturanHari]
  );

  const [siswaList, setSiswaList] = useState([]);
  const [isManualLoading, setIsManualLoading] = useState(false);
  const [hasLoadedManual, setHasLoadedManual] = useState(false);
  const [manualKelas, setManualKelas] = useState('');
  const [manualStatus, setManualStatus] = useState('Sakit');
  const [manualAlasan, setManualAlasan] = useState('');
  const [manualSearch, setManualSearch] = useState('');
  const [selectedSiswaIds, setSelectedSiswaIds] = useState([]);
  const [availableKelas, setAvailableKelas] = useState([]);

  const nowMonth = new Date().getMonth() + 1;
  const nowYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 5 }, (_, i) => nowYear - i);

  const [rekapFilterMode, setRekapFilterMode] = useState('harian');
  const [rekapTanggal, setRekapTanggal] = useState(getLocalDate());
  const [rekapWeekOffset, setRekapWeekOffset] = useState(0);
  const [rekapBulan, setRekapBulan] = useState(nowMonth);
  const [rekapTahun, setRekapTahun] = useState(nowYear);
  const [rekapSemester, setRekapSemester] = useState(nowMonth >= 7 ? 'ganjil' : 'genap');
  const [rekapTahunSemester, setRekapTahunSemester] = useState(nowYear);
  const [rekapFilterKelas, setRekapFilterKelas] = useState('');
  const [rekapFilterStatus, setRekapFilterStatus] = useState('');
  const [rekapSearch, setRekapSearch] = useState('');
  const [rekapData, setRekapData] = useState([]);
  const [visibleRekapLimit, setVisibleRekapLimit] = useState(100);
  const [isRekapLoading, setIsRekapLoading] = useState(false);
  const [hasLoadedRekap, setHasLoadedRekap] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  const [peringatanFilterMode, setPeringatanFilterMode] = useState('semua');
  const [peringatanWeekOffset, setPeringatanWeekOffset] = useState(0);
  const [peringatanBulan, setPeringatanBulan] = useState(new Date().getMonth() + 1);
  const [peringatanTahun, setPeringatanTahun] = useState(new Date().getFullYear());
  const [peringatanFilterKelas, setPeringatanFilterKelas] = useState('');
  const [peringatanFilterKategori, setPeringatanFilterKategori] = useState('semua');
  const [peringatanSearch, setPeringatanSearch] = useState('');
  const [peringatanList, setPeringatanList] = useState([]);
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
  const [selectedViolator, setSelectedViolator] = useState(null);
  const [suratPeringatanModal, setSuratPeringatanModal] = useState(null);
  const [dataGuruBk, setDataGuruBk] = useState({ nama: '', nipLabel: '' });
  const [waliKelasMap, setWaliKelasMap] = useState({});
  const [isSendingWa, setIsSendingWa] = useState(false);

  const [dataLembaga, setDataLembaga] = useState({
    nama_lembaga: 'SMP IT Hidayatul Mubtadi-ien',
    npsn: '70004822',
    alamat: 'Dusun Sukaseneng RT 025 RW 010 Desa Compreng Kec. Compreng Kab. Subang',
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

  const fetchMasterOpsi = async () => {
    try {
      const [jamRes, hariRes] = await Promise.all([
        supabase.from('master_jam_presensi').select('*').order('id', { ascending: true }),
        fetchPengaturanHariPresensi(supabase),
      ]);
      const loadedHari = hariRes.data;
      setPengaturanHari(loadedHari);

      if (!jamRes.error && jamRes.data && jamRes.data.length > 0) {
        setMasterOpsi(jamRes.data);
        const active = jamRes.data.find((d) => d.is_active) || jamRes.data[0];
        if (active) {
          const basePulang = (active.jam_pulang || '13:00').substring(0, 5);
          setTipeHari(active.id.toString());
          setJamMasuk((active.jam_masuk || '07:00').substring(0, 5));
          setBaseJamPulang(basePulang);
          setJamPulang(getJamPulangEfektif(tanggal, basePulang, loadedHari));
        }
      } else {
        setJamPulang(getJamPulangEfektif(tanggal, '13:00', loadedHari));
      }
    } catch (err) {
      console.log('Using default fallback:', err);
    } finally {
      setIsPengaturanHariLoaded(true);
    }
  };

  useEffect(() => {
    fetchMasterOpsi();
  }, []);

  useEffect(() => {
    setJamPulang(getJamPulangEfektif(tanggal, baseJamPulang, pengaturanHari));
  }, [tanggal, baseJamPulang, pengaturanHari]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (suratPeringatanModal) setSuratPeringatanModal(null);
      else if (selectedViolator) setSelectedViolator(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedViolator, suratPeringatanModal]);

  const fetchLembagaAndKepsek = async () => {
    try {
      const { data: lemb } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
      if (lemb) setDataLembaga(lemb);

      let kepsekGuru = null;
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
        const nipLabel =
          kepsekGuru.nip && kepsekGuru.nip !== '-'
            ? `NIP. ${kepsekGuru.nip}`
            : kepsekGuru.niy && kepsekGuru.niy !== '-'
              ? `NIY. ${kepsekGuru.niy}`
              : kepsekGuru.nuptk && kepsekGuru.nuptk !== '-'
                ? `NUPTK. ${kepsekGuru.nuptk}`
                : '';

        setDataKepsek({
          nama: kepsekGuru.nama || lemb?.kepala_sekolah || 'Abdul Manaf, S.Pd',
          nip: kepsekGuru.nip || '',
          nuptk: kepsekGuru.nuptk || '',
          niy: kepsekGuru.niy || '',
          nipLabel,
        });
      } else if (lemb?.kepala_sekolah) {
        const hasNip = lemb.nip_kepsek && lemb.nip_kepsek !== '-';
        setDataKepsek({
          nama: lemb.kepala_sekolah,
          nip: hasNip ? lemb.nip_kepsek : '',
          nuptk: '',
          niy: '',
          nipLabel: hasNip ? `NIP. ${lemb.nip_kepsek}` : '',
        });
      }

      // Ambil Guru BK & Wali Kelas otomatis dari jabatan_guru & data_kelas
      try {
        const formatNipLabel = (g) => {
          if (!g) return '';
          if (g.nip && g.nip !== '-') return `NIP. ${g.nip}`;
          if (g.niy && g.niy !== '-') return `NIY. ${g.niy}`;
          if (g.nuptk && g.nuptk !== '-') return `NUPTK. ${g.nuptk}`;
          return '';
        };

        const [{ data: allJabatan }, { data: allKelas }] = await Promise.all([
          supabase
            .from('jabatan_guru')
            .select('guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, data_guru(id, nama, nip, niy, nuptk, tanggal_keluar)'),
          supabase.from('data_kelas').select('nama_kelas, wali_kelas_nama, wali_kelas_id'),
        ]);

        const activeJabatan = (allJabatan || []).filter((j) => j.data_guru && !j.data_guru.tanggal_keluar);

        const bkRow = activeJabatan.find((j) => {
          const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
            .filter(Boolean)
            .map((r) => String(r).toLowerCase());
          return roles.some((r) => r.includes('guru bk') || r.includes('bimbingan konseling') || /\bbk\b/.test(r));
        });
        if (bkRow?.data_guru) {
          setDataGuruBk({
            nama: bkRow.data_guru.nama || '',
            nipLabel: formatNipLabel(bkRow.data_guru),
          });
        }

        const guruById = {};
        activeJabatan.forEach((j) => {
          if (j.data_guru?.id) guruById[j.data_guru.id] = j.data_guru;
        });

        const nextWaliMap = {};
        (allKelas || []).forEach((k) => {
          if (!k.nama_kelas) return;
          const matchedGuru = k.wali_kelas_id ? guruById[k.wali_kelas_id] : null;
          if (k.wali_kelas_nama || matchedGuru?.nama) {
            nextWaliMap[k.nama_kelas] = {
              nama: k.wali_kelas_nama || matchedGuru?.nama || '',
              nipLabel: formatNipLabel(matchedGuru),
            };
          }
        });

        activeJabatan.forEach((j) => {
          const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
            .filter(Boolean)
            .map((r) => String(r));
          roles.forEach((r) => {
            const match = r.match(/wali\s*kelas\s+(.+)/i);
            if (match && match[1]) {
              const kelasKey = match[1].trim();
              if (!nextWaliMap[kelasKey]) {
                nextWaliMap[kelasKey] = {
                  nama: j.data_guru.nama || '',
                  nipLabel: formatNipLabel(j.data_guru),
                };
              }
            }
          });
        });

        setWaliKelasMap(nextWaliMap);
      } catch (e) {
        console.warn('Gagal fetch Guru BK / Wali Kelas:', e);
      }
    } catch (err) {
      console.error('Error fetching data lembaga/kepsek:', err);
    }
  };

  useEffect(() => {
    fetchLembagaAndKepsek();
    fetchPeringatanData();

    (async () => {
      try {
        const { data } = await supabase
          .from('data_kelas')
          .select('nama_kelas')
          .order('nama_kelas');
        if (data && data.length > 0) {
          setAvailableKelas(data.map((k) => k.nama_kelas));
        } else {
          const { data: siswa } = await supabase
            .from('data_siswa')
            .select('kelas')
            .ilike('status_keaktifan', 'aktif');
          if (siswa) {
            setAvailableKelas([...new Set(siswa.map((s) => s.kelas).filter(Boolean))].sort());
          }
        }
      } catch (err) {
        console.error('Error fetching initial kelas:', err);
      }

      try {
        await supabase
          .from('data_siswa')
          .update({ kelas: 'IX' })
          .ilike('status_keaktifan', 'lulus')
          .is('kelas', null);
      } catch (err) {
        console.error(err);
      }
    })();
  }, []);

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
    peringatanFilterKategori,
  ]);

  useEffect(() => {
    setVisibleRekapLimit(100);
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

  const sendWhatsAppNotification = (nama, kelas, wa_ortu, status, waktu) => {
    try {
      const token = import.meta.env.VITE_FONNTE_TOKEN;
      if (!token) return;
      let noWa = (wa_ortu || '').toString().replace(/\D/g, '');
      if (noWa.startsWith('0')) noWa = '62' + noWa.substring(1);
      if (!noWa || noWa.length < 9) return;

      const uniqueId = Math.random().toString(36).substring(2, 8).toUpperCase();
      const pesan = `*NOTIFIKASI ABSENSI SMP IT HM*\n\nYth. Bapak/Ibu Wali Murid,\nMemberitahukan bahwa ananda:\n\nNama: *${nama}*\nKelas: *${kelas}*\nStatus: *${status}*\nWaktu: *${waktu}*\n\nTerima kasih.\n\n_Ref: ${uniqueId}_`;
      const data = new URLSearchParams();
      data.append('target', noWa);
      data.append('message', pesan);
      data.append('delay', String(Math.floor(Math.random() * 16) + 15));

      fetch('/api/fonnte/send', {
        method: 'POST',
        headers: { Authorization: token },
        body: data,
      }).catch((err) => console.error('Fonnte fetch error:', err));
    } catch (e) {
      console.error('Gagal menyiapkan kirim WA:', e);
    }
  };

  const sendPushNotification = async (nipd, title, body) => {
    try {
      const { data } = await supabase
        .from('user_push_tokens')
        .select('expo_push_token')
        .eq('nipd', nipd)
        .maybeSingle();
      if (!data?.expo_push_token) return;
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
    } catch (e) {
      console.error('Gagal Push Notif:', e);
    }
  };

  const evaluateBolosStatus = (records) => {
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

  const fetchRekapData = async () => {
    setIsRekapLoading(true);
    try {
      let startDateStr = '';
      let endDateStr = '';

      if (rekapFilterMode === 'harian') {
        startDateStr = rekapTanggal;
        endDateStr = rekapTanggal;
      } else if (rekapFilterMode === 'mingguan') {
        ({ startStr: startDateStr, endStr: endDateStr } = getWeekRangeByOffset(rekapWeekOffset));
      } else if (rekapFilterMode === 'bulanan') {
        startDateStr = getLocalDate(new Date(rekapTahun, rekapBulan - 1, 1));
        endDateStr = getLocalDate(new Date(rekapTahun, rekapBulan, 0));
      } else {
        ({ semStart: startDateStr, semEnd: endDateStr } = getRekapSemesterBounds());
      }

      const [rawRows, { data: siswaData }] = await Promise.all([
        fetchAllPresensiRange({ startDate: startDateStr, endDate: endDateStr }),
        supabase.from('data_siswa').select('nipd, nama, kelas, wa_ortu'),
      ]);

      const siswaMap = {};
      (siswaData || []).forEach((s) => {
        siswaMap[s.nipd] = s;
      });

      const finalData = evaluateBolosStatus(rawRows).map((d) => ({
        ...d,
        nama: siswaMap[d.nipd]?.nama || d.nama || 'Siswa Tidak Ditemukan',
        kelas: siswaMap[d.nipd]?.kelas || d.kelas || '-',
        wa_ortu: siswaMap[d.nipd]?.wa_ortu || '',
      }));

      setRekapData(finalData);
    } catch (e) {
      console.error(e);
      Swal.fire('Error', 'Gagal memuat data rekap.', 'error');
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
      if (rekapFilterKelas) siswaQuery = siswaQuery.eq('kelas', rekapFilterKelas);

      const { data: siswaListExport, error: siswaErr } = await siswaQuery;
      if (siswaErr) throw siswaErr;

      if (!siswaListExport || siswaListExport.length === 0) {
        Swal.fire('Informasi', 'Tidak ada data siswa aktif untuk diekspor pada filter ini.', 'info');
        return;
      }

      const scopedNipds = rekapFilterKelas
        ? siswaListExport.map((s) => s.nipd).filter(Boolean)
        : null;

      let monthlyRecords = [];
      let semesterRecords = [];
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

      const fileName = exportRekapPresensiSiswaExcel({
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

      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: `Berhasil mengunduh ${fileName}`,
        showConfirmButton: false,
        timer: 2600,
      });
    } catch (err) {
      console.error('Gagal ekspor Excel rekap presensi:', err);
      Swal.fire('Gagal', `Tidak dapat membuat file Excel: ${err.message || err}`, 'error');
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Filter Kelas + Pencarian dulu -> KPI selalu sinkron dengan Kelas & Pencarian (tanpa terpengaruh klik filter Status)
  const baseFilteredRekap = useMemo(() => {
    const q = rekapSearch.trim().toLowerCase();
    return rekapData.filter((d) => {
      if (rekapFilterKelas && d.kelas !== rekapFilterKelas) return false;
      if (q && !(d.nama || '').toLowerCase().includes(q) && !String(d.nipd || '').includes(q)) {
        return false;
      }
      return true;
    });
  }, [rekapData, rekapFilterKelas, rekapSearch]);

  const rekapStats = useMemo(() => {
    const counts = {
      Hadir: 0,
      Dispensasi: 0,
      Terlambat: 0,
      Sakit: 0,
      Izin: 0,
      Bolos: 0,
      Alfa: 0,
    };
    baseFilteredRekap.forEach((d) => {
      counts[classifyRekapStatus(d.status)] += 1;
    });
    return counts;
  }, [baseFilteredRekap]);

  const displayRekapData = useMemo(() => {
    if (!rekapFilterStatus) return baseFilteredRekap;
    return baseFilteredRekap.filter((d) => classifyRekapStatus(d.status) === rekapFilterStatus);
  }, [baseFilteredRekap, rekapFilterStatus]);

  const visibleRekapData = useMemo(
    () => displayRekapData.slice(0, visibleRekapLimit),
    [displayRekapData, visibleRekapLimit]
  );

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

      const monthStartStr = getLocalDate(new Date(peringatanTahun, peringatanBulan - 1, 1));
      const monthEndStr = getLocalDate(new Date(peringatanTahun, peringatanBulan, 0));
      const { startStr: weekStartStr, endStr: weekEndStr } =
        getWeekRangeByOffset(peringatanWeekOffset);

      const minDate = [start7Str, start30Str, weekStartStr, monthStartStr].sort()[0];
      const maxDate = [todayStr, weekEndStr, monthEndStr].sort().at(-1);

      const [rawPresensi, { data: siswaData, error: errSiswa }] = await Promise.all([
        fetchAllPresensiRange({
          startDate: minDate,
          endDate: maxDate,
          statuses: ['Terlambat', 'Bolos', 'Alfa', 'Hadir (Blm Pulang)'],
        }),
        supabase
          .from('data_siswa')
          .select('nipd, nama, kelas, wa_ortu')
          .ilike('status_keaktifan', 'aktif'),
      ]);

      if (errSiswa) throw errSiswa;

      const siswaMap = {};
      (siswaData || []).forEach((s) => {
        siswaMap[s.nipd] = s;
      });

      const now = new Date();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const pulangMinutes = timeToMinutes(jamPulang);

      const evaluasiList = (rawPresensi || [])
        .map((d) => {
          let st = d.status;
          if (
            st === 'Hadir (Blm Pulang)' &&
            (d.tanggal < todayStr || (d.tanggal === todayStr && currentMinutes > pulangMinutes))
          ) {
            st = 'Bolos';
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

      const violatorMap = {};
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
        const entry = violatorMap[p.nipd];
        if (p.tanggal >= monthStartStr && p.tanggal <= monthEndStr) entry.violationsMonth.push(p);
        if (p.tanggal >= weekStartStr && p.tanggal <= weekEndStr) entry.violationsWeek.push(p);
        if (p.tanggal >= start7Str && p.tanggal <= todayStr) entry.violations7Days.push(p);
        if (p.tanggal >= start30Str && p.tanggal <= todayStr) entry.violations30Days.push(p);
        entry.allViolations.push(p);
      });

      const result = [];
      let mCount = 0;
      let bCount = 0;
      let count7DaysTotal = 0;
      let count30DaysTotal = 0;
      let totalKasus = 0;

      Object.values(violatorMap).forEach((v) => {
        const countMinggu = v.violationsWeek.length;
        const countBulan = v.violationsMonth.length;
        const count7Days = v.violations7Days.length;
        const count30Days = v.violations30Days.length;

        const isMingguan = countMinggu >= 3;
        const isBulanan = countBulan >= 6;
        const is7Days = count7Days >= 3;
        const is30Days = count30Days >= 6;

        if (isMingguan) mCount += 1;
        if (isBulanan) bCount += 1;
        if (is7Days) count7DaysTotal += 1;
        if (is30Days) count30DaysTotal += 1;

        if (!(isMingguan || isBulanan || is7Days || is30Days)) return;

        const vList =
          [v.violations30Days, v.violationsMonth, v.violations7Days, v.violationsWeek].sort(
            (a, b) => b.length - a.length
          )[0] || v.allViolations;

        const jmlTerlambat = vList.filter((x) => x.status === 'Terlambat').length;
        const jmlBolos = vList.filter((x) => x.status === 'Bolos').length;
        const jmlAlfa = vList.filter((x) => x.status === 'Alfa').length;
        totalKasus += vList.length;

        const levelPeringatan =
          isBulanan || is30Days
            ? 'Peringatan Bulanan (≥6x)'
            : 'Peringatan Mingguan (≥3x)';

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
      });

      result.sort((a, b) => b.totalPelanggaran - a.totalPelanggaran);
      setPeringatanList(result);
      setWarningSummary({
        totalSiswa: result.length,
        count7Days: count7DaysTotal,
        count30Days: count30DaysTotal,
        mingguanCount: mCount,
        bulananCount: bCount,
        totalKasus,
      });
    } catch (e) {
      console.error('Gagal fetch data peringatan:', e);
      Swal.fire('Error', 'Gagal memuat data peringatan kedisiplinan.', 'error');
    } finally {
      setIsPeringatanLoading(false);
      setHasLoadedPeringatan(true);
    }
  };

  const displayPeringatanList = useMemo(() => {
    const q = peringatanSearch.toLowerCase();
    return peringatanList.filter((item) => {
      if (peringatanFilterMode === '7_hari' && !item.is7Days) return false;
      if (peringatanFilterMode === '30_hari' && !item.is30Days) return false;
      if (peringatanFilterMode === 'mingguan' && !item.isMingguan) return false;
      if (peringatanFilterMode === 'bulanan' && !item.isBulanan) return false;
      if (peringatanFilterKelas && item.kelas !== peringatanFilterKelas) return false;
      if (peringatanFilterKategori === 'bolos_alfa' && item.jmlBolos + item.jmlAlfa === 0) {
        return false;
      }
      if (peringatanFilterKategori === 'terlambat' && item.jmlTerlambat === 0) return false;
      if (q && !(item.nama || '').toLowerCase().includes(q) && !(item.nipd || '').includes(q)) {
        return false;
      }
      return true;
    });
  }, [
    peringatanList,
    peringatanFilterMode,
    peringatanFilterKelas,
    peringatanFilterKategori,
    peringatanSearch,
  ]);

  const getValidWaNumber = (raw) => {
    let digits = String(raw || '').replace(/\D/g, '');
    if (digits.startsWith('0')) digits = '62' + digits.substring(1);
    return digits.length >= 10 ? digits : '';
  };

  const handleSendWaPeringatan = (item) => {
    const noWa = getValidWaNumber(item?.wa_ortu);
    if (!noWa) {
      Swal.fire(
        'Informasi',
        `Nomor WhatsApp orang tua ${item.nama} belum terdaftar atau tidak valid di Data Siswa.`,
        'info'
      );
      return;
    }

    const namaSekolah = (dataLembaga.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN').toUpperCase();
    const pesan = `*SURAT PERINGATAN KEDISIPLINAN SISWA*\n*${namaSekolah}*\n\nYth. Bapak/Ibu Wali Murid dari:\nNama: *${item.nama}*\nKelas: *${item.kelas}*\n\nDengan ini kami memberitahukan bahwa ananda telah tercatat melanggar kedisiplinan presensi sekolah sebanyak *${item.totalPelanggaran} kali*:\n- Terlambat: ${item.jmlTerlambat}x\n- Bolos: ${item.jmlBolos}x\n- Alfa: ${item.jmlAlfa}x\n\nKategori Peringatan: *${item.levelPeringatan}*\n\nMohon kerja sama Bapak/Ibu untuk membimbing dan mengingatkan ananda agar dapat hadir tertib dan tepat waktu di sekolah.\n\nTerima kasih.`;

    window.open(`https://wa.me/${noWa}?text=${encodeURIComponent(pesan)}`, '_blank', 'noopener,noreferrer');
  };

  const fetchSiswaData = async () => {
    setIsManualLoading(true);
    try {
      const [{ data: dataSiswa, error: errSiswa }, { data: dataAbsen, error: errAbsen }, { data: dataKelas, error: errKelas }] =
        await Promise.all([
          supabase
            .from('data_siswa')
            .select('id, nipd, nama, kelas, status_keaktifan, wa_ortu')
            .ilike('status_keaktifan', 'aktif')
            .order('nama'),
          supabase.from('presensi_siswa').select('nipd').eq('tanggal', tanggal),
          supabase.from('data_kelas').select('nama_kelas').order('nama_kelas'),
        ]);

      if (errSiswa) throw errSiswa;
      if (errAbsen) throw errAbsen;

      const absenSet = new Set((dataAbsen || []).map((a) => a.nipd));
      setSiswaList((dataSiswa || []).filter((s) => !absenSet.has(s.nipd)));

      if (!errKelas && dataKelas) {
        setAvailableKelas(dataKelas.map((k) => k.nama_kelas));
      } else if (dataSiswa) {
        setAvailableKelas([...new Set(dataSiswa.map((s) => s.kelas).filter(Boolean))].sort());
      }
    } catch (e) {
      console.error(e);
      Swal.fire('Error', 'Gagal memuat data siswa/kelas.', 'error');
    } finally {
      setIsManualLoading(false);
      setHasLoadedManual(true);
    }
  };

  const getTahunAjaranSemester = () => {
    const d = new Date(`${tanggal}T00:00:00`);
    const m = d.getMonth() + 1;
    const y = d.getFullYear();
    return {
      semester: m >= 7 ? 'Ganjil' : 'Genap',
      tahun_ajaran: m >= 7 ? `${y}/${y + 1}` : `${y - 1}/${y}`,
    };
  };

  const filteredSiswa = useMemo(() => {
    if (!manualKelas) return [];
    const target = String(manualKelas).trim().toLowerCase();
    const q = manualSearch.trim().toLowerCase();
    return siswaList.filter((s) => {
      if (!s.kelas || String(s.kelas).trim().toLowerCase() !== target) return false;
      if (q && !(s.nama || '').toLowerCase().includes(q) && !(s.nipd || '').includes(q)) {
        return false;
      }
      return true;
    });
  }, [siswaList, manualKelas, manualSearch]);

  const toggleSiswaSelection = (nipd) => {
    setSelectedSiswaIds((prev) =>
      prev.includes(nipd) ? prev.filter((id) => id !== nipd) : [...prev, nipd]
    );
  };

  const handleSelectAll = () => {
    const visibleNipds = filteredSiswa.map((s) => s.nipd);
    const allSelected =
      visibleNipds.length > 0 && visibleNipds.every((id) => selectedSiswaIds.includes(id));
    setSelectedSiswaIds((prev) =>
      allSelected ? prev.filter((id) => !visibleNipds.includes(id)) : [...new Set([...prev, ...visibleNipds])]
    );
  };

  const submitBulkManual = async (e) => {
    e?.preventDefault?.();
    if (isProcessingRef.current) return;
    if (holidayInfo.isLibur) {
      Swal.fire({
        icon: 'warning',
        title: 'Hari Libur — Presensi Ditutup',
        text: `Tanggal ${tanggal} tercatat sebagai hari libur (${holidayInfo.alasan}). Input presensi manual dinonaktifkan.`,
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    if (selectedSiswaIds.length === 0) {
      Swal.fire('Peringatan', 'Belum ada siswa yang dipilih!', 'warning');
      return;
    }

    isProcessingRef.current = true;
    setIsProcessing(true);
    try {
      const { tahun_ajaran, semester } = getTahunAjaranSemester();
      const now = new Date();
      const jamSekarang = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;

      const selectedList = siswaList.filter((s) => selectedSiswaIds.includes(s.nipd));
      const payloadArray = selectedList.map((siswa) => ({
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

      await supabase
        .from('presensi_siswa')
        .delete()
        .in('nipd', payloadArray.map((p) => p.nipd))
        .eq('tanggal', tanggal);

      const { error } = await supabase.from('presensi_siswa').insert(payloadArray);
      if (error) throw error;

      Swal.fire(
        'Berhasil!',
        `Presensi ${manualStatus} untuk ${payloadArray.length} siswa berhasil disimpan.`,
        'success'
      );

      let currentDelayMs = 0;
      selectedList.forEach((siswa, index) => {
        currentDelayMs += index === 0 ? 0 : Math.floor(Math.random() * 15001) + 15000;
        setTimeout(() => {
          sendWhatsAppNotification(siswa.nama, siswa.kelas, siswa.wa_ortu, manualStatus, jamSekarang);
          sendPushNotification(
            siswa.nipd,
            `Presensi ${manualStatus}`,
            `Ananda ${siswa.nama} telah dicatat dengan status: ${manualStatus}.`
          );
        }, currentDelayMs);
      });

      setSelectedSiswaIds([]);
      setManualAlasan('');
      fetchSiswaData();
    } catch (err) {
      console.error(err);
      Swal.fire('Error', `Gagal memproses presensi: ${err.message || err}`, 'error');
    } finally {
      setIsProcessing(false);
      isProcessingRef.current = false;
    }
  };

  const SECRET_KEY = import.meta.env.VITE_KARTU_SISWA_SECRET || 'KARTU_SISWA_SECRET';

  const changeTipeHari = (tipe) => {
    setTipeHari(tipe);
    const selected = masterOpsi.find(
      (o) => o.id.toString() === tipe.toString() || o.tipe_hari === tipe
    );
    if (selected) {
      const basePulang = (selected.jam_pulang || '13:00').substring(0, 5);
      setJamMasuk((selected.jam_masuk || '07:00').substring(0, 5));
      setBaseJamPulang(basePulang);
      setJamPulang(getJamPulangEfektif(tanggal, basePulang, pengaturanHari));
      return;
    }
    const preset = TIPE_DEFAULTS[tipe];
    if (preset) {
      setJamMasuk(preset.masuk);
      setBaseJamPulang(preset.pulang);
      setJamPulang(getJamPulangEfektif(tanggal, preset.pulang, pengaturanHari));
    }
  };

  const processScanResult = async (decodedText) => {
    if (isProcessingRef.current) return;
    if (holidayInfo.isLibur) {
      Swal.fire({
        icon: 'warning',
        title: 'Hari Libur — Presensi Ditutup',
        text: `Tanggal ${tanggal} tercatat sebagai hari libur (${holidayInfo.alasan}). Pemindaian QR dinonaktifkan.`,
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    isProcessingRef.current = true;
    setIsProcessing(true);

    let nipd = '';
    try {
      nipd = CryptoJS.AES.decrypt(decodedText, SECRET_KEY).toString(CryptoJS.enc.Utf8).trim();
      if (!nipd) throw new Error('Hasil dekripsi kosong');
    } catch (e) {
      console.error('Gagal mendeskripsi QR:', e);
      Swal.fire({
        icon: 'error',
        title: 'Tidak Valid',
        text: 'QR Code tidak dikenali atau bukan format resmi.',
        timer: 2000,
        showConfirmButton: false,
      });
      setTimeout(() => {
        isProcessingRef.current = false;
        setIsProcessing(false);
      }, 3000);
      return;
    }

    try {
      const { data: dataSiswa, error: errSiswa } = await supabase
        .from('data_siswa')
        .select('nipd, nama, kelas, wa_ortu')
        .eq('nipd', nipd)
        .maybeSingle();
      if (errSiswa) throw errSiswa;

      if (!dataSiswa) {
        Swal.fire({
          icon: 'warning',
          title: 'Tidak Ditemukan',
          text: `Siswa dengan NIPD ${nipd} tidak ditemukan.`,
          timer: 2000,
          showConfirmButton: false,
        });
        return;
      }

      const { data: existingList, error: errCheck } = await supabase
        .from('presensi_siswa')
        .select('*')
        .eq('nipd', nipd)
        .eq('tanggal', tanggal)
        .order('created_at', { ascending: false })
        .limit(1);
      if (errCheck) throw errCheck;

      const existingData = existingList?.[0] || null;
      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      const jM = timeToMinutes(jamMasuk);
      const jP = timeToMinutes(jamPulang);

      if (!existingData) {
        const actStatus = timeToMinutes(currentTime) > jM ? 'Terlambat' : 'Hadir (Blm Pulang)';
        const { tahun_ajaran, semester } = getTahunAjaranSemester();
        const { error: errInsert } = await supabase.from('presensi_siswa').insert({
          nipd: dataSiswa.nipd,
          nama: dataSiswa.nama,
          kelas: dataSiswa.kelas,
          tanggal,
          waktu_masuk: currentTime,
          status: actStatus,
          alasan: '-',
          tahun_ajaran,
          semester,
        });
        if (errInsert) throw errInsert;

        Swal.fire({
          icon: 'success',
          title: 'TAP MASUK BERHASIL',
          html: `<b class="text-xl">${dataSiswa.nama}</b><br><span class="text-primary font-bold">Waktu: ${currentTime}</span>`,
          timer: 2000,
          showConfirmButton: false,
        });

        sendWhatsAppNotification(dataSiswa.nama, dataSiswa.kelas, dataSiswa.wa_ortu, actStatus, currentTime);
        sendPushNotification(
          dataSiswa.nipd,
          'Tap Masuk Berhasil',
          `Ananda ${dataSiswa.nama} telah melakukan tap masuk pada ${currentTime} dengan status: ${actStatus}.`
        );
        return;
      }

      if (/Izin|Sakit|Dispensasi/.test(existingData.status || '')) {
        Swal.fire({
          toast: true,
          position: 'top',
          icon: 'info',
          title: 'Siswa Berstatus Izin/Sakit!',
          showConfirmButton: false,
          timer: 2000,
        });
        return;
      }

      if (existingData.waktu_masuk && existingData.waktu_pulang) {
        Swal.fire({
          toast: true,
          position: 'top',
          icon: 'info',
          title: 'Sudah Absen Pulang!',
          showConfirmButton: false,
          timer: 2000,
        });
        return;
      }

      if (!existingData.waktu_masuk) return;

      if (timeToMinutes(currentTime) - timeToMinutes(existingData.waktu_masuk) < 5) {
        Swal.fire({
          toast: true,
          position: 'top',
          icon: 'warning',
          title: 'Tap Terlalu Cepat!',
          showConfirmButton: false,
          timer: 2000,
        });
        return;
      }

      if (timeToMinutes(currentTime) < timeToMinutes('10:00')) {
        Swal.fire({
          toast: true,
          position: 'top',
          icon: 'info',
          title: `Sudah Tap Masuk (${existingData.waktu_masuk}). Belum jam pulang!`,
          showConfirmButton: false,
          timer: 3000,
        });
        return;
      }

      const actStatus =
        timeToMinutes(existingData.waktu_masuk) > jM
          ? 'Terlambat'
          : timeToMinutes(currentTime) < jP
            ? 'Bolos'
            : 'Hadir';

      const { error: errUpdate } = await supabase
        .from('presensi_siswa')
        .update({ waktu_pulang: currentTime, status: actStatus })
        .eq('id', existingData.id);
      if (errUpdate) throw errUpdate;

      Swal.fire({
        icon: 'success',
        title: 'TAP PULANG BERHASIL',
        html: `<b class="text-xl">${dataSiswa.nama}</b><br><span class="text-primary font-bold">Waktu: ${currentTime}</span>`,
        timer: 2000,
        showConfirmButton: false,
      });

      sendWhatsAppNotification(dataSiswa.nama, dataSiswa.kelas, dataSiswa.wa_ortu, actStatus, currentTime);
      sendPushNotification(
        dataSiswa.nipd,
        'Tap Pulang Berhasil',
        `Ananda ${dataSiswa.nama} telah melakukan tap pulang pada ${currentTime}.`
      );
    } catch (e) {
      console.error('Gagal mencatat presensi:', e);
      Swal.fire({
        icon: 'error',
        title: 'Error',
        text: `Gagal memproses presensi: ${e.message || e}`,
        timer: 2000,
        showConfirmButton: false,
      });
    } finally {
      setTimeout(() => {
        isProcessingRef.current = false;
        setIsProcessing(false);
      }, 3000);
    }
  };

  const handleSelectMainTab = (tabId) => {
    setCurrentTab(tabId);
    mainTabRefs.current[tabId]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const handleMainTabKeyDown = (e, idx) => {
    const keyMap = {
      ArrowRight: (idx + 1) % MAIN_TABS.length,
      ArrowLeft: (idx - 1 + MAIN_TABS.length) % MAIN_TABS.length,
      Home: 0,
      End: MAIN_TABS.length - 1,
    };
    const nextIdx = keyMap[e.key];
    if (nextIdx === undefined) return;
    e.preventDefault();
    const nextId = MAIN_TABS[nextIdx].id;
    handleSelectMainTab(nextId);
    mainTabRefs.current[nextId]?.focus();
  };

  const handleRefreshActiveTab = () => {
    fetchMasterOpsi();
    if (currentTab === 'manual') fetchSiswaData();
    else if (currentTab === 'rekap') fetchRekapData();
    else fetchPeringatanData();
  };

  const isAnyLoading =
    (currentTab === 'manual' && isManualLoading) ||
    (currentTab === 'rekap' && isRekapLoading) ||
    (currentTab === 'peringatan' && isPeringatanLoading);

  const activeOpsiLabel =
    masterOpsi.find((m) => m.id.toString() === tipeHari.toString())?.tipe_hari ||
    TIPE_DEFAULTS[tipeHari]?.label ||
    'Hari Reguler';

  const headerSubtitles = {
    scan: `Pemindai QR Kartu Pelajar • ${activeOpsiLabel} (${jamMasuk}–${jamPulang} WIB)`,
    manual: `Input izin, sakit, dispensasi, atau alfa massal • Tanggal ${tanggal}`,
    rekap: 'Rekap dan analisis kehadiran siswa berdasarkan periode',
    peringatan: 'Monitoring ambang pelanggaran kedisiplinan & surat panggilan wali murid',
  };

  const rekapKpiCards = [
    { key: 'Hadir', label: 'Hadir', value: rekapStats.Hadir, valueClass: 'text-emerald-700' },
    { key: 'Dispensasi', label: 'Dispensasi', value: rekapStats.Dispensasi, valueClass: 'text-primary' },
    { key: 'Terlambat', label: 'Terlambat', value: rekapStats.Terlambat, valueClass: 'text-amber-800' },
    { key: 'Sakit', label: 'Sakit', value: rekapStats.Sakit, valueClass: 'text-amber-800' },
    { key: 'Izin', label: 'Izin', value: rekapStats.Izin, valueClass: 'text-[#1A1818]' },
    { key: 'Bolos', label: 'Bolos', value: rekapStats.Bolos, valueClass: 'text-red-700' },
    { key: 'Alfa', label: 'Alfa', value: rekapStats.Alfa, valueClass: 'text-red-700' },
  ];

  const allVisibleManualSelected =
    filteredSiswa.length > 0 && filteredSiswa.every((s) => selectedSiswaIds.includes(s.nipd));
  const hasRekapFilters = Boolean(rekapFilterKelas || rekapFilterStatus || rekapSearch);
  const hasPeringatanFilters = Boolean(
    peringatanFilterMode !== 'semua' ||
      peringatanFilterKelas ||
      peringatanFilterKategori !== 'semua' ||
      peringatanSearch
  );

  return (
    <div className="pb-[42px]">
      {/* STICKY PAGE HEADER (Standar SKILL.md 4B + Skala Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-[16px] mb-[26px] print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[16px] min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Clock size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] tracking-[-0.015em] font-bold text-primary truncate">
                Presensi Siswa
              </h2>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-[2px] truncate">
                {headerSubtitles[currentTab]}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-[10px] self-end sm:self-auto">
            <Link
              to="/master-jam-presensi"
              className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-gray-800 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 whitespace-nowrap"
            >
              <Settings size={15} aria-hidden="true" />
              <span>Master Opsi Jam</span>
            </Link>

            <button
              type="button"
              onClick={handleRefreshActiveTab}
              disabled={isAnyLoading}
              aria-busy={isAnyLoading}
              className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-primary text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
            >
              <RefreshCw size={15} className={isAnyLoading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>{isAnyLoading ? 'Memperbarui...' : 'Muat Ulang'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* KONTEN UTAMA (Disembunyikan saat mencetak modal Surat Peringatan) */}
      <div className={`space-y-[26px] ${suratPeringatanModal ? 'print:hidden' : ''}`}>
        {/* KARTU NAVIGASI TAB & KONTROL OPERASIONAL */}
        <section className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden print:hidden">
          <div
            role="tablist"
            aria-label="Menu presensi siswa"
            className="flex items-center gap-[6px] overflow-x-auto px-[16px] sm:px-[26px] pt-[10px] border-b border-gray-200 scrollbar-custom"
            style={{ scrollSnapType: 'inline proximity' }}
          >
            {MAIN_TABS.map((tab, idx) => {
              const TabIcon = tab.Icon;
              const selected = currentTab === tab.id;
              const isDangerTab = tab.id === 'peringatan';
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    mainTabRefs.current[tab.id] = el;
                  }}
                  id={`tab-presensi-guru-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => handleSelectMainTab(tab.id)}
                  onKeyDown={(e) => handleMainTabKeyDown(e, idx)}
                  style={{ scrollSnapAlign: 'start' }}
                  className={`design-tab-btn flex-none inline-flex items-center gap-[8px] min-h-[42px] px-[16px] py-[10px] text-[13px] font-semibold rounded-t-[10px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    selected
                      ? isDangerTab
                        ? 'text-red-700 bg-red-50/70'
                        : 'text-primary bg-primaryContainer/50'
                      : isDangerTab
                        ? 'text-red-700 hover:bg-red-50/50'
                        : 'text-gray-600 hover:text-primary hover:bg-surface'
                  }`}
                >
                  <TabIcon size={15} aria-hidden="true" />
                  <span>{tab.label}</span>
                  {isDangerTab && warningSummary.totalSiswa > 0 && (
                    <span className="px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold tabular-nums bg-red-600 text-white">
                      {warningSummary.totalSiswa}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {(currentTab === 'scan' || currentTab === 'manual') && (
            <div className="p-[16px] sm:px-[26px] bg-surface/60 flex flex-wrap items-end gap-[16px]">
              <div className="flex flex-col gap-[6px]">
                <label
                  htmlFor="presensi-tanggal-aktif"
                  className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                >
                  Tanggal Aktif
                </label>
                <div className="relative">
                  <Calendar
                    size={15}
                    aria-hidden="true"
                    className="absolute left-[12px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  />
                  <input
                    id="presensi-tanggal-aktif"
                    type="date"
                    value={tanggal}
                    onChange={(e) => setTanggal(e.target.value)}
                    className="min-h-[42px] pl-[36px] pr-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:border-primary outline-none text-[13px] bg-white font-semibold text-[#1A1818]"
                  />
                </div>
              </div>

              {currentTab === 'scan' && (
                <>
                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="presensi-tipe-hari"
                      className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                    >
                      Tipe Hari
                    </label>
                    <select
                      id="presensi-tipe-hari"
                      value={tipeHari}
                      onChange={(e) => changeTipeHari(e.target.value)}
                      className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:border-primary outline-none text-[13px] bg-white font-semibold text-[#1A1818]"
                    >
                      {masterOpsi.length > 0 ? (
                        masterOpsi.map((m) => (
                          <option key={m.id} value={m.id.toString()}>
                            {m.tipe_hari}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="reguler">Hari Reguler</option>
                          <option value="ramadhan">Bulan Ramadhan</option>
                          <option value="spesial">Hari Spesial/Event</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="presensi-jam-masuk"
                      className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                    >
                      Jam Masuk
                    </label>
                    <input
                      id="presensi-jam-masuk"
                      type="time"
                      value={jamMasuk}
                      onChange={(e) => setJamMasuk(e.target.value)}
                      className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:border-primary outline-none text-[13px] bg-white font-semibold text-[#1A1818] tabular-nums"
                    />
                  </div>

                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="presensi-jam-pulang"
                      className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                    >
                      Jam Pulang
                    </label>
                    <input
                      id="presensi-jam-pulang"
                      type="time"
                      value={jamPulang}
                      onChange={(e) => setJamPulang(e.target.value)}
                      className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:border-primary outline-none text-[13px] bg-white font-semibold text-[#1A1818] tabular-nums"
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        {/* PANEL 1: SCAN QR (Proporsi Golden Ratio 61.8% : 38.2% — 1.618fr : 1fr) */}
        {currentTab === 'scan' && (
          <div
            role="tabpanel"
            aria-labelledby="tab-presensi-guru-scan"
            className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[26px] items-start"
          >
            <section className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden min-w-0">
              <div className="px-[16px] sm:px-[26px] py-[16px] bg-surface border-b border-gray-200 flex items-center justify-between gap-[16px]">
                <div className="flex items-center gap-[12px] min-w-0">
                  <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <QrCode size={20} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[16px] leading-[26px] font-semibold text-[#1A1818] truncate">
                      Pemindai QR Kartu Pelajar
                    </h3>
                    <p className="text-[13px] leading-[21px] text-gray-600 truncate">
                      Arahkan QR Code kartu pelajar ke dalam bingkai kamera.
                    </p>
                  </div>
                </div>
                <span
                  role="status"
                  className={`inline-flex items-center gap-[6px] px-[10px] py-[6px] rounded-full text-[13px] font-semibold shrink-0 ${
                    !isPengaturanHariLoaded
                      ? 'bg-gray-100 text-gray-600 border border-gray-200'
                      : holidayInfo.isLibur
                        ? 'bg-red-50 text-red-700 border border-red-200'
                        : isProcessing
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {!isPengaturanHariLoaded ? (
                    <>
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      <span>Memeriksa Jadwal</span>
                    </>
                  ) : holidayInfo.isLibur ? (
                    <>
                      <CalendarOff size={13} aria-hidden="true" />
                      <span>Hari Libur</span>
                    </>
                  ) : isProcessing ? (
                    <>
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      <span>Memproses</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle size={13} aria-hidden="true" />
                      <span>Kamera Siap</span>
                    </>
                  )}
                </span>
              </div>

              <div className="p-[16px] sm:p-[26px]">
                {!isPengaturanHariLoaded ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mx-auto max-w-lg rounded-[16px] border border-gray-200 bg-gray-50 p-[26px] space-y-[16px] animate-pulse"
                  >
                    <span className="sr-only">Memeriksa pengaturan hari berangkat dan hari libur...</span>
                    <div className="h-[260px] rounded-[12px] bg-gray-200" />
                    <div className="h-[18px] w-48 mx-auto rounded-lg bg-gray-200" />
                  </div>
                ) : holidayInfo.isLibur ? (
                  <div
                    role="alert"
                    className="rounded-[16px] border border-red-200 bg-red-50 p-[26px] text-center space-y-[12px]"
                  >
                    <div className="w-[52px] h-[52px] mx-auto rounded-2xl bg-red-100 text-red-700 flex items-center justify-center">
                      <CalendarOff size={26} aria-hidden="true" />
                    </div>
                    <div>
                      <h4 className="text-[16px] font-bold text-red-800">
                        Presensi Ditutup — Hari Libur
                      </h4>
                      <p className="text-[13px] text-red-700 mt-1">
                        Tanggal <strong>{tanggal}</strong> tercatat sebagai{' '}
                        <strong>{holidayInfo.alasan}</strong>. Pemindaian QR dinonaktifkan agar
                        tidak ada data presensi tercatat pada hari libur.
                      </p>
                    </div>
                    <div className="pt-1">
                      <Link
                        to="/master-jam-presensi"
                        className="inline-flex items-center gap-[8px] px-[16px] py-[10px] rounded-[10px] bg-white border border-red-200 text-red-800 hover:bg-red-100 text-[13px] font-bold transition"
                      >
                        <Settings size={15} aria-hidden="true" />
                        <span>Kelola Pengaturan Hari &amp; Libur</span>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="mx-auto max-w-lg relative rounded-[16px] overflow-hidden border border-gray-200 bg-black">
                      <QrScanner onScan={processScanResult} isProcessing={isProcessing} />
                      {isProcessing && (
                        <div
                          role="status"
                          aria-live="polite"
                          className="absolute inset-0 bg-white/85 backdrop-blur-xs flex items-center justify-center z-20"
                        >
                          <div className="flex flex-col items-center gap-[10px] px-[26px] py-[16px] rounded-[16px] bg-white border border-gray-200 shadow-lg">
                            <Loader2 size={28} className="text-primary animate-spin" aria-hidden="true" />
                            <p className="text-[13px] font-semibold text-primary">
                              Memproses presensi siswa...
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="mt-[16px] flex flex-wrap justify-center gap-[10px]">
                      <div className="inline-flex items-center gap-[6px] px-[16px] py-[10px] rounded-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 text-[13px] font-semibold">
                        <CheckCircle size={15} aria-hidden="true" />
                        <span>Tap Masuk Otomatis</span>
                      </div>
                      <div className="inline-flex items-center gap-[6px] px-[16px] py-[10px] rounded-[10px] bg-primaryContainer text-primary border border-primary/20 text-[13px] font-semibold">
                        <CheckCircle size={15} aria-hidden="true" />
                        <span>Tap Pulang Otomatis (≥ 10:00)</span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* Panel Pendamping 38.2% */}
            <aside className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden">
              <div className="px-[26px] py-[16px] bg-surface border-b border-gray-200 flex items-center gap-[12px]">
                <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Info size={20} aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                    Ketentuan Presensi Aktif
                  </h3>
                  <p className="text-[13px] leading-[21px] text-gray-600">
                    Berlaku untuk pemindaian QR hari ini
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-gray-100 text-[13px] leading-[21px]">
                <div className="px-[26px] py-[12px] flex items-center justify-between gap-[10px]">
                  <dt className="text-gray-600 font-medium">Tanggal Aktif</dt>
                  <dd className="font-semibold text-[#1A1818] tabular-nums">{tanggal}</dd>
                </div>
                <div className="px-[26px] py-[12px] flex items-center justify-between gap-[10px]">
                  <dt className="text-gray-600 font-medium">Tipe Hari</dt>
                  <dd className="font-semibold text-primary">{activeOpsiLabel}</dd>
                </div>
                <div className="px-[26px] py-[12px] flex items-center justify-between gap-[10px]">
                  <dt className="text-gray-600 font-medium">Batas Tepat Waktu</dt>
                  <dd className="font-semibold text-emerald-700 tabular-nums">≤ {jamMasuk} WIB</dd>
                </div>
                <div className="px-[26px] py-[12px] flex items-center justify-between gap-[10px]">
                  <dt className="text-gray-600 font-medium">Jam Pulang Resmi</dt>
                  <dd className="font-semibold text-[#1A1818] tabular-nums">≥ {jamPulang} WIB</dd>
                </div>
                <div className="px-[26px] py-[16px] space-y-[10px] text-[13px] leading-[21px] text-gray-600">
                  <p>
                    <strong className="text-[#1A1818]">Tap Masuk:</strong> Lewat dari {jamMasuk} WIB
                    otomatis tercatat sebagai <strong>Terlambat</strong>.
                  </p>
                  <p>
                    <strong className="text-[#1A1818]">Tap Pulang:</strong> Dapat dipindai mulai
                    pukul 10:00 WIB (jeda minimal 5 menit). Tap pulang sebelum {jamPulang} WIB
                    dicatat sebagai <strong>Bolos</strong>.
                  </p>
                </div>
              </dl>
            </aside>
          </div>
        )}

        {/* PANEL 2: INPUT MANUAL MASSAL */}
        {currentTab === 'manual' && (
          <div role="tabpanel" aria-labelledby="tab-presensi-guru-manual">
            <form
              onSubmit={submitBulkManual}
              className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden max-w-5xl"
            >
              <div className="px-[16px] sm:px-[26px] py-[16px] bg-surface border-b border-gray-200 flex items-center justify-between gap-[16px]">
                <div className="flex items-center gap-[12px]">
                  <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Edit3 size={20} aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                      Input Presensi Manual Massal
                    </h3>
                    <p className="text-[13px] leading-[21px] text-gray-600">
                      Menampilkan siswa aktif yang belum tercatat presensinya pada {tanggal}.
                    </p>
                  </div>
                </div>
                {selectedSiswaIds.length > 0 && (
                  <span className="px-[10px] py-[6px] rounded-full bg-secondary text-primary text-[13px] font-bold tabular-nums shrink-0">
                    {selectedSiswaIds.length} dipilih
                  </span>
                )}
              </div>

              <div className="p-[16px] sm:p-[26px] space-y-[26px]">
                {holidayInfo.isLibur && (
                  <div
                    role="alert"
                    className="rounded-[14px] border border-red-200 bg-red-50 p-[16px] flex flex-col sm:flex-row sm:items-center justify-between gap-[12px]"
                  >
                    <div className="flex items-start gap-[12px]">
                      <CalendarOff size={20} className="text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="text-[13px] text-red-800">
                        <p className="font-bold">Presensi Manual Ditutup — Hari Libur</p>
                        <p className="mt-0.5 text-red-700">
                          Tanggal <strong>{tanggal}</strong> tercatat sebagai{' '}
                          <strong>{holidayInfo.alasan}</strong>. Pilih tanggal aktif lain atau ubah
                          pengaturan hari libur.
                        </p>
                      </div>
                    </div>
                    <Link
                      to="/master-jam-presensi"
                      className="inline-flex items-center gap-[6px] px-[12px] py-[8px] rounded-[10px] bg-white border border-red-200 text-red-800 hover:bg-red-100 text-xs font-bold shrink-0 self-start sm:self-center transition"
                    >
                      <Settings size={14} aria-hidden="true" />
                      <span>Atur Hari Libur</span>
                    </Link>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-[16px]">
                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="manual-pilih-kelas"
                      className="text-[10px] leading-[16px] tracking-[0.04em] uppercase font-semibold text-gray-600"
                    >
                      Pilih Kelas
                    </label>
                    <select
                      id="manual-pilih-kelas"
                      value={manualKelas}
                      onChange={(e) => {
                        setManualKelas(e.target.value);
                        setSelectedSiswaIds([]);
                        setManualSearch('');
                      }}
                      className="w-full min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:border-primary font-semibold text-[13px] text-[#1A1818] outline-none bg-gray-50 focus:bg-white transition"
                    >
                      <option value="">-- Pilih Kelas --</option>
                      {availableKelas.map((k) => (
                        <option key={k} value={k}>
                          Kelas {k}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="manual-status-ket"
                      className="text-[10px] leading-[16px] tracking-[0.04em] uppercase font-semibold text-gray-600"
                    >
                      Status Keterangan
                    </label>
                    <select
                      id="manual-status-ket"
                      value={manualStatus}
                      onChange={(e) => setManualStatus(e.target.value)}
                      className="w-full min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:border-primary font-semibold text-[13px] text-[#1A1818] outline-none bg-gray-50 focus:bg-white transition"
                    >
                      <option value="Sakit">Sakit</option>
                      <option value="Izin">Izin / Acara Keluarga</option>
                      <option value="Dispensasi">Dispensasi Sekolah</option>
                      <option value="Alfa">Alfa (Tanpa Keterangan)</option>
                      <option value="Bolos">Bolos</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="manual-alasan-input"
                      className="text-[10px] leading-[16px] tracking-[0.04em] uppercase font-semibold text-gray-600"
                    >
                      Keterangan Tambahan (Opsional)
                    </label>
                    <input
                      id="manual-alasan-input"
                      type="text"
                      value={manualAlasan}
                      onChange={(e) => setManualAlasan(e.target.value)}
                      placeholder="Contoh: Sakit demam, lomba antar sekolah"
                      className="w-full min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:border-primary outline-none text-[13px] bg-gray-50 focus:bg-white transition"
                    />
                  </div>
                </div>

                {!manualKelas ? (
                  <div className="rounded-[16px] border border-dashed border-gray-300 bg-surface/60 py-[42px] px-[26px] text-center">
                    <Users size={30} className="mx-auto text-gray-400 mb-[10px]" aria-hidden="true" />
                    <p className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                      Pilih Kelas Terlebih Dahulu
                    </p>
                    <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px]">
                      Daftar siswa yang belum melakukan presensi akan muncul setelah kelas dipilih.
                    </p>
                  </div>
                ) : (
                  <div className="border-t border-gray-100 pt-[26px] space-y-[16px]">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-[16px]">
                      <div className="flex items-center gap-[10px]">
                        <h4 className="text-[16px] leading-[26px] font-semibold text-primary">
                          Siswa Belum Absen — Kelas {manualKelas}
                        </h4>
                        <span className="px-[10px] py-[4px] rounded-full bg-primaryContainer text-primary text-[13px] font-semibold tabular-nums">
                          {filteredSiswa.length} siswa
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-[10px]">
                        <div className="relative">
                          <Search
                            size={15}
                            aria-hidden="true"
                            className="absolute left-[12px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                          />
                          <input
                            type="search"
                            value={manualSearch}
                            onChange={(e) => setManualSearch(e.target.value)}
                            placeholder="Cari nama/NIPD..."
                            aria-label="Cari siswa di kelas ini"
                            autoCorrect="off"
                            spellCheck={false}
                            className="min-h-[42px] pl-[36px] pr-[16px] py-[10px] border border-gray-200 rounded-[10px] text-[13px] bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none w-52"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={handleSelectAll}
                          disabled={filteredSiswa.length === 0}
                          className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-[13px] font-semibold text-gray-700 transition disabled:opacity-50"
                        >
                          {allVisibleManualSelected ? 'Batal Pilih Semua' : 'Pilih Semua'}
                        </button>
                      </div>
                    </div>

                    <div className="border border-gray-200 rounded-[16px] overflow-hidden bg-white">
                      {isManualLoading && !hasLoadedManual ? (
                        <div
                          role="status"
                          aria-live="polite"
                          className="p-[16px] grid grid-cols-1 md:grid-cols-2 gap-[16px] animate-pulse"
                        >
                          <span className="sr-only">Memuat daftar siswa...</span>
                          {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="h-[54px] rounded-[10px] bg-gray-100" />
                          ))}
                        </div>
                      ) : filteredSiswa.length === 0 ? (
                        <div className="py-[42px] px-[26px] text-center">
                          <CheckCircle
                            size={32}
                            className="mx-auto text-emerald-600 mb-[10px]"
                            aria-hidden="true"
                          />
                          <p className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                            {manualSearch
                              ? 'Siswa tidak ditemukan'
                              : `Semua siswa kelas ${manualKelas} sudah tercatat`}
                          </p>
                          <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px]">
                            {manualSearch
                              ? 'Coba ubah kata kunci pencarian.'
                              : `Tidak ada siswa tersisa yang belum presensi pada ${tanggal}.`}
                          </p>
                        </div>
                      ) : (
                        <div
                          aria-busy={isManualLoading}
                          className={`max-h-80 overflow-y-auto scrollbar-custom divide-y divide-gray-100 transition-opacity ${
                            isManualLoading ? 'opacity-60 pointer-events-none' : ''
                          }`}
                        >
                          {filteredSiswa.map((siswa) => {
                            const checked = selectedSiswaIds.includes(siswa.nipd);
                            const inputId = `manual-siswa-${siswa.nipd}`;
                            return (
                              <label
                                key={siswa.id || siswa.nipd}
                                htmlFor={inputId}
                                className={`flex items-center justify-between gap-[16px] px-[16px] py-[12px] cursor-pointer transition ${
                                  checked ? 'bg-primaryContainer/50' : 'hover:bg-surface'
                                }`}
                              >
                                <div className="flex items-center gap-[12px] min-w-0">
                                  <input
                                    id={inputId}
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleSiswaSelection(siswa.nipd)}
                                    className="w-[18px] h-[18px] accent-primary rounded cursor-pointer shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-[16px] leading-[24px] font-semibold text-[#1A1818] truncate">
                                      {siswa.nama}
                                    </p>
                                    <p className="text-[13px] leading-[21px] text-gray-500 font-mono">
                                      {siswa.nipd}
                                    </p>
                                  </div>
                                </div>
                                {checked && (
                                  <span className="px-[10px] py-[4px] rounded-full bg-primary text-white text-[10px] leading-[16px] font-bold shrink-0">
                                    {manualStatus}
                                  </span>
                                )}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-[16px] pt-[6px]">
                      <p className="text-[13px] leading-[21px] text-gray-600">
                        Notifikasi WhatsApp dan aplikasi akan dikirim otomatis ke wali murid terpilih.
                      </p>
                      <button
                        type="submit"
                        disabled={holidayInfo.isLibur || selectedSiswaIds.length === 0 || isProcessing}
                        aria-busy={isProcessing}
                        className="inline-flex items-center justify-center gap-[8px] min-h-[42px] px-[26px] py-[10px] rounded-[10px] text-[13px] font-semibold transition shadow-sm bg-primary hover:bg-primary/90 text-white disabled:bg-gray-200 disabled:text-gray-500 disabled:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      >
                        {isProcessing ? (
                          <>
                            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                            <span>Menyimpan presensi...</span>
                          </>
                        ) : (
                          <>
                            <Edit3 size={16} aria-hidden="true" />
                            <span>
                              Simpan Presensi {manualStatus} ({selectedSiswaIds.length} Siswa)
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </form>
          </div>
        )}

        {/* PANEL 3: REKAP DATA */}
        {currentTab === 'rekap' && (
          <div role="tabpanel" aria-labelledby="tab-presensi-guru-rekap" className="space-y-[26px]">
            {isRekapLoading && !hasLoadedRekap ? (
              <div
                role="status"
                aria-live="polite"
                className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-[10px] sm:gap-[16px] animate-pulse"
              >
                <span className="sr-only">Memuat ringkasan rekap presensi...</span>
                {Array.from({ length: 7 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="bg-white rounded-[16px] border border-gray-200 p-[16px] shadow-sm space-y-[10px]"
                  >
                    <div className="h-[10px] w-16 bg-gray-200 rounded-[6px]" />
                    <div className="h-[26px] w-10 bg-gray-200 rounded-[10px]" />
                  </div>
                ))}
              </div>
            ) : (
              <section
                aria-label="Ringkasan rekap kehadiran"
                className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-[10px] sm:gap-[16px]"
              >
                {rekapKpiCards.map((card, idx) => {
                  const isActive = rekapFilterStatus === card.key;
                  return (
                    <button
                      key={card.key}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        setRekapFilterStatus((prev) => (prev === card.key ? '' : card.key))
                      }
                      className={`text-left bg-white rounded-[16px] border p-[16px] shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                        idx === rekapKpiCards.length - 1 ? 'col-span-2 sm:col-span-1' : ''
                      } ${
                        isActive
                          ? 'border-primary ring-2 ring-primary/15 bg-primaryContainer/20'
                          : 'border-gray-200 hover:border-primary/40'
                      }`}
                    >
                      <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 truncate">
                        {card.label}
                      </p>
                      <p
                        className={`text-[26px] leading-[34px] tracking-[-0.015em] font-bold tabular-nums mt-[6px] ${card.valueClass}`}
                      >
                        {card.value}
                      </p>
                      <p className="text-[10px] leading-[16px] text-gray-500 mt-[4px]">
                        {isActive ? 'Filter aktif' : 'Klik untuk filter'}
                      </p>
                    </button>
                  );
                })}
              </section>
            )}

            <search className="block bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-[16px] sm:px-[26px] border-b border-gray-100 flex flex-wrap items-center justify-between gap-[16px]">
                <div className="inline-flex flex-wrap items-center gap-[6px] bg-surface p-[4px] rounded-[10px] border border-gray-200">
                  {REKAP_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={rekapFilterMode === m.id}
                      onClick={() => setRekapFilterMode(m.id)}
                      className={`min-h-[34px] px-[16px] py-[6px] rounded-[6px] text-[13px] font-semibold transition ${
                        rekapFilterMode === m.id
                          ? 'bg-primary text-white shadow-xs'
                          : 'text-gray-600 hover:text-primary'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-[10px]">
                  {rekapFilterMode === 'harian' && (
                    <>
                      <label htmlFor="rekap-tanggal" className="sr-only">
                        Tanggal Rekap
                      </label>
                      <input
                        id="rekap-tanggal"
                        type="date"
                        value={rekapTanggal}
                        onChange={(e) => setRekapTanggal(e.target.value)}
                        className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] text-[13px] font-semibold bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setRekapTanggal(getLocalDate())}
                        className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-[13px] font-semibold text-gray-700 transition"
                      >
                        Hari Ini
                      </button>
                    </>
                  )}

                  {rekapFilterMode === 'mingguan' && (
                    <div className="inline-flex items-center gap-[4px] bg-gray-50 p-[4px] rounded-[10px] border border-gray-200">
                      <button
                        type="button"
                        onClick={() => setRekapWeekOffset((prev) => prev - 1)}
                        aria-label="Pekan sebelumnya"
                        className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center hover:bg-gray-200 rounded-[6px] text-gray-700 transition"
                      >
                        <ChevronLeft size={16} aria-hidden="true" />
                      </button>
                      <span className="inline-flex items-center gap-[6px] px-[10px] text-[13px] font-semibold text-primary">
                        <CalendarDays size={15} aria-hidden="true" />
                        <span>{formatWeekRangeLabel(rekapWeekOffset)}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setRekapWeekOffset((prev) => prev + 1)}
                        aria-label="Pekan berikutnya"
                        className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center hover:bg-gray-200 rounded-[6px] text-gray-700 transition"
                      >
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                      {rekapWeekOffset !== 0 && (
                        <button
                          type="button"
                          onClick={() => setRekapWeekOffset(0)}
                          className="ml-[4px] px-[10px] py-[6px] bg-primaryContainer text-primary font-semibold rounded-[6px] text-[10px] transition"
                        >
                          Pekan Ini
                        </button>
                      )}
                    </div>
                  )}

                  {rekapFilterMode === 'bulanan' && (
                    <>
                      <label htmlFor="rekap-bulan" className="sr-only">
                        Bulan Rekap
                      </label>
                      <select
                        id="rekap-bulan"
                        value={rekapBulan}
                        onChange={(e) => setRekapBulan(parseInt(e.target.value, 10))}
                        className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] text-[13px] font-semibold bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                      >
                        {BULAN_NAMA_LIST.map((bln, idx) => (
                          <option key={idx + 1} value={idx + 1}>
                            {bln}
                          </option>
                        ))}
                      </select>
                      <label htmlFor="rekap-tahun" className="sr-only">
                        Tahun Rekap
                      </label>
                      <select
                        id="rekap-tahun"
                        value={rekapTahun}
                        onChange={(e) => setRekapTahun(parseInt(e.target.value, 10))}
                        className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] text-[13px] font-semibold bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                      >
                        {yearOptions.map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                      </select>
                    </>
                  )}

                  {rekapFilterMode === 'semester' && (
                    <>
                      <label htmlFor="rekap-semester" className="sr-only">
                        Pilih Semester
                      </label>
                      <select
                        id="rekap-semester"
                        value={rekapSemester}
                        onChange={(e) => setRekapSemester(e.target.value)}
                        className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] text-[13px] font-semibold bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                      >
                        <option value="ganjil">Semester Ganjil (Jul - Des)</option>
                        <option value="genap">Semester Genap (Jan - Jun)</option>
                      </select>
                      <label htmlFor="rekap-tahun-semester" className="sr-only">
                        Tahun Semester
                      </label>
                      <select
                        id="rekap-tahun-semester"
                        value={rekapTahunSemester}
                        onChange={(e) => setRekapTahunSemester(parseInt(e.target.value, 10))}
                        className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] text-[13px] font-semibold bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                      >
                        {yearOptions.map((yr) => (
                          <option key={yr} value={yr}>
                            {rekapSemester === 'ganjil'
                              ? `T.A. ${yr}/${yr + 1}`
                              : `T.A. ${yr - 1}/${yr}`}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </div>
              </div>

              <div className="p-[16px] sm:px-[26px] bg-surface/60 flex flex-wrap items-end gap-[16px]">
                <div className="flex flex-col gap-[6px]">
                  <label
                    htmlFor="rekap-filter-kelas"
                    className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                  >
                    Kelas
                  </label>
                  <select
                    id="rekap-filter-kelas"
                    value={rekapFilterKelas}
                    onChange={(e) => setRekapFilterKelas(e.target.value)}
                    className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary outline-none text-[13px] bg-white font-semibold text-[#1A1818]"
                  >
                    <option value="">Semua Kelas</option>
                    {availableKelas.map((k) => (
                      <option key={k} value={k}>
                        Kelas {k}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-[6px]">
                  <label
                    htmlFor="rekap-filter-status"
                    className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                  >
                    Status
                  </label>
                  <select
                    id="rekap-filter-status"
                    value={rekapFilterStatus}
                    onChange={(e) => setRekapFilterStatus(e.target.value)}
                    className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary outline-none text-[13px] bg-white font-semibold text-[#1A1818]"
                  >
                    <option value="">Semua Status</option>
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-[6px] flex-1 min-w-[200px]">
                  <label
                    htmlFor="rekap-search-input"
                    className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                  >
                    Cari Siswa
                  </label>
                  <div className="relative">
                    <Search
                      size={15}
                      aria-hidden="true"
                      className="absolute left-[12px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    />
                    <input
                      id="rekap-search-input"
                      type="search"
                      placeholder="Nama siswa atau NIPD..."
                      value={rekapSearch}
                      onChange={(e) => setRekapSearch(e.target.value)}
                      autoCorrect="off"
                      spellCheck={false}
                      className="w-full min-h-[42px] pl-[36px] pr-[36px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary outline-none text-[13px] bg-white"
                    />
                    {rekapSearch && (
                      <button
                        type="button"
                        onClick={() => setRekapSearch('')}
                        aria-label="Hapus pencarian"
                        className="absolute right-[10px] top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-[10px] ml-auto">
                  {hasRekapFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setRekapFilterKelas('');
                        setRekapFilterStatus('');
                        setRekapSearch('');
                      }}
                      className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-[13px] font-semibold text-gray-700 transition"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Reset</span>
                    </button>
                  )}
                  <span className="px-[10px] py-[6px] rounded-full bg-primaryContainer text-primary text-[13px] font-semibold tabular-nums">
                    {displayRekapData.length} data
                  </span>
                  <button
                    type="button"
                    onClick={handleExportRekapExcel}
                    disabled={isExportingExcel}
                    aria-busy={isExportingExcel}
                    className="inline-flex items-center gap-[8px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold transition shadow-xs disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
                  >
                    {isExportingExcel ? (
                      <>
                        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                        <span>Menyiapkan Excel...</span>
                      </>
                    ) : (
                      <>
                        <FileSpreadsheet size={15} aria-hidden="true" />
                        <span>Ekspor Excel</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </search>

            {isRekapLoading && !hasLoadedRekap ? (
              <section
                role="status"
                aria-live="polite"
                className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden"
              >
                <span className="sr-only">Memuat tabel rekap presensi...</span>
                <div className="h-[46px] bg-primary/90" />
                <div className="divide-y divide-gray-100 p-[16px] space-y-[16px] animate-pulse">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="grid grid-cols-6 gap-[16px] pt-[12px] first:pt-0">
                      <div className="h-[16px] bg-gray-200 rounded-[6px]" />
                      <div className="h-[16px] bg-gray-200 rounded-[6px] col-span-2" />
                      <div className="h-[16px] bg-gray-200 rounded-[6px]" />
                      <div className="h-[22px] bg-gray-200 rounded-full" />
                      <div className="h-[16px] bg-gray-200 rounded-[6px]" />
                    </div>
                  ))}
                </div>
              </section>
            ) : displayRekapData.length === 0 ? (
              <section className="bg-white rounded-[16px] border border-gray-200 shadow-sm px-[26px] py-[42px] text-center">
                <div className="w-[54px] h-[54px] rounded-[16px] bg-surface border border-gray-200 text-gray-400 flex items-center justify-center mx-auto mb-[16px]">
                  <FileText size={26} aria-hidden="true" />
                </div>
                <h3 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                  Belum Ada Data Presensi
                </h3>
                <p className="text-[13px] leading-[21px] text-gray-600 mt-[6px] max-w-sm mx-auto">
                  Tidak ditemukan catatan presensi untuk periode dan filter yang sedang dipilih.
                </p>
                {hasRekapFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setRekapFilterKelas('');
                      setRekapFilterStatus('');
                      setRekapSearch('');
                    }}
                    className="mt-[16px] inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-primary text-white text-[13px] font-semibold hover:bg-primary/90 transition"
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>Reset Filter</span>
                  </button>
                )}
              </section>
            ) : (
              <section
                aria-busy={isRekapLoading}
                className={`bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip transition-opacity duration-200 ${
                  isRekapLoading ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby="rekap-presensi-table-caption"
                  className="overflow-x-auto lg:overflow-visible scrollbar-custom focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <table className="w-full text-left border-separate border-spacing-0 whitespace-nowrap">
                    <caption id="rekap-presensi-table-caption" className="sr-only">
                      Tabel rekap data kehadiran siswa
                    </caption>
                    <thead className="sticky-page-thead bg-primary text-white">
                      <tr>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40 w-12"
                        >
                          No
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                        >
                          Tanggal
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                        >
                          Siswa
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                        >
                          Masuk
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                        >
                          Pulang
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                        >
                          Status
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                        >
                          Keterangan
                        </th>
                      </tr>
                    </thead>
                    <tbody className="text-[13px] leading-[21px]">
                      {visibleRekapData.map((log, idx) => {
                        const badge = getRekapBadgeMeta(log.status);
                        const StatusIcon = badge.Icon;
                        return (
                          <tr
                            key={log.id || idx}
                            className={`transition ${
                              idx % 2 === 1
                                ? 'bg-slate-50/60 hover:bg-primaryContainer/25'
                                : 'bg-white hover:bg-primaryContainer/25'
                            }`}
                          >
                            <td className="px-[16px] py-[12px] text-center font-semibold text-gray-500 border-b border-gray-100 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="px-[16px] py-[12px] font-semibold text-gray-700 border-b border-gray-100 tabular-nums">
                              {log.tanggal}
                            </td>
                            <th
                              scope="row"
                              className="px-[16px] py-[12px] border-b border-gray-100 font-normal"
                            >
                              <p className="font-semibold text-[#1A1818]">{log.nama}</p>
                              <p className="text-[10px] leading-[16px] text-gray-500 font-mono">
                                {log.nipd} • Kelas {log.kelas}
                              </p>
                            </th>
                            <td className="px-[16px] py-[12px] text-center font-mono font-semibold text-primary border-b border-gray-100 tabular-nums">
                              {log.waktu_masuk ? log.waktu_masuk.substring(0, 5) : '-'}
                            </td>
                            <td className="px-[16px] py-[12px] text-center font-mono font-semibold text-gray-700 border-b border-gray-100 tabular-nums">
                              {log.waktu_pulang ? log.waktu_pulang.substring(0, 5) : '-'}
                            </td>
                            <td className="px-[16px] py-[12px] text-center border-b border-gray-100">
                              <span
                                className={`inline-flex items-center gap-[6px] px-[10px] py-[4px] rounded-full text-[13px] font-semibold border ${badge.className}`}
                              >
                                <StatusIcon size={13} aria-hidden="true" />
                                <span>{log.status}</span>
                              </span>
                            </td>
                            <td className="px-[16px] py-[12px] text-gray-600 border-b border-gray-100 whitespace-normal max-w-xs">
                              {log.alasan && log.alasan !== '-' ? log.alasan : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {displayRekapData.length > visibleRekapLimit && (
                  <div className="px-[26px] py-[16px] bg-surface border-t border-gray-200 flex flex-wrap items-center justify-between gap-[10px]">
                    <p className="text-[13px] text-gray-600 tabular-nums">
                      Menampilkan <strong>{visibleRekapData.length}</strong> dari{' '}
                      <strong>{displayRekapData.length}</strong> catatan presensi
                    </p>
                    <button
                      type="button"
                      onClick={() => setVisibleRekapLimit((prev) => prev + 100)}
                      className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-primary text-[13px] font-semibold transition"
                    >
                      Tampilkan 100 Data Berikutnya ({displayRekapData.length - visibleRekapLimit} tersisa)
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* PANEL 4: PERINGATAN DISIPLIN */}
        {currentTab === 'peringatan' && (
          <div
            role="tabpanel"
            aria-labelledby="tab-presensi-guru-peringatan"
            className="space-y-[26px]"
          >
            <div className="bg-red-50/70 border border-red-200 rounded-[16px] p-[16px] sm:px-[26px] flex items-start gap-[16px]">
              <div className="w-[42px] h-[42px] rounded-[10px] bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <ShieldAlert size={20} aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-[16px] leading-[26px] font-semibold text-red-900">
                  Monitoring Ambang Pelanggaran Kedisiplinan
                </h3>
                <p className="text-[13px] leading-[21px] text-red-800/90 mt-[4px] max-w-3xl">
                  Siswa yang tercatat melanggar (Alfa, Bolos, atau Terlambat) sebanyak{' '}
                  <strong>≥ 3 kali dalam 7 hari / sepekan</strong> atau{' '}
                  <strong>≥ 6 kali dalam 30 hari / sebulan</strong> otomatis masuk daftar pembinaan
                  dan penerbitan surat panggilan wali murid.
                </p>
              </div>
            </div>

            <section
              aria-label="Ringkasan peringatan disiplin"
              className="grid grid-cols-2 lg:grid-cols-4 gap-[16px]"
            >
              {[
                { label: 'Total Siswa Terjaring', value: warningSummary.totalSiswa, sub: 'Siswa aktif', cls: 'text-red-700' },
                { label: 'Peringatan Mingguan', value: warningSummary.mingguanCount, sub: '≥ 3x dalam 1 pekan', cls: 'text-amber-800' },
                { label: 'Peringatan Bulanan', value: warningSummary.bulananCount, sub: '≥ 6x dalam 1 bulan', cls: 'text-red-700' },
                { label: 'Total Kasus Pelanggaran', value: warningSummary.totalKasus, sub: 'Insiden tercatat', cls: 'text-primary' },
              ].map((card) => (
                <div
                  key={card.label}
                  className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] shadow-sm"
                >
                  <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600">
                    {card.label}
                  </p>
                  <p
                    className={`text-[26px] leading-[34px] tracking-[-0.015em] font-bold tabular-nums mt-[6px] ${card.cls}`}
                  >
                    {card.value}
                  </p>
                  <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px]">{card.sub}</p>
                </div>
              ))}
            </section>

            <search className="block bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-[16px] sm:px-[26px] border-b border-gray-100 flex flex-wrap items-center justify-between gap-[16px]">
                <div className="flex flex-wrap items-center gap-[6px]">
                  {PERINGATAN_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={peringatanFilterMode === m.id}
                      onClick={() => setPeringatanFilterMode(m.id)}
                      className={`min-h-[42px] px-[16px] py-[10px] rounded-[10px] text-[13px] font-semibold transition ${
                        peringatanFilterMode === m.id
                          ? 'bg-primary text-white shadow-xs'
                          : 'bg-gray-50 text-gray-700 border border-gray-200 hover:border-primary/40'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-[10px]">
                  {peringatanFilterMode === '7_hari' && (
                    <span className="inline-flex items-center gap-[6px] bg-amber-50 text-amber-800 border border-amber-200 px-[16px] py-[10px] rounded-[10px] text-[13px] font-semibold">
                      <Calendar size={15} aria-hidden="true" />
                      <span>Rolling 7 Hari Terakhir</span>
                    </span>
                  )}

                  {peringatanFilterMode === '30_hari' && (
                    <span className="inline-flex items-center gap-[6px] bg-red-50 text-red-700 border border-red-200 px-[16px] py-[10px] rounded-[10px] text-[13px] font-semibold">
                      <Calendar size={15} aria-hidden="true" />
                      <span>Rolling 30 Hari Terakhir</span>
                    </span>
                  )}

                  {peringatanFilterMode === 'mingguan' && (
                    <div className="inline-flex items-center gap-[4px] bg-gray-50 p-[4px] rounded-[10px] border border-gray-200">
                      <button
                        type="button"
                        onClick={() => setPeringatanWeekOffset((prev) => prev - 1)}
                        aria-label="Pekan sebelumnya"
                        className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center hover:bg-gray-200 rounded-[6px] text-gray-700 transition"
                      >
                        <ChevronLeft size={16} aria-hidden="true" />
                      </button>
                      <span className="text-[13px] font-semibold text-primary px-[10px]">
                        {formatWeekRangeLabel(peringatanWeekOffset)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPeringatanWeekOffset((prev) => prev + 1)}
                        aria-label="Pekan berikutnya"
                        className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center hover:bg-gray-200 rounded-[6px] text-gray-700 transition"
                      >
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                      {peringatanWeekOffset !== 0 && (
                        <button
                          type="button"
                          onClick={() => setPeringatanWeekOffset(0)}
                          className="ml-[4px] px-[10px] py-[6px] bg-primaryContainer text-primary font-semibold rounded-[6px] text-[10px]"
                        >
                          Pekan Ini
                        </button>
                      )}
                    </div>
                  )}

                  {(peringatanFilterMode === 'bulanan' || peringatanFilterMode === 'semua') && (
                    <>
                      <label htmlFor="peringatan-bulan" className="sr-only">
                        Bulan Peringatan
                      </label>
                      <select
                        id="peringatan-bulan"
                        value={peringatanBulan}
                        onChange={(e) => setPeringatanBulan(parseInt(e.target.value, 10))}
                        className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] text-[13px] font-semibold bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                      >
                        {BULAN_NAMA_LIST.map((bln, idx) => (
                          <option key={idx + 1} value={idx + 1}>
                            {bln}
                          </option>
                        ))}
                      </select>
                      <label htmlFor="peringatan-tahun" className="sr-only">
                        Tahun Peringatan
                      </label>
                      <select
                        id="peringatan-tahun"
                        value={peringatanTahun}
                        onChange={(e) => setPeringatanTahun(parseInt(e.target.value, 10))}
                        className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] text-[13px] font-semibold bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                      >
                        {yearOptions.map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </div>
              </div>

              <div className="p-[16px] sm:px-[26px] bg-surface/60 flex flex-wrap items-end gap-[16px]">
                <div className="flex flex-col gap-[6px]">
                  <label
                    htmlFor="peringatan-filter-kelas"
                    className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                  >
                    Kelas
                  </label>
                  <select
                    id="peringatan-filter-kelas"
                    value={peringatanFilterKelas}
                    onChange={(e) => setPeringatanFilterKelas(e.target.value)}
                    className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary outline-none text-[13px] bg-white font-semibold text-[#1A1818]"
                  >
                    <option value="">Semua Kelas</option>
                    {availableKelas.map((k) => (
                      <option key={k} value={k}>
                        Kelas {k}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-[6px]">
                  <label
                    htmlFor="peringatan-filter-kategori"
                    className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                  >
                    Kategori
                  </label>
                  <select
                    id="peringatan-filter-kategori"
                    value={peringatanFilterKategori}
                    onChange={(e) => setPeringatanFilterKategori(e.target.value)}
                    className="min-h-[42px] px-[16px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary outline-none text-[13px] bg-white font-semibold text-[#1A1818]"
                  >
                    <option value="semua">Semua Kategori</option>
                    <option value="bolos_alfa">Hanya Bolos &amp; Alfa</option>
                    <option value="terlambat">Hanya Terlambat</option>
                  </select>
                </div>

                <div className="flex flex-col gap-[6px] flex-1 min-w-[200px]">
                  <label
                    htmlFor="peringatan-search-input"
                    className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                  >
                    Cari Siswa
                  </label>
                  <div className="relative">
                    <Search
                      size={15}
                      aria-hidden="true"
                      className="absolute left-[12px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    />
                    <input
                      id="peringatan-search-input"
                      type="search"
                      placeholder="Nama siswa atau NIPD..."
                      value={peringatanSearch}
                      onChange={(e) => setPeringatanSearch(e.target.value)}
                      autoCorrect="off"
                      spellCheck={false}
                      className="w-full min-h-[42px] pl-[36px] pr-[36px] py-[10px] border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary outline-none text-[13px] bg-white"
                    />
                    {peringatanSearch && (
                      <button
                        type="button"
                        onClick={() => setPeringatanSearch('')}
                        aria-label="Hapus pencarian"
                        className="absolute right-[10px] top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-[10px] ml-auto">
                  {hasPeringatanFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setPeringatanFilterMode('semua');
                        setPeringatanFilterKelas('');
                        setPeringatanFilterKategori('semua');
                        setPeringatanSearch('');
                      }}
                      className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-[13px] font-semibold text-gray-700 transition"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Reset</span>
                    </button>
                  )}
                  <span className="px-[10px] py-[6px] rounded-full bg-primaryContainer text-primary text-[13px] font-semibold tabular-nums">
                    {displayPeringatanList.length} siswa
                  </span>
                </div>
              </div>
            </search>

            {isPeringatanLoading && !hasLoadedPeringatan ? (
              <section
                role="status"
                aria-live="polite"
                className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden"
              >
                <span className="sr-only">Mengevaluasi data pelanggaran kedisiplinan...</span>
                <div className="h-[46px] bg-primary/90" />
                <div className="divide-y divide-gray-100 p-[16px] space-y-[16px] animate-pulse">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <div key={idx} className="grid grid-cols-6 gap-[16px] pt-[12px] first:pt-0">
                      <div className="h-[16px] bg-gray-200 rounded-[6px]" />
                      <div className="h-[16px] bg-gray-200 rounded-[6px] col-span-2" />
                      <div className="h-[22px] bg-gray-200 rounded-full" />
                      <div className="h-[22px] bg-gray-200 rounded-full" />
                      <div className="h-[26px] bg-gray-200 rounded-[10px]" />
                    </div>
                  ))}
                </div>
              </section>
            ) : displayPeringatanList.length === 0 ? (
              <section className="bg-white rounded-[16px] border border-gray-200 shadow-sm px-[26px] py-[42px] text-center">
                <div className="w-[54px] h-[54px] rounded-[16px] bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto mb-[16px]">
                  <CheckCircle size={26} aria-hidden="true" />
                </div>
                <h3 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                  Tidak Ada Pelanggaran Disiplin
                </h3>
                <p className="text-[13px] leading-[21px] text-gray-600 mt-[6px] max-w-md mx-auto">
                  Tidak ditemukan siswa yang melampaui ambang batas pelanggaran (≥ 3x mingguan atau
                  ≥ 6x bulanan) pada filter saat ini.
                </p>
              </section>
            ) : (
              <section
                aria-busy={isPeringatanLoading}
                className={`bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip transition-opacity duration-200 ${
                  isPeringatanLoading ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby="peringatan-disiplin-table-caption"
                  className="overflow-x-auto lg:overflow-visible scrollbar-custom focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <table className="w-full text-left border-separate border-spacing-0 whitespace-nowrap">
                    <caption id="peringatan-disiplin-table-caption" className="sr-only">
                      Tabel siswa terjaring peringatan kedisiplinan presensi
                    </caption>
                    <thead className="sticky-page-thead bg-primary text-white">
                      <tr>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40 w-12"
                        >
                          No
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                        >
                          Siswa
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                        >
                          Kategori Peringatan
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                        >
                          Rincian
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                        >
                          Status Tindakan
                        </th>
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                        >
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="text-[13px] leading-[21px]">
                      {displayPeringatanList.map((item, index) => (
                        <tr
                          key={item.nipd}
                          className={`transition ${
                            index % 2 === 1
                              ? 'bg-slate-50/60 hover:bg-red-50/40'
                              : 'bg-white hover:bg-red-50/40'
                          }`}
                        >
                          <td className="px-[16px] py-[12px] text-center font-semibold text-gray-500 border-b border-gray-100 tabular-nums">
                            {index + 1}
                          </td>
                          <th
                            scope="row"
                            className="px-[16px] py-[12px] border-b border-gray-100 font-normal"
                          >
                            <p className="font-semibold text-[#1A1818]">{item.nama}</p>
                            <p className="text-[10px] leading-[16px] text-gray-500 font-mono">
                              NIPD: {item.nipd} • Kelas {item.kelas}
                            </p>
                            <p className="text-[10px] leading-[16px] mt-[2px]">
                              {item.wa_ortu ? (
                                <span className="text-emerald-700 font-semibold">
                                  WA Ortu: {item.wa_ortu}
                                </span>
                              ) : (
                                <span className="text-gray-400 italic">Tanpa kontak WA</span>
                              )}
                            </p>
                          </th>
                          <td className="px-[16px] py-[12px] border-b border-gray-100">
                            <div className="flex flex-wrap gap-[6px] max-w-[240px]">
                              {item.is7Days && (
                                <span className="inline-flex items-center gap-[4px] px-[10px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
                                  <AlertTriangle size={11} aria-hidden="true" /> 7 Hari:{' '}
                                  {item.count7Days}x
                                </span>
                              )}
                              {item.isMingguan && (
                                <span className="inline-flex items-center gap-[4px] px-[10px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
                                  <AlertTriangle size={11} aria-hidden="true" /> Mingguan:{' '}
                                  {item.countMinggu}x
                                </span>
                              )}
                              {item.is30Days && (
                                <span className="inline-flex items-center gap-[4px] px-[10px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-red-50 text-red-700 border border-red-200 tabular-nums">
                                  <AlertCircle size={11} aria-hidden="true" /> 30 Hari:{' '}
                                  {item.count30Days}x
                                </span>
                              )}
                              {item.isBulanan && (
                                <span className="inline-flex items-center gap-[4px] px-[10px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-red-50 text-red-700 border border-red-200 tabular-nums">
                                  <AlertCircle size={11} aria-hidden="true" /> Bulanan:{' '}
                                  {item.countBulan}x
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-[16px] py-[12px] text-center border-b border-gray-100">
                            <div className="inline-flex items-center gap-[6px] tabular-nums">
                              <span
                                className="px-[8px] py-[2px] rounded-[6px] text-[10px] leading-[16px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
                                title="Terlambat"
                              >
                                T: {item.jmlTerlambat}
                              </span>
                              <span
                                className="px-[8px] py-[2px] rounded-[6px] text-[10px] leading-[16px] font-bold bg-red-50 text-red-700 border border-red-200"
                                title="Bolos"
                              >
                                B: {item.jmlBolos}
                              </span>
                              <span
                                className="px-[8px] py-[2px] rounded-[6px] text-[10px] leading-[16px] font-bold bg-red-50 text-red-700 border border-red-200"
                                title="Alfa"
                              >
                                A: {item.jmlAlfa}
                              </span>
                            </div>
                          </td>
                          <td className="px-[16px] py-[12px] text-center border-b border-gray-100">
                            {item.isBulanan || item.is30Days ? (
                              <span className="inline-flex px-[10px] py-[4px] rounded-full text-[10px] leading-[16px] font-bold bg-red-600 text-white">
                                Surat Panggilan (SP 2)
                              </span>
                            ) : (
                              <span className="inline-flex px-[10px] py-[4px] rounded-full text-[10px] leading-[16px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                                Peringatan Lisan / SP 1
                              </span>
                            )}
                          </td>
                          <td className="px-[16px] py-[12px] text-center border-b border-gray-100">
                            <div className="inline-flex items-center justify-center gap-[6px]">
                              <button
                                type="button"
                                onClick={() => setSelectedViolator(item)}
                                aria-label={`Lihat log pelanggaran ${item.nama}`}
                                className="inline-flex items-center gap-[4px] min-h-[38px] px-[10px] py-[6px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-gray-800 font-semibold text-[13px] transition"
                              >
                                <Eye size={14} aria-hidden="true" />
                                <span>Log</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setSuratPeringatanModal(item)}
                                aria-label={`Cetak surat peringatan ${item.nama}`}
                                className="inline-flex items-center gap-[4px] min-h-[38px] px-[10px] py-[6px] rounded-[10px] bg-primaryContainer hover:bg-primary/15 text-primary font-semibold text-[13px] transition"
                              >
                                <Printer size={14} aria-hidden="true" />
                                <span>Surat</span>
                              </button>

                              {getValidWaNumber(item.wa_ortu) && (
                                <button
                                  type="button"
                                  onClick={() => handleSendWaPeringatan(item)}
                                  aria-label={`Kirim peringatan WhatsApp ke orang tua ${item.nama}`}
                                  className="inline-flex items-center gap-[4px] min-h-[38px] px-[10px] py-[6px] rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[13px] transition"
                                >
                                  <Send size={14} aria-hidden="true" />
                                  <span>WA</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* MODAL 1: DETAIL LOG PELANGGARAN SISWA */}
      {selectedViolator && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-log-pelanggaran-title"
          className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-[16px] backdrop-blur-sm print:hidden"
          onClick={() => setSelectedViolator(null)}
        >
          <div
            className="bg-white rounded-[16px] max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-gray-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-[26px] py-[16px] bg-primary text-white flex justify-between items-start gap-[16px]">
              <div>
                <div className="flex flex-wrap items-center gap-[8px] mb-[4px]">
                  <span className="px-[10px] py-[2px] rounded-full bg-white/15 text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em]">
                    Detail Log Pelanggaran
                  </span>
                  <span className="px-[10px] py-[2px] rounded-full bg-secondary text-primary text-[10px] leading-[16px] font-bold">
                    Kelas {selectedViolator.kelas}
                  </span>
                </div>
                <h3 id="modal-log-pelanggaran-title" className="text-[20px] leading-[26px] font-semibold">
                  {selectedViolator.nama}
                </h3>
                <p className="text-indigo-200 text-[13px] leading-[21px] font-mono mt-[2px]">
                  NIPD: {selectedViolator.nipd}
                  {selectedViolator.wa_ortu ? ` • WA: ${selectedViolator.wa_ortu}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedViolator(null)}
                aria-label="Tutup dialog"
                className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 rounded-[10px] transition"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-[10px] p-[16px] bg-surface border-b border-gray-200 text-center">
              {[
                { label: 'Terlambat', value: selectedViolator.jmlTerlambat, cls: 'text-amber-800' },
                { label: 'Bolos', value: selectedViolator.jmlBolos, cls: 'text-red-700' },
                { label: 'Alfa', value: selectedViolator.jmlAlfa, cls: 'text-red-700' },
              ].map((stat) => (
                <div key={stat.label} className="bg-white p-[12px] rounded-[10px] border border-gray-200">
                  <span className="text-[10px] leading-[16px] font-semibold text-gray-600 uppercase tracking-[0.04em] block">
                    {stat.label}
                  </span>
                  <span className={`text-[20px] leading-[26px] font-bold tabular-nums ${stat.cls}`}>
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>

            <div className="p-[26px] overflow-y-auto flex-1 scrollbar-custom">
              <h4 className="font-semibold text-[#1A1818] mb-[12px] text-[16px] leading-[26px] flex items-center gap-[8px]">
                <Clock size={16} className="text-primary" aria-hidden="true" />
                <span>Riwayat Pelanggaran Terdata</span>
              </h4>
              <div className="border border-gray-200 rounded-[10px] overflow-x-auto">
                <table className="w-full text-left border-separate border-spacing-0 text-[13px]">
                  <thead className="bg-primary text-white uppercase text-[10px] tracking-[0.04em] font-bold">
                    <tr>
                      <th scope="col" className="px-[16px] py-[10px]">
                        Tanggal
                      </th>
                      <th scope="col" className="px-[16px] py-[10px] text-center">
                        Masuk
                      </th>
                      <th scope="col" className="px-[16px] py-[10px] text-center">
                        Pulang
                      </th>
                      <th scope="col" className="px-[16px] py-[10px] text-center">
                        Status
                      </th>
                      <th scope="col" className="px-[16px] py-[10px]">
                        Keterangan
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {selectedViolator.violationsList?.length > 0 ? (
                      selectedViolator.violationsList.map((v, idx) => (
                        <tr key={idx} className="hover:bg-surface transition">
                          <td className="px-[16px] py-[10px] font-semibold text-[#1A1818] tabular-nums">
                            {v.tanggal}
                          </td>
                          <td className="px-[16px] py-[10px] text-center font-mono text-primary font-semibold">
                            {v.waktu_masuk ? v.waktu_masuk.substring(0, 5) : '-'}
                          </td>
                          <td className="px-[16px] py-[10px] text-center font-mono text-gray-700 font-semibold">
                            {v.waktu_pulang ? v.waktu_pulang.substring(0, 5) : '-'}
                          </td>
                          <td className="px-[16px] py-[10px] text-center">
                            <span
                              className={`inline-flex px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold uppercase border ${
                                v.status === 'Terlambat'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              {v.status}
                            </span>
                          </td>
                          <td className="px-[16px] py-[10px] text-gray-600">{v.alasan || '-'}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="5" className="px-[16px] py-[26px] text-center text-gray-400">
                          Tidak ada rincian log pelanggaran.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-[26px] py-[16px] bg-surface border-t border-gray-200 flex flex-wrap justify-end items-center gap-[10px]">
              <button
                type="button"
                onClick={() => setSelectedViolator(null)}
                className="min-h-[42px] px-[16px] py-[10px] text-gray-700 hover:bg-gray-200/70 font-semibold rounded-[10px] text-[13px] transition mr-auto"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const violator = selectedViolator;
                  setSelectedViolator(null);
                  setSuratPeringatanModal(violator);
                }}
                className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] bg-primaryContainer text-primary hover:bg-primary/15 font-semibold rounded-[10px] text-[13px] transition"
              >
                <Printer size={15} aria-hidden="true" />
                <span>Cetak Surat Peringatan</span>
              </button>
              {selectedViolator.wa_ortu && (
                <button
                  type="button"
                  onClick={() => handleSendWaPeringatan(selectedViolator)}
                  disabled={isSendingWa}
                  className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-[10px] text-[13px] transition shadow-xs disabled:opacity-60"
                >
                  {isSendingWa ? (
                    <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Send size={15} aria-hidden="true" />
                  )}
                  <span>Kirim Peringatan WA</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: CETAK SURAT PERINGATAN & PANGGILAN RESMI SEKOLAH */}
      {suratPeringatanModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-surat-peringatan-title"
          className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-[16px] backdrop-blur-sm overflow-y-auto print:static print:inset-auto print:bg-white print:p-0 print:block"
          onClick={() => setSuratPeringatanModal(null)}
        >
          <div
            className="bg-white rounded-[16px] max-w-3xl w-full my-8 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] print:max-h-none print:shadow-none print:rounded-none print:my-0 print:max-w-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-[26px] py-[16px] bg-primary text-white flex justify-between items-center gap-[16px] print:hidden">
              <div className="flex items-center gap-[10px] min-w-0">
                <ShieldAlert className="text-secondary shrink-0" size={18} aria-hidden="true" />
                <h4 id="modal-surat-peringatan-title" className="font-semibold text-[16px] truncate">
                  Surat Panggilan Orang Tua / Peringatan Kedisiplinan
                </h4>
              </div>
              <div className="flex items-center gap-[10px] shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-[10px] text-[13px] transition shadow-xs"
                >
                  <Printer size={15} aria-hidden="true" />
                  <span>Cetak Dokumen</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSuratPeringatanModal(null)}
                  aria-label="Tutup pratinjau surat"
                  className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 rounded-[10px] transition"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              className="p-8 md:p-12 overflow-y-auto bg-white text-gray-900 print:p-0 print:m-0 print:overflow-visible"
              id="surat-resmi-cetak"
            >
              <KopSurat dataLembaga={dataLembaga} />

              <div className="flex justify-between items-start text-xs mb-6">
                <div>
                  <p>
                    <strong>Nomor</strong> : {`042/SMPIT-HM/BK-DISP/${new Date().getFullYear()}`}
                  </p>
                  <p>
                    <strong>Lampiran</strong> : 1 (Satu) Lembar Rekap Kehadiran
                  </p>
                  <p>
                    <strong>Perihal</strong> :{' '}
                    <span className="font-bold underline">
                      Surat Panggilan Orang Tua / Wali Murid
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <p>
                    Subang,{' '}
                    {new Intl.DateTimeFormat('id-ID', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    }).format(new Date())}
                  </p>
                </div>
              </div>

              <div className="text-xs mb-6">
                <p>Kepada Yth.</p>
                <p>
                  <strong>Bapak/Ibu Orang Tua / Wali Murid dari:</strong>
                </p>
                <table className="mt-2 ml-4 text-xs">
                  <tbody>
                    <tr>
                      <td className="py-0.5 pr-4 font-semibold text-gray-600">Nama Siswa</td>
                      <td className="py-0.5 pr-2">:</td>
                      <td className="py-0.5 font-bold text-gray-900">{suratPeringatanModal.nama}</td>
                    </tr>
                    <tr>
                      <td className="py-0.5 pr-4 font-semibold text-gray-600">NIPD</td>
                      <td className="py-0.5 pr-2">:</td>
                      <td className="py-0.5 font-mono">{suratPeringatanModal.nipd}</td>
                    </tr>
                    <tr>
                      <td className="py-0.5 pr-4 font-semibold text-gray-600">Kelas</td>
                      <td className="py-0.5 pr-2">:</td>
                      <td className="py-0.5 font-bold">{suratPeringatanModal.kelas}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="mt-2">di Tempat</p>
              </div>

              <div className="text-xs leading-relaxed text-justify space-y-3 mb-8">
                <p>
                  <em>Assalamu'alaikum Warahmatullahi Wabarakatuh,</em>
                </p>
                <p>
                  Dengan hormat, sehubungan dengan evaluasi ketertiban dan kedisiplinan belajar di{' '}
                  {dataLembaga.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien'}, bersama surat ini
                  kami menginformasikan bahwa ananda yang bersangkutan telah tercatat melakukan
                  pelanggaran disiplin kehadiran dengan rincian akumulasi:
                </p>
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 my-2 print:break-inside-avoid">
                  <ul className="list-disc list-inside space-y-1 font-semibold text-gray-800">
                    {suratPeringatanModal.jmlTerlambat > 0 && (
                      <li>
                        Terlambat Masuk Sekolah:{' '}
                        <strong>{suratPeringatanModal.jmlTerlambat} kali</strong>
                      </li>
                    )}
                    {suratPeringatanModal.jmlBolos > 0 && (
                      <li>
                        Bolos / Meninggalkan Sekolah Tanpa Izin:{' '}
                        <strong>{suratPeringatanModal.jmlBolos} kali</strong>
                      </li>
                    )}
                    {suratPeringatanModal.jmlAlfa > 0 && (
                      <li>
                        Alfa / Tanpa Keterangan:{' '}
                        <strong>{suratPeringatanModal.jmlAlfa} kali</strong>
                      </li>
                    )}
                  </ul>
                  <p className="text-[11px] text-red-700 font-bold mt-2">
                    Status: {suratPeringatanModal.levelPeringatan || 'Peringatan Disiplin Siswa'}
                  </p>
                </div>
                <p>
                  Mengingat pentingnya proses pembinaan karakter dan kelancaran proses pembelajaran
                  ananda di sekolah, maka kami mengharapkan kehadiran Bapak/Ibu Orang Tua / Wali ke
                  sekolah untuk memenuhi panggilan ini:
                </p>
                <div className="ml-4 space-y-1">
                  <p>
                    <strong>Hari / Tanggal</strong> : Senin s.d. Kamis (Jam Kerja Sekolah)
                  </p>
                  <p>
                    <strong>Waktu</strong> : Pukul 08.00 - 11.00 WIB
                  </p>
                  <p>
                    <strong>Tempat</strong> : Ruang Bimbingan Konseling (BK){' '}
                    {dataLembaga.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien'}
                  </p>
                  <p>
                    <strong>Menemui</strong> : Guru BK &amp; Wali Kelas
                  </p>
                </div>
                <p>
                  Demikian surat pemberitahuan dan panggilan ini kami sampaikan. Atas perhatian,
                  pengertian, dan kerja sama yang baik dari Bapak/Ibu, kami ucapkan terima kasih.
                </p>
                <p>
                  <em>Wassalamu'alaikum Warahmatullahi Wabarakatuh.</em>
                </p>
              </div>

              <div className="grid grid-cols-3 text-center text-xs gap-4 mt-8 pt-4 print:break-inside-avoid">
                <div>
                  <p className="text-gray-500 mb-16">Wali Kelas {suratPeringatanModal.kelas},</p>
                  <p className="font-bold border-t border-gray-300 pt-1 inline-block min-w-[120px]">
                    {waliKelasMap[suratPeringatanModal.kelas]?.nama || '( ................................ )'}
                  </p>
                  {waliKelasMap[suratPeringatanModal.kelas]?.nipLabel ? (
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      {waliKelasMap[suratPeringatanModal.kelas].nipLabel}
                    </p>
                  ) : null}
                </div>
                <div>
                  <p className="text-gray-500 mb-16">Guru BK,</p>
                  <p className="font-bold border-t border-gray-300 pt-1 inline-block min-w-[120px]">
                    {dataGuruBk.nama || '( ................................ )'}
                  </p>
                  {dataGuruBk.nipLabel ? (
                    <p className="text-[11px] text-gray-600 mt-0.5">{dataGuruBk.nipLabel}</p>
                  ) : null}
                </div>
                <div>
                  <p className="text-gray-500 mb-16">Kepala Sekolah,</p>
                  <p className="font-bold border-t border-gray-300 pt-1 inline-block min-w-[120px]">
                    {dataKepsek.nama || dataLembaga.kepala_sekolah || 'Abdul Manaf, S.Pd'}
                  </p>
                  {dataKepsek.nipLabel ? (
                    <p className="text-[11px] text-gray-600 mt-0.5">{dataKepsek.nipLabel}</p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Sub-component for QR Scanner with Camera Switching
function QrScanner({ onScan, isProcessing }) {
  const qrCodeId = useRef(`qr-reader-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
  const onScanRef = useRef(onScan);
  const isProcessingRef = useRef(isProcessing);

  const [cameraFacing, setCameraFacing] = useState('environment');
  const [cameraList, setCameraList] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [isSwitching, setIsSwitching] = useState(false);
  const [scannerError, setScannerError] = useState('');

  useEffect(() => {
    onScanRef.current = onScan;
    isProcessingRef.current = isProcessing;
  }, [onScan, isProcessing]);

  useEffect(() => {
    let isMounted = true;
    Html5Qrcode.getCameras()
      .then((devices) => {
        if (isMounted && devices?.length > 0) setCameraList(devices);
      })
      .catch((err) => console.warn('Could not list cameras:', err));
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    let scannerInstance = null;
    let containerEl = null;
    setIsSwitching(true);
    setScannerError('');

    const releaseMediaTracks = (el) => {
      if (!el) return;
      el.querySelectorAll('video').forEach((video) => {
        const stream = video.srcObject;
        if (stream && typeof stream.getTracks === 'function') {
          stream.getTracks().forEach((track) => track.stop());
        }
        video.srcObject = null;
      });
    };

    const stopScannerSafely = async (instance, el) => {
      try {
        if (instance) {
          const state = typeof instance.getState === 'function' ? instance.getState() : 0;
          if (instance.isScanning || state === 2 || state === 3) {
            await instance.stop();
          }
          try {
            await instance.clear();
          } catch {
            // Abaikan jika elemen DOM sudah di-unmount
          }
        }
      } catch (e) {
        console.warn('Cleanup scanner error:', e);
      } finally {
        releaseMediaTracks(el);
      }
    };

    const startScanner = async () => {
      if (!isMounted) return;
      try {
        const el = document.getElementById(qrCodeId.current);
        if (!el || !isMounted) return;
        containerEl = el;
        el.innerHTML = '';

        const instance = new Html5Qrcode(qrCodeId.current);
        scannerInstance = instance;

        const config = {
          fps: 10,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const edgeSize = Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72);
            return { width: Math.max(edgeSize, 220), height: Math.max(edgeSize, 220) };
          },
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        };

        const cameraTarget = selectedCameraId
          ? { deviceId: { exact: selectedCameraId } }
          : { facingMode: cameraFacing };

        const handleSuccess = (decodedText) => {
          if (isMounted && !isProcessingRef.current && onScanRef.current) {
            onScanRef.current(decodedText);
          }
        };

        let started = false;
        try {
          await instance.start(cameraTarget, config, handleSuccess, () => {});
          started = true;
        } catch (firstErr) {
          if (!isMounted) {
            await stopScannerSafely(instance, el);
            return;
          }
          console.warn('Camera start with target failed, trying fallback:', firstErr);
          try {
            await instance.start({ facingMode: 'user' }, config, handleSuccess, () => {});
            started = true;
          } catch (secondErr) {
            console.error('All camera starts failed:', secondErr);
            if (isMounted) {
              setScannerError(
                'Gagal mengakses kamera. Pastikan izin kamera telah diberikan di browser.'
              );
            }
          }
        }

        // Jika komponen ter-unmount saat start() masih in-flight (mis. pindah tab atau hari libur terdeteksi),
        // langsung matikan kamera dan hentikan seluruh MediaStream track.
        if (!isMounted && started) {
          await stopScannerSafely(instance, el);
        }
      } catch (err) {
        console.error('Error init scanner:', err);
        if (isMounted) setScannerError('Terjadi kendala saat membuka kamera.');
      } finally {
        if (isMounted) setIsSwitching(false);
      }
    };

    let startPromise = null;
    const timer = setTimeout(() => {
      startPromise = startScanner();
    }, 120);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      const cleanup = () => stopScannerSafely(scannerInstance, containerEl);
      if (startPromise) {
        startPromise.finally(cleanup);
      } else {
        cleanup();
      }
    };
  }, [cameraFacing, selectedCameraId]);

  const handleSwitchCamera = () => {
    if (isSwitching) return;
    if (cameraList.length > 1) {
      const nextIndex = (cameraList.findIndex((c) => c.id === selectedCameraId) + 1) % cameraList.length;
      setSelectedCameraId(cameraList[nextIndex].id);
    } else {
      setSelectedCameraId('');
      setCameraFacing((prev) => (prev === 'environment' ? 'user' : 'environment'));
    }
  };

  const cameraLabel = selectedCameraId
    ? cameraList.find((c) => c.id === selectedCameraId)?.label || 'Kamera Aktif'
    : cameraFacing === 'environment'
      ? 'Kamera Belakang'
      : 'Kamera Depan';

  return (
    <div className="relative w-full rounded-[16px] overflow-hidden bg-black">
      <div
        id={qrCodeId.current}
        className="w-full min-h-[320px] aspect-[4/3] bg-black flex items-center justify-center [&_video]:w-full [&_video]:h-full [&_video]:object-cover"
      />

      <div className="absolute top-[12px] left-[12px] right-[12px] flex items-center justify-between z-10 pointer-events-none">
        <div className="pointer-events-auto bg-black/65 backdrop-blur-md text-white text-[10px] leading-[16px] font-bold px-[10px] py-[6px] rounded-full flex items-center gap-[6px] shadow-md border border-white/10">
          <Camera size={13} className="text-secondary" aria-hidden="true" />
          <span className="truncate max-w-[140px] sm:max-w-[180px]">{cameraLabel}</span>
        </div>

        <button
          type="button"
          onClick={handleSwitchCamera}
          disabled={isSwitching || isProcessing}
          className="pointer-events-auto bg-white/95 hover:bg-white text-gray-800 active:scale-95 transition-all text-[13px] font-semibold px-[12px] py-[6px] rounded-full shadow-lg flex items-center gap-[6px] border border-gray-200 disabled:opacity-50"
          title="Beralih ke kamera lain"
        >
          <SwitchCamera
            size={15}
            className={`text-primary ${isSwitching ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Beralih Kamera</span>
        </button>
      </div>

      {cameraList.length > 1 && (
        <div className="absolute bottom-[12px] left-[12px] right-[12px] z-10">
          <label htmlFor={`${qrCodeId.current}-select`} className="sr-only">
            Pilih perangkat kamera
          </label>
          <select
            id={`${qrCodeId.current}-select`}
            value={selectedCameraId}
            onChange={(e) => setSelectedCameraId(e.target.value)}
            className="w-full bg-black/75 backdrop-blur-md text-white text-[13px] font-semibold px-[12px] py-[8px] rounded-[10px] border border-white/20 outline-none cursor-pointer"
          >
            <option value="">
              Otomatis ({cameraFacing === 'environment' ? 'Kamera Belakang' : 'Kamera Depan'})
            </option>
            {cameraList.map((cam, idx) => (
              <option key={cam.id || idx} value={cam.id} className="bg-gray-900 text-white">
                {cam.label || `Kamera ${idx + 1}`}
              </option>
            ))}
          </select>
        </div>
      )}

      {scannerError && (
        <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center p-[26px] text-center z-20">
          <AlertCircle size={36} className="text-red-400 mb-[10px]" aria-hidden="true" />
          <p className="text-[16px] leading-[26px] font-semibold text-white mb-[4px]">
            Akses Kamera Terkendala
          </p>
          <p className="text-[13px] leading-[21px] text-gray-300 mb-[16px] max-w-xs">
            {scannerError}
          </p>
          <button
            type="button"
            onClick={handleSwitchCamera}
            className="min-h-[42px] px-[16px] py-[10px] bg-primary hover:bg-primary/90 text-white text-[13px] font-semibold rounded-[10px] transition flex items-center gap-[8px]"
          >
            <SwitchCamera size={15} aria-hidden="true" />
            <span>Coba Beralih Kamera</span>
          </button>
        </div>
      )}
    </div>
  );
}
