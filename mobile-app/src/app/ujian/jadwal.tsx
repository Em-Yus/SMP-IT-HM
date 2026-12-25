import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Alert,
  Platform,
  ToastAndroid,
  Modal,
  Switch,
  Animated,
  Easing,
  StatusBar,
} from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Picker } from '@react-native-picker/picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import {
  distributeStudentsEvenlyByClass,
  buildRoomSeatingOrder,
  buildRoomsForPrint,
  generateDenahTempatDudukHtml,
  generateKartuMejaHtml,
} from '../../utils/cbtRuangHelper';
import * as Sharing from 'expo-sharing';
import {
  ChevronLeft,
  Calendar,
  Clock,
  Eye,
  BookOpenCheck,
  FileQuestion,
  Search,
  Plus,
  Edit3,
  Trash2,
  Printer,
  FileText,
  X,
  Check,
  CalendarDays,
  Settings,
  ShieldAlert,
  Camera,
  Layers,
  Award,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  School,
  Building,
  Users,
  Shuffle,
  CheckSquare,
  Square,
  RotateCcw,
  FileCheck,
  CheckCircle2,
  AlertCircle,
  UserCheck,
  ClipboardList,
  Sparkles,
  AlertTriangle,
  BookOpen
} from 'lucide-react-native';
import { supabase } from '../../../services/supabaseClient';
import { getOperationalDate, getOperationalDayName, getLocalDate } from '../../utils/dateUtils';
import CbtKisiKisiModal from '../../components/CbtKisiKisiModal';
import {
  parseBankDeskripsiMeta,
  isKisiKisiOutdated,
} from '../../utils/cbtKisiKisiHelper';
import { getSapaanPegawai } from '../../utils/sapaanHelper';
import { resolveExamTimeFlags } from '../../utils/cbtExamTimeHelper';
import { resolveSoalPolicySettings } from '../../utils/cbtSoalGroupingHelper';
import {
  resolveJadwalRemedialSusulanFlags,
  encodeJadwalRemedialSusulanStatus,
} from '../../utils/cbtRemedialSusulanHelper';

// Komponen Teks Berjalan Kanan -> Kiri (hanya bergerak jika teks melebihi lebar kontainer)
function MobileMarqueeText({
  text,
  style,
  align = 'left',
}: {
  text: string;
  style?: any;
  align?: 'left' | 'center';
}) {
  const [containerW, setContainerW] = useState(0);
  const [textW, setTextW] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  const shouldScroll = containerW > 0 && textW > containerW + 2;

  useEffect(() => {
    translateX.stopAnimation();
    if (!shouldScroll) {
      translateX.setValue(0);
      return;
    }

    const distance = containerW + textW;
    const duration = Math.max(5500, Math.min(15000, Math.round(distance * 26)));

    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(translateX, {
          toValue: containerW,
          duration: 0,
          useNativeDriver: true,
        }),
        Animated.timing(translateX, {
          toValue: -textW,
          duration,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [shouldScroll, containerW, textW, text]);

  return (
    <View
      style={{
        overflow: 'hidden',
        width: '100%',
        alignItems: !shouldScroll && align === 'center' ? 'center' : 'flex-start',
      }}
      onLayout={(e) => setContainerW(e.nativeEvent.layout.width)}
    >
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false}>
        <Animated.Text
          numberOfLines={1}
          onLayout={(e) => setTextW(e.nativeEvent.layout.width)}
          style={[style, { transform: [{ translateX }] }]}
        >
          {text}
        </Animated.Text>
      </ScrollView>
    </View>
  );
}

export default function UjianJadwal() {
  const insets = useSafeAreaInsets();

  // Data State
  const [jadwalList, setJadwalList] = useState<any[]>([]);
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [mapelList, setMapelList] = useState<any[]>([]);
  const [ruangList, setRuangList] = useState<any[]>([]);
  const [bankSoalList, setBankSoalList] = useState<any[]>([]);
  const [pembelajaranList, setPembelajaranList] = useState<any[]>([]);
  const [activePanitia, setActivePanitia] = useState<any>(null);
  const [activeSop, setActiveSop] = useState<any>(null);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isOperatorOnly, setIsOperatorOnly] = useState(false);
  const [isOperatorOrPanitiaCore, setIsOperatorOrPanitiaCore] = useState(false);
  const [isWakaKurikulum, setIsWakaKurikulum] = useState(false);
  const [taughtMapelIds, setTaughtMapelIds] = useState<string[]>([]);

  // Page States
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [printingRekap, setPrintingRekap] = useState(false);

  // Filters (18.00 Rollover)
  const [filterHari, setFilterHari] = useState<string>(() => getOperationalDayName());
  const prevFilterHariRef = useRef<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const handleSearchFocus = () => {
    if (filterHari !== 'Semua') {
      prevFilterHariRef.current = filterHari;
      setFilterHari('Semua');
    }
  };

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    if (val.trim().length > 0) {
      if (filterHari !== 'Semua') {
        if (!prevFilterHariRef.current) prevFilterHariRef.current = filterHari;
        setFilterHari('Semua');
      }
    } else if (prevFilterHariRef.current) {
      setFilterHari(prevFilterHariRef.current);
      prevFilterHariRef.current = null;
    }
  };

  const handleSearchBlur = () => {
    if (!searchQuery.trim() && prevFilterHariRef.current) {
      setFilterHari(prevFilterHariRef.current);
      prevFilterHariRef.current = null;
    }
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    if (prevFilterHariRef.current) {
      setFilterHari(prevFilterHariRef.current);
      prevFilterHariRef.current = null;
    }
  };

  const handleSelectHari = (hari: string) => {
    prevFilterHariRef.current = null;
    setFilterHari(hari);
  };

  // Modal Tambah / Edit Jadwal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingModeKey, setTogglingModeKey] = useState('');

  const handleToggleRemedialSusulan = async (jadwal: any, kind: 'remedial' | 'susulan') => {
    const key = `${jadwal.id}:${kind}`;
    if (togglingModeKey === key) return;

    const currentFlags = resolveJadwalRemedialSusulanFlags(jadwal);
    const nextFlags = {
      bukaRemedial: kind === 'remedial' ? !currentFlags.bukaRemedial : currentFlags.bukaRemedial,
      bukaSusulan: kind === 'susulan' ? !currentFlags.bukaSusulan : currentFlags.bukaSusulan,
    };
    const nextStatus = encodeJadwalRemedialSusulanStatus(nextFlags);

    setTogglingModeKey(key);
    try {
      const { error } = await supabase
        .from('cbt_jadwal_ujian')
        .update({ status: nextStatus })
        .eq('id', jadwal.id);

      if (error) throw error;

      setJadwalList((prev: any[]) =>
        prev.map((item) =>
          Number(item.id) === Number(jadwal.id) ? { ...item, status: nextStatus } : item
        )
      );

      const labelJenis = kind === 'remedial' ? 'Remedial' : 'Susulan';
      const isNowOn = kind === 'remedial' ? nextFlags.bukaRemedial : nextFlags.bukaSusulan;
      const mapelLabel = jadwal.data_mapel?.nama_mapel || jadwal.nama_ujian || 'Ujian';
      const msg = isNowOn
        ? `${labelJenis} ${mapelLabel} AKTIF`
        : `${labelJenis} ${mapelLabel} DINONAKTIFKAN`;

      if (Platform.OS === 'android') {
        ToastAndroid.show(msg, ToastAndroid.SHORT);
      } else {
        Alert.alert('Info', msg);
      }
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal memperbarui status Remedial/Susulan.');
    } finally {
      setTogglingModeKey('');
    }
  };

  // DateTimePicker State
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [timePickerField, setTimePickerField] = useState<'jam_mulai' | 'jam_selesai' | null>(null);
  const [timePickerDate, setTimePickerDate] = useState(new Date());

  // Form State (Disimplifikasi: tanpa input Guru Pengampu, Ruang, dan Pengawas)
  const initialForm = {
    id: null as string | null,
    nama_ujian: '',
    jenis_ujian: 'PSTS',
    tanggal_ujian: getLocalDate(),
    hari: getOperationalDayName(),
    jam_mulai: '07:30',
    jam_selesai: '09:00',
    durasi_menit: 90,
    mapel_id: '',
    status: 'terjadwal',
    acak_soal: true,
    acak_opsi: true,
    wajib_dijawab: false,
    mode_berkelanjutan: true,
  };
  const [formData, setFormData] = useState(initialForm);

  // Modal Popup Kelas (Untuk Tombol Soal & Nilai)
  const [isKelasModalOpen, setIsKelasModalOpen] = useState(false);
  const [targetKelasAction, setTargetKelasAction] = useState<'soal' | 'nilai' | null>(null);
  const [selectedKelasId, setSelectedKelasId] = useState<string>('');
  const [availableKelasForModal, setAvailableKelasForModal] = useState<any[]>([]);
  const [activeJadwalItem, setActiveJadwalItem] = useState<any>(null);

  // Modal Popup Ruang (Untuk Tombol Awasi, Hadir Peserta, Hadir Pengawas & Berita Acara)
  const [isRuangModalOpen, setIsRuangModalOpen] = useState(false);
  const [targetRuangAction, setTargetRuangAction] = useState<'awasi' | 'hadir' | 'hadir_pengawas' | 'berita_acara' | null>(null);
  const [selectedRuangId, setSelectedRuangId] = useState<string>('');

  // Modal Pengaturan Ruang Peserta
  const [isRuangPesertaModalOpen, setIsRuangPesertaModalOpen] = useState(false);
  const [targetJadwalForRuang, setTargetJadwalForRuang] = useState<any>(null);
  const [applyToAllJadwal, setApplyToAllJadwal] = useState(true);
  const [modeRuang, setModeRuang] = useState<'default' | 'acak' | 'custom'>('default');
  const [alokasiSeatMap, setAlokasiSeatMap] = useState<Record<string, number>>({});
  const [selectedExamKelasNames, setSelectedExamKelasNames] = useState<string[]>([]);
  const [selectedActiveRuangIds, setSelectedActiveRuangIds] = useState<string[]>([]);
  const [siswaPesertaList, setSiswaPesertaList] = useState<any[]>([]);
  const [alokasiRuangMap, setAlokasiRuangMap] = useState<Record<string, string>>({});
  const [customTargetRuangId, setCustomTargetRuangId] = useState<string>('');
  const [loadingRuangPeserta, setLoadingRuangPeserta] = useState(false);
  const [savingRuangPeserta, setSavingRuangPeserta] = useState(false);
  const [searchSiswaRuang, setSearchSiswaRuang] = useState('');
  const [filterKelasRuang, setFilterKelasRuang] = useState('Semua');
  const [searchStatusSoal, setSearchStatusSoal] = useState('');
  // Pop-up filter ruangan sebelum cetak Denah Duduk / Kartu Meja (ringan per 1 ruangan)
  const [printRoomPickerDocType, setPrintRoomPickerDocType] = useState<'denah' | 'kartu' | null>(null);
  const [printRoomPickerRooms, setPrintRoomPickerRooms] = useState<any[]>([]);
  const [printingRoomId, setPrintingRoomId] = useState<string | null>(null);

  // Pengaturan Pengawas Setiap Ruangan
  const [guruList, setGuruList] = useState<any[]>([]);
  const [isPengawasRuangModalOpen, setIsPengawasRuangModalOpen] = useState(false);
  const [targetJadwalForPengawas, setTargetJadwalForPengawas] = useState<any>(null);
  const [pengawasRuangList, setPengawasRuangList] = useState<any[]>([]);
  const [loadingPengawasRuang, setLoadingPengawasRuang] = useState(false);
  const [savingPengawasRuang, setSavingPengawasRuang] = useState(false);
  const [globalPengawasId, setGlobalPengawasId] = useState('');
  const [jadwalPengawasRuangMap, setJadwalPengawasRuangMap] = useState<Record<string, any[]>>({});
  const [jadwalMengajarList, setJadwalMengajarList] = useState<any[]>([]);
  const [expandedPengampuMap, setExpandedPengampuMap] = useState<Record<string, boolean>>({});
  const [expandedPengawasMap, setExpandedPengawasMap] = useState<Record<string, boolean>>({});
  const [activeMainTab, setActiveMainTab] = useState<'jadwal' | 'kelengkapan' | 'kisi_kisi'>('jadwal');
  const [searchKisiKisi, setSearchKisiKisi] = useState('');
  const [filterKisiStatus, setFilterKisiStatus] = useState<'semua' | 'published' | 'draft' | 'belum'>('semua');
  const [selectedBankForKisi, setSelectedBankForKisi] = useState<any>(null);
  const [isKisiModalOpen, setIsKisiModalOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // Status dinamis mengikuti waktu sekarang: sebelum -> 'terjadwal', saat -> 'berlangsung', selesai -> 'selesai'
  const getDynamicJadwalStatus = (j: any): 'terjadwal' | 'berlangsung' | 'selesai' => {
    if (!j?.tanggal_ujian || !j?.jam_mulai || !j?.jam_selesai) {
      return (j?.status as any) || 'terjadwal';
    }
    const [y, m, d] = String(j.tanggal_ujian).slice(0, 10).split('-').map(Number);
    const [sh, sm] = String(j.jam_mulai).split(':').map(Number);
    const [eh, em] = String(j.jam_selesai).split(':').map(Number);
    if (!y || !m || !d || Number.isNaN(sh) || Number.isNaN(sm) || Number.isNaN(eh) || Number.isNaN(em)) {
      return (j?.status as any) || 'terjadwal';
    }
    const startMs = new Date(y, m - 1, d, sh, sm, 0, 0).getTime();
    const endMs = new Date(y, m - 1, d, eh, em, 59, 999).getTime();
    if (nowMs < startMs) return 'terjadwal';
    if (nowMs <= endMs) return 'berlangsung';
    return 'selesai';
  };

  // Modal Pengaturan Ujian CBT (Sinkron 12 kolom penuh dengan setup_cbt_pengaturan_ujian.sql & Web-App)
  const [isPengaturanModalOpen, setIsPengaturanModalOpen] = useState(false);
  const [savingPengaturan, setSavingPengaturan] = useState(false);
  const [pengaturanData, setPengaturanData] = useState({
    id: null as number | null,
    waktu_mulai_fleksibel: false,
    waktu_selesai_fleksibel: false,
    izinkan_soal_pg: true,
    izinkan_soal_isian: true,
    izinkan_soal_esai: true,
    minimal_kata_esai: 5,
    hentikan_timer: false,
    tampilkan_kamera: true,
    durasi_blokir_menit: 5,
    blokir_menengok: true,
    blokir_tekan_tombol: true,
    blokir_keluar_browser: true,
    tampilkan_hasil: false,
    tampilkan_ranking: false,
    tampilkan_kesalahan: false,
    tampilkan_tombol_selesai_menit: 15,
    gunakan_keyboard_aman: false,
  });

  const handleToggleJenisSoalSetting = (
    field: 'izinkan_soal_pg' | 'izinkan_soal_isian' | 'izinkan_soal_esai',
    nextVal: boolean
  ) => {
    const nextState = { ...pengaturanData, [field]: nextVal };
    if (!nextState.izinkan_soal_pg && !nextState.izinkan_soal_isian && !nextState.izinkan_soal_esai) {
      Alert.alert(
        'Minimal 1 Jenis Soal Aktif',
        'Pilih minimal satu jenis soal (Pilihan Ganda, Jawaban Singkat, atau Esai) agar guru tetap dapat menyusun soal ujian.'
      );
      return;
    }
    setPengaturanData(nextState);
  };

  const liveSoalPolicy = resolveSoalPolicySettings(pengaturanData);

  useEffect(() => {
    initData();
  }, []);

  const initData = async () => {
    try {
      setLoading(true);
      await Promise.all([fetchUserInfo(), fetchMetadata(), fetchJadwal(), fetchPengaturan()]);
    } catch (err) {
      console.error('Error init jadwal page:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const fetchUserInfo = async () => {
    try {
      const userStr = await AsyncStorage.getItem('user_guru');
      if (userStr) {
        const u = JSON.parse(userStr);
        setCurrentUser(u);

        // 1. Cek Jabatan Guru
        const { data: jg } = await supabase
          .from('jabatan_guru')
          .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
          .eq('guru_id', u.id)
          .maybeSingle();

        // 2. Cek Struktur Panitia CBT
        const { data: panitia } = await supabase
          .from('cbt_struktur_panitia')
          .select('*')
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();

        const roles: string[] = [];
        if (jg) {
          [jg.jabatan_utama, jg.jabatan_lain_1, jg.jabatan_lain_2, jg.jabatan_lain_3].forEach(r => {
            if (r) roles.push(r);
          });
        }

        const isOp = u.role === 'admin' || roles.some(r => {
          const l = (r || '').toLowerCase();
          return l.includes('operator') || l.includes('admin');
        });

        const isKetua = Boolean(
          (panitia?.ketua_panitia_guru_id && Number(panitia.ketua_panitia_guru_id) === Number(u.id)) ||
          roles.some(r => {
            const l = (r || '').toLowerCase();
            return l.includes('ketua panitia') || l.includes('ketua ujian');
          })
        );
        const isSekretaris = Boolean(
          (panitia?.sekretaris_guru_id && Number(panitia.sekretaris_guru_id) === Number(u.id)) ||
          roles.some(r => {
            const l = (r || '').toLowerCase();
            return l.includes('sekretaris panitia') || l.includes('sekretaris ujian');
          })
        );

        // Core OPS / Panitia (Operator, Ketua Panitia, Sekretaris Panitia)
        const isCore = isOp || isKetua || isSekretaris;

        // Waka Kurikulum (Hanya Kurikulum, bukan Wakasek Kesiswaan atau waka lainnya)
        const isWaka = !isCore && roles.some(r => {
          const l = (r || '').toLowerCase();
          return l.includes('kurikulum');
        });

        setIsOperatorOnly(isOp);
        setIsOperatorOrPanitiaCore(isCore);
        setIsWakaKurikulum(isWaka);

        // 3. Mapel yang diampu guru DARI TABEL PEMBELAJARAN
        const mapelIdsSet = new Set<string>();
        try {
          const [pemRes, jadRes] = await Promise.all([
            supabase.from('pembelajaran').select('mapel_id, kelas_id').eq('guru_id', u.id),
            supabase.from('jadwal_pelajaran').select('mapel_id').eq('guru_id', u.id)
          ]);
          (pemRes.data || []).forEach((p: any) => { if (p.mapel_id) mapelIdsSet.add(String(p.mapel_id)); });
          (jadRes.data || []).forEach((j: any) => { if (j.mapel_id) mapelIdsSet.add(String(j.mapel_id)); });
        } catch (err) {
          console.error('Error fetching guru mapel from pembelajaran:', err);
        }
        setTaughtMapelIds(Array.from(mapelIdsSet));
      }
    } catch (e) {
      console.error('Error fetchUserInfo:', e);
    }
  };

  const fetchMetadata = async () => {
    try {
      const [kRes, mRes, rRes, bRes, sRes, pRes, jpRes, gRes] = await Promise.all([
        supabase.from('data_kelas').select('id, nama_kelas, ruang_id').order('nama_kelas'),
        supabase.from('data_mapel').select('id, nama_mapel').order('nama_mapel'),
        supabase.from('data_ruang').select('id, nama_ruang').order('nama_ruang'),
        supabase.from('cbt_bank_soal').select('*').order('judul'),
        supabase.from('cbt_sop_persetujuan').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('pembelajaran').select('id, guru_id, kelas_id, mapel_id, data_kelas(id, nama_kelas), data_guru(id, nama, tanggal_keluar)'),
        supabase.from('jadwal_pelajaran').select('id, guru_id, kelas_id, mapel_id, is_istirahat, data_kelas(id, nama_kelas), data_guru(id, nama, tanggal_keluar)'),
        supabase.from('data_guru').select('id, nama').is('tanggal_keluar', null).order('nama'),
      ]);

      if (kRes.data) {
        setKelasList(kRes.data);
        if (kRes.data.length > 0 && !selectedKelasId) {
          setSelectedKelasId(String(kRes.data[0].id));
        }
      }
      if (mRes.data) setMapelList(mRes.data);
      if (rRes.data) {
        setRuangList(rRes.data);
        if (rRes.data.length > 0 && !selectedRuangId) {
          setSelectedRuangId(String(rRes.data[0].id));
        }
      }
      if (bRes.data) setBankSoalList(bRes.data);
      if (sRes.data) setActiveSop(sRes.data);
      setJadwalMengajarList(jpRes.data || []);
      setPembelajaranList([...(pRes.data || []), ...(jpRes.data || [])]);
      if (gRes?.data) setGuruList(gRes.data);
    } catch (e) {
      console.error('Error fetchMetadata:', e);
    }
  };

  const fetchJadwal = async () => {
    try {
      const { data, error } = await supabase
        .from('cbt_jadwal_ujian')
        .select(`
          *,
          data_mapel(id, nama_mapel),
          data_kelas(id, nama_kelas),
          data_ruang(id, nama_ruang),
          guru_pengampu:data_guru!cbt_jadwal_ujian_guru_id_fkey(id, nama, nip),
          pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(id, nama, nip),
          cbt_bank_soal(id, judul, total_soal)
        `)
        .order('tanggal_ujian', { ascending: false })
        .order('jam_mulai', { ascending: true });

      if (error) throw error;
      setJadwalList(data || []);

      // Fetch room proctor mappings dari cbt_berita_acara (hanya guru aktif)
      const { data: baData } = await supabase
        .from('cbt_berita_acara')
        .select('jadwal_id, ruang_id, pengawas_guru_id, data_guru(id, nama, tanggal_keluar), data_ruang(id, nama_ruang)');

      const pMap: Record<string, any[]> = {};
      (baData || []).forEach((item: any) => {
        if (item.data_guru?.tanggal_keluar) return; // Abaikan jika guru sudah tidak aktif
        if (item.jadwal_id && item.pengawas_guru_id) {
          const jId = String(item.jadwal_id);
          if (!pMap[jId]) pMap[jId] = [];
          pMap[jId].push({
            ruang_id: item.ruang_id,
            nama_ruang: item.data_ruang?.nama_ruang || `Ruang ${item.ruang_id}`,
            guru_id: item.pengawas_guru_id,
            guru_nama: item.data_guru?.nama || '-'
          });
        }
      });
      setJadwalPengawasRuangMap(pMap);
    } catch (err: any) {
      console.error('Error fetchJadwal:', err);
      Alert.alert('Gagal Memuat', err.message || 'Terjadi kesalahan sistem.');
    }
  };

  const fetchPengaturan = async () => {
    try {
      const { data } = await supabase
        .from('cbt_pengaturan_ujian')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        const timeFlags = resolveExamTimeFlags(data);
        const soalPolicy = resolveSoalPolicySettings(data);
        setPengaturanData({
          id: data.id,
          waktu_mulai_fleksibel: timeFlags.waktuMulaiFleksibel,
          waktu_selesai_fleksibel: timeFlags.waktuSelesaiFleksibel,
          izinkan_soal_pg: soalPolicy.allowPg,
          izinkan_soal_isian: soalPolicy.allowIsian,
          izinkan_soal_esai: soalPolicy.allowEsai,
          minimal_kata_esai: soalPolicy.minEsaiWords,
          hentikan_timer: !!data.hentikan_timer,
          tampilkan_kamera: data.tampilkan_kamera !== false,
          durasi_blokir_menit: data.durasi_blokir_menit ?? 5,
          blokir_menengok: data.blokir_menengok !== false,
          blokir_tekan_tombol: data.blokir_tekan_tombol !== false,
          blokir_keluar_browser: data.blokir_keluar_browser !== false,
          tampilkan_hasil: !!data.tampilkan_hasil,
          tampilkan_ranking: !!data.tampilkan_ranking,
          tampilkan_kesalahan: !!data.tampilkan_kesalahan,
          tampilkan_tombol_selesai_menit: data.tampilkan_tombol_selesai_menit ?? 15,
          gunakan_keyboard_aman: !!data.gunakan_keyboard_aman,
        });
      }
    } catch (e) {
      console.error('Error load pengaturan cbt:', e);
    }
  };

  const handleSavePengaturan = async () => {
    try {
      setSavingPengaturan(true);
      const parsedDurasi = Number(pengaturanData.durasi_blokir_menit);
      const parsedMenitSelesai = Number(pengaturanData.tampilkan_tombol_selesai_menit);
      const mulaiFlex = Boolean(pengaturanData.waktu_mulai_fleksibel);
      const selesaiFlex = Boolean(pengaturanData.waktu_selesai_fleksibel);
      const resolvedSoalPolicy = resolveSoalPolicySettings(pengaturanData);
      const payload: any = {
        waktu_mulai_fleksibel: mulaiFlex,
        waktu_selesai_fleksibel: selesaiFlex,
        izinkan_soal_pg: resolvedSoalPolicy.allowPg,
        izinkan_soal_isian: resolvedSoalPolicy.allowIsian,
        izinkan_soal_esai: resolvedSoalPolicy.allowEsai,
        minimal_kata_esai: resolvedSoalPolicy.minEsaiWords,
        hentikan_timer: pengaturanData.hentikan_timer,
        tampilkan_kamera: pengaturanData.tampilkan_kamera,
        durasi_blokir_menit: Number.isNaN(parsedDurasi) ? 5 : Math.max(0, parsedDurasi),
        blokir_menengok: pengaturanData.blokir_menengok,
        blokir_tekan_tombol: pengaturanData.blokir_tekan_tombol,
        blokir_keluar_browser: pengaturanData.blokir_keluar_browser,
        tampilkan_hasil: pengaturanData.tampilkan_hasil,
        tampilkan_ranking: pengaturanData.tampilkan_ranking,
        tampilkan_kesalahan: pengaturanData.tampilkan_kesalahan,
        tampilkan_tombol_selesai_menit: Number.isNaN(parsedMenitSelesai) ? 15 : Math.max(0, parsedMenitSelesai),
        gunakan_keyboard_aman: Boolean(pengaturanData.gunakan_keyboard_aman),
        updated_at: new Date().toISOString(),
      };

      const saveRow = async (rowPayload: any) => {
        let targetId = pengaturanData.id;

        // Pengaman singleton: selalu periksa baris eksisting sebelum INSERT agar tidak pernah tercipta baris ke-2
        if (!targetId) {
          const { data: existingRow } = await supabase
            .from('cbt_pengaturan_ujian')
            .select('id')
            .order('updated_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (existingRow?.id) {
            targetId = existingRow.id;
            setPengaturanData((prev) => ({ ...prev, id: existingRow.id }));
          }
        }

        if (targetId) {
          const { error } = await supabase
            .from('cbt_pengaturan_ujian')
            .update(rowPayload)
            .eq('id', targetId);
          if (error) throw error;
          return targetId;
        }

        const { data: newRow, error } = await supabase
          .from('cbt_pengaturan_ujian')
          .insert([rowPayload])
          .select('id')
          .single();

        if (error) {
          // Jika terkena constraint singleton (race condition antar perangkat), langsung UPDATE baris yang sudah ada
          if (error.code === '23505') {
            const { data: raceRow } = await supabase
              .from('cbt_pengaturan_ujian')
              .select('id')
              .order('updated_at', { ascending: false })
              .order('id', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (raceRow?.id) {
              const { error: updErr } = await supabase
                .from('cbt_pengaturan_ujian')
                .update(rowPayload)
                .eq('id', raceRow.id);
              if (updErr) throw updErr;
              setPengaturanData((prev) => ({ ...prev, id: raceRow.id }));
              return raceRow.id;
            }
          }
          throw error;
        }

        if (newRow?.id) {
          setPengaturanData((prev) => ({ ...prev, id: newRow.id }));
          return newRow.id;
        }
        return null;
      };

      const OPTIONAL_COLS = [
        'gunakan_keyboard_aman',
        'izinkan_soal_pg',
        'izinkan_soal_isian',
        'izinkan_soal_esai',
        'minimal_kata_esai',
        'waktu_mulai_fleksibel',
        'waktu_selesai_fleksibel',
        'waktu_fleksibel',
        'waktu_selesai_tidak_fleksibel',
      ];
      let savedWithoutKeyboardCol = false;
      let savedWithoutSoalPolicyCols = false;
      const workingPayload: any = { ...payload };

      for (let attempt = 0; attempt <= OPTIONAL_COLS.length; attempt++) {
        try {
          await saveRow(workingPayload);
          break;
        } catch (saveErr: any) {
          const errMsg = String(saveErr?.message || '').toLowerCase();
          const isSchemaColErr = errMsg.includes('schema cache') || errMsg.includes('column');
          if (!isSchemaColErr || attempt === OPTIONAL_COLS.length) {
            throw saveErr;
          }
          const matchedCol = OPTIONAL_COLS.find(
            (col) => col in workingPayload && errMsg.includes(col)
          );
          if (matchedCol) {
            delete workingPayload[matchedCol];
            if (matchedCol === 'waktu_mulai_fleksibel') {
              workingPayload.waktu_fleksibel = mulaiFlex;
            } else if (matchedCol === 'waktu_selesai_fleksibel') {
              workingPayload.waktu_selesai_tidak_fleksibel = !selesaiFlex;
            } else if (matchedCol === 'gunakan_keyboard_aman') {
              savedWithoutKeyboardCol = true;
            } else if (
              matchedCol === 'izinkan_soal_pg' ||
              matchedCol === 'izinkan_soal_isian' ||
              matchedCol === 'izinkan_soal_esai' ||
              matchedCol === 'minimal_kata_esai'
            ) {
              savedWithoutSoalPolicyCols = true;
            }
          } else {
            let removedAny = false;
            for (const col of [
              'gunakan_keyboard_aman',
              'izinkan_soal_pg',
              'izinkan_soal_isian',
              'izinkan_soal_esai',
              'minimal_kata_esai',
              'waktu_mulai_fleksibel',
              'waktu_selesai_fleksibel',
            ]) {
              if (col in workingPayload) {
                delete workingPayload[col];
                if (col === 'gunakan_keyboard_aman') savedWithoutKeyboardCol = true;
                if (col.startsWith('izinkan_soal_') || col === 'minimal_kata_esai') {
                  savedWithoutSoalPolicyCols = true;
                }
                removedAny = true;
              }
            }
            if (!removedAny) throw saveErr;
          }
        }
      }

      if (savedWithoutSoalPolicyCols || (savedWithoutKeyboardCol && pengaturanData.gunakan_keyboard_aman)) {
        Alert.alert(
          'Pengaturan Sebagian Tersimpan',
          'Beberapa kolom baru (jenis soal aktif / minimal kata esai / keyboard aman) belum ada di tabel cbt_pengaturan_ujian. Jalankan setup_cbt_pengaturan_ujian.sql di Supabase SQL Editor lalu simpan ulang.'
        );
      } else {
        Alert.alert('Berhasil', 'Pengaturan sistem ujian CBT berhasil disimpan.');
      }
      setIsPengaturanModalOpen(false);
    } catch (e: any) {
      const msg = e?.message || 'Gagal menyimpan pengaturan ujian.';
      if (msg.toLowerCase().includes('column') || msg.toLowerCase().includes('schema cache')) {
        Alert.alert(
          'Kolom Database Belum Lengkap',
          'Jalankan file setup_cbt_pengaturan_ujian.sql di Supabase SQL Editor untuk melengkapi seluruh kolom cbt_pengaturan_ujian.'
        );
      } else {
        Alert.alert('Gagal', msg);
      }
    } finally {
      setSavingPengaturan(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await initData();
  };

  const calculateHari = (dateString: string) => {
    if (!dateString) return 'Senin';
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const d = new Date(dateString);
    return days[d.getDay()] || 'Senin';
  };

  // Pemetaan Guru Pengampu per Kelas untuk setiap Mapel langsung dari database Jadwal Mengajar (jadwal_pelajaran)
  const mapelPengampuPerKelasMap = useMemo(() => {
    const kelasById = new Map<number, string>();
    (kelasList || []).forEach((k: any) => kelasById.set(Number(k.id), k.nama_kelas));

    const guruById = new Map<number, string>();
    (guruList || []).forEach((g: any) => guruById.set(Number(g.id), g.nama || '-'));

    const temp: Record<string, Map<number, { kelas_id: number; nama_kelas: string; guruNames: Set<string> }>> = {};

    (jadwalMengajarList || []).forEach((row: any) => {
      if (row?.is_istirahat === true) return;
      if (!row?.mapel_id || !row?.kelas_id || !row?.guru_id) return;
      const guruRel = Array.isArray(row.data_guru) ? row.data_guru[0] : row.data_guru;
      const kelasRel = Array.isArray(row.data_kelas) ? row.data_kelas[0] : row.data_kelas;
      if (guruRel?.tanggal_keluar) return; // Abaikan guru non-aktif

      const mId = String(row.mapel_id);
      const kId = Number(row.kelas_id);
      const gId = Number(row.guru_id);
      const namaKelas = kelasRel?.nama_kelas || kelasById.get(kId) || `Kelas ${kId}`;
      const namaGuru = guruRel?.nama || guruById.get(gId);
      if (!namaKelas || !namaGuru) return;

      if (!temp[mId]) temp[mId] = new Map();
      if (!temp[mId].has(kId)) {
        temp[mId].set(kId, { kelas_id: kId, nama_kelas: namaKelas, guruNames: new Set() });
      }
      temp[mId].get(kId)!.guruNames.add(namaGuru);
    });

    const result: Record<string, { kelas_id: number; nama_kelas: string; guru_nama: string }[]> = {};
    Object.entries(temp).forEach(([mId, kelasMap]) => {
      result[mId] = Array.from(kelasMap.values())
        .map((item) => ({
          kelas_id: item.kelas_id,
          nama_kelas: item.nama_kelas,
          guru_nama: Array.from(item.guruNames).join(', '),
        }))
        .sort((a, b) =>
          String(a.nama_kelas).localeCompare(String(b.nama_kelas), 'id', { numeric: true })
        );
    });

    return result;
  }, [jadwalMengajarList, kelasList, guruList]);

  const togglePengampuCard = (jadwalId: any) => {
    const key = String(jadwalId);
    setExpandedPengampuMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const togglePengawasCard = (jadwalId: any) => {
    const key = String(jadwalId);
    setExpandedPengawasMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const formatDateIndo = (dateStr: string) => {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      const dayName = calculateHari(dateStr);
      const months = [
        'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
        'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
      ];
      return `${dayName}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
    } catch {
      return dateStr;
    }
  };

  // Time Picker Helper & Calculation
  const openTimePicker = (field: 'jam_mulai' | 'jam_selesai') => {
    setTimePickerField(field);
    const timeValue = formData[field] || (field === 'jam_mulai' ? '07:30' : '09:00');
    const d = new Date();
    if (timeValue && timeValue.includes(':')) {
      const [hours, minutes] = timeValue.split(':').map(Number);
      d.setHours(hours || 0, minutes || 0, 0, 0);
    }
    setTimePickerDate(d);
    setShowTimePicker(true);
  };

  const handleTimeChange = (event: any, selectedDate?: Date) => {
    setShowTimePicker(Platform.OS === 'ios');
    if (event.type === 'dismissed') {
      setShowTimePicker(false);
      return;
    }
    if (selectedDate && timePickerField) {
      const hours = selectedDate.getHours().toString().padStart(2, '0');
      const minutes = selectedDate.getMinutes().toString().padStart(2, '0');
      const timeStr = `${hours}:${minutes}`;

      setFormData(prev => {
        const next = { ...prev, [timePickerField]: timeStr };
        const m = timePickerField === 'jam_mulai' ? timeStr : next.jam_mulai;
        const s = timePickerField === 'jam_selesai' ? timeStr : next.jam_selesai;
        if (m && s && m.includes(':') && s.includes(':')) {
          const [h1, min1] = m.split(':').map(Number);
          const [h2, min2] = s.split(':').map(Number);
          const diff = (h2 * 60 + min2) - (h1 * 60 + min1);
          if (diff > 0) {
            next.durasi_menit = diff;
          }
        }
        return next;
      });
      setTimePickerDate(selectedDate);
    }
  };

  const handleDateChange = (event: any, selectedDate?: Date) => {
    setShowDatePicker(Platform.OS === 'ios');
    if (event.type === 'dismissed') {
      setShowDatePicker(false);
      return;
    }
    if (selectedDate) {
      const yyyy = selectedDate.getFullYear();
      const mm = String(selectedDate.getMonth() + 1).padStart(2, '0');
      const dd = String(selectedDate.getDate()).padStart(2, '0');
      const str = `${yyyy}-${mm}-${dd}`;
      setFormData(prev => ({
        ...prev,
        tanggal_ujian: str,
        hari: calculateHari(str),
      }));
    }
  };

  // Save Jadwal: Otomatis mendeteksi kelas dan guru pengampu dari tabel pembelajaran
  const handleSaveJadwal = async () => {
    if (!formData.nama_ujian.trim()) {
      Alert.alert('Validasi', 'Nama sesi ujian wajib diisi.');
      return;
    }
    if (!formData.mapel_id) {
      Alert.alert('Validasi', 'Silakan pilih mata pelajaran.');
      return;
    }

    try {
      setSaving(true);

      // 1. Deteksi otomatis kelas & guru pengampu dari tabel pembelajaran
      const { data: pembData } = await supabase
        .from('pembelajaran')
        .select('guru_id, kelas_id')
        .eq('mapel_id', formData.mapel_id);

      const detectedGuruId = pembData && pembData.length > 0 ? pembData[0].guru_id : null;
      const detectedKelasId = pembData && pembData.length === 1 ? pembData[0].kelas_id : null;

      const payload: any = {
        nama_ujian: formData.nama_ujian.trim(),
        jenis_ujian: formData.jenis_ujian,
        tanggal_ujian: formData.tanggal_ujian,
        hari: calculateHari(formData.tanggal_ujian),
        jam_mulai: formData.jam_mulai,
        jam_selesai: formData.jam_selesai,
        durasi_menit: Number(formData.durasi_menit) || 90,
        mapel_id: formData.mapel_id || null,
        guru_id: null,
        kelas_id: null,
        ruang_id: null,
        pengawas_guru_id: null,
        bank_soal_id: null,
        status: formData.status || 'terjadwal',
        acak_soal: formData.acak_soal ?? true,
        acak_opsi: formData.acak_opsi ?? true,
        wajib_dijawab: formData.wajib_dijawab ?? false,
        mode_berkelanjutan: formData.mode_berkelanjutan ?? true,
        sop_id: activeSop?.id || null,
      };

      if (formData.id) {
        const { error } = await supabase.from('cbt_jadwal_ujian').update(payload).eq('id', formData.id);
        if (error) throw error;
        Alert.alert('Berhasil', 'Jadwal ujian berhasil diperbarui.');
      } else {
        const { error } = await supabase.from('cbt_jadwal_ujian').insert([payload]);
        if (error) throw error;
        Alert.alert(
          'Berhasil',
          pembData && pembData.length > 0
            ? `Jadwal ujian baru berhasil ditambahkan. Terdeteksi otomatis pada ${pembData.length} kelas di tabel pembelajaran.`
            : 'Jadwal ujian baru berhasil ditambahkan.'
        );
      }

      setIsModalOpen(false);
      setFormData(initialForm);
      await fetchJadwal();
    } catch (err: any) {
      Alert.alert('Gagal', err.message || 'Gagal menyimpan jadwal ujian.');
    } finally {
      setSaving(false);
    }
  };

  // Delete Jadwal
  const handleDeleteJadwal = (id: string, nama: string) => {
    Alert.alert(
      'Hapus Jadwal Ujian?',
      `Yakin ingin menghapus sesi ujian "${nama}"? Seluruh data sesi siswa terkait akan ikut terhapus.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase.from('cbt_jadwal_ujian').delete().eq('id', id);
              if (error) throw error;
              Alert.alert('Sukses', 'Jadwal ujian berhasil dihapus.');
              await fetchJadwal();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Gagal menghapus jadwal.');
            }
          }
        }
      ]
    );
  };

  // Popup Handler: Tombol Soal & Nilai -> Modal Pilih Kelas (Menyesuaikan tabel pembelajaran & guru)
  const handleOpenKelasModal = (jadwal: any, action: 'soal' | 'nilai') => {
    setActiveJadwalItem(jadwal);
    setTargetKelasAction(action);

    const mapelId = Number(jadwal.mapel_id);
    const pembForMapel = pembelajaranList.filter(p => Number(p.mapel_id) === mapelId);

    let targetKelasList = kelasList;

    // 1. Jika Guru Mapel yang sedang login:
    // Tampilkan HANYA kelas-kelas yang diampunya untuk mapel tersebut
    if (!isOperatorOrPanitiaCore && !isWakaKurikulum && currentUser?.id) {
      const myClassesForThisMapel = pembForMapel
        .filter(p => Number(p.guru_id) === Number(currentUser.id))
        .map(p => Number(p.kelas_id));

      if (myClassesForThisMapel.length > 0) {
        targetKelasList = kelasList.filter(k => myClassesForThisMapel.includes(Number(k.id)));
      } else if (pembForMapel.length > 0) {
        const allClassesForThisMapel = pembForMapel.map(p => Number(p.kelas_id));
        targetKelasList = kelasList.filter(k => allClassesForThisMapel.includes(Number(k.id)));
      }
    } else {
      // 2. Jika Operator / Panitia / Waka Kurikulum:
      // Tampilkan seluruh kelas yang memiliki mapel tersebut di tabel pembelajaran
      if (pembForMapel.length > 0) {
        const allClassesForThisMapel = pembForMapel.map(p => Number(p.kelas_id));
        const matched = kelasList.filter(k => allClassesForThisMapel.includes(Number(k.id)));
        if (matched.length > 0) {
          targetKelasList = matched;
        }
      }
    }

    setAvailableKelasForModal(targetKelasList);
    if (targetKelasList.length > 0) {
      setSelectedKelasId(String(targetKelasList[0].id));
    } else if (kelasList.length > 0) {
      setSelectedKelasId(String(kelasList[0].id));
    }

    setIsKelasModalOpen(true);
  };

  const handleConfirmKelasModal = () => {
    if (!selectedKelasId) {
      Alert.alert('Peringatan', 'Silakan pilih kelas terlebih dahulu.');
      return;
    }
    setIsKelasModalOpen(false);

    if (targetKelasAction === 'soal') {
      const kObj = kelasList.find((k: any) => String(k.id) === String(selectedKelasId));
      let tingkat = kObj?.tingkat ? String(kObj.tingkat) : '';
      if (!tingkat && kObj?.nama_kelas) {
        const u = kObj.nama_kelas.toUpperCase();
        if (u.includes('VII') && !u.includes('VIII')) tingkat = '7';
        else if (u.includes('VIII')) tingkat = '8';
        else if (u.includes('IX')) tingkat = '9';
      }
      const jenisUjian = activeJadwalItem?.jenis_ujian || 'PSTS';
      const jDateObj = activeJadwalItem?.tanggal_ujian ? new Date(activeJadwalItem.tanggal_ujian) : new Date();
      const safeJDate = Number.isNaN(jDateObj.getTime()) ? new Date() : jDateObj;
      const jYear = safeJDate.getFullYear();
      const jIsGanjil = safeJDate.getMonth() >= 6;
      const targetTahun = jIsGanjil ? `${jYear}/${jYear + 1}` : `${jYear - 1}/${jYear}`;
      const targetSem = jIsGanjil ? 'ganjil' : 'genap';
      const matchingBank = bankSoalList.find((b: any) =>
        Number(b.mapel_id) === Number(activeJadwalItem?.mapel_id) &&
        (String(b.tingkat_kelas) === tingkat || String(b.tingkat_kelas) === 'Semua') &&
        (!b.jenis_ujian || String(b.jenis_ujian).toUpperCase() === String(jenisUjian).toUpperCase()) &&
        (!b.tahun_pelajaran || String(b.tahun_pelajaran).trim() === targetTahun) &&
        (!b.semester || String(b.semester).trim().toLowerCase() === targetSem)
      );
      const bankIdToUse = matchingBank?.id || '';

      router.push({
        pathname: '/ujian/soal' as any,
        params: {
          bankSoalId: bankIdToUse,
          kelasId: selectedKelasId,
          tingkat: tingkat,
          jenisUjian: jenisUjian,
          mapelId: activeJadwalItem?.mapel_id || '',
          jadwalId: activeJadwalItem?.id || '',
        },
      });
    } else if (targetKelasAction === 'nilai') {
      router.push({
        pathname: '/ujian/nilai' as any,
        params: {
          jadwalId: activeJadwalItem?.id || '',
          kelasId: selectedKelasId,
        },
      });
    }
  };

  // Popup Handler: Tombol Awasi, Hadir, Hadir Pengawas, Berita Acara -> Modal Pilih Ruangan
  const handleOpenRuangModal = (jadwal: any, action: 'awasi' | 'hadir' | 'hadir_pengawas' | 'berita_acara') => {
    setActiveJadwalItem(jadwal);
    setTargetRuangAction(action);
    if (ruangList.length > 0 && !selectedRuangId) {
      setSelectedRuangId(String(ruangList[0].id));
    }
    setIsRuangModalOpen(true);
  };

  const handleConfirmRuangModal = () => {
    if (!selectedRuangId) {
      Alert.alert('Peringatan', 'Silakan pilih ruangan terlebih dahulu.');
      return;
    }
    const item = activeJadwalItem;
    const ruangId = selectedRuangId;
    const action = targetRuangAction;
    setIsRuangModalOpen(false);

    if (action === 'awasi') {
      router.push({
        pathname: '/ujian/awasi' as any,
        params: {
          jadwalId: item.id,
          ruangId: ruangId,
        },
      });
    } else if (action === 'hadir') {
      handlePrintHadir(item, ruangId);
    } else if (action === 'hadir_pengawas') {
      handlePrintHadirPengawas(item, ruangId);
    } else if (action === 'berita_acara') {
      handlePrintBeritaAcara(item, ruangId);
    }
  };

  // Cetak Rekapitulasi Jadwal Ujian Resmi (Header Button)
  const handlePrintRekap = async () => {
    try {
      setPrintingRekap(true);
      const [lembagaRes, panitiaRes, sopRes, guruRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase.from('cbt_struktur_panitia').select('*').order('id', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('cbt_sop_persetujuan').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('data_guru').select('id, nama, nip').is('tanggal_keluar', null),
      ]);

      const lembaga = lembagaRes.data || {};
      const sop = sopRes.data || activeSop || {};
      const panitia = panitiaRes.data || {};
      const allGuru = guruRes.data || [];

      // Cari Nama Ketua Panitia & Kepala Sekolah
      let ketuaNama = 'Ketua Panitia';
      let ketuaNip = '-';
      if (panitia.ketua_panitia_guru_id) {
        const found = allGuru.find((g: any) => Number(g.id) === Number(panitia.ketua_panitia_guru_id));
        if (found) {
          ketuaNama = found.nama;
          ketuaNip = found.nip || '-';
        }
      }

      let kepsekNama = lembaga.kepala_sekolah || 'Kepala Sekolah';
      let kepsekNip = lembaga.nip_kepala_sekolah || '-';

      // Urutkan jadwal berdasarkan tanggal dan jam
      const sorted = [...jadwalList].sort((a, b) => {
        return (a.tanggal_ujian || '').localeCompare(b.tanggal_ujian || '') || (a.jam_mulai || '').localeCompare(b.jam_mulai || '');
      });

      // Ambil daftar ruang & penugasan pengawas per ruangan dari cbt_berita_acara
      const [ruangRes, baRes] = await Promise.all([
        supabase.from('data_ruang').select('id, kode_ruang, nama_ruang').order('kode_ruang', { ascending: true }),
        supabase
          .from('cbt_berita_acara')
          .select('jadwal_id, ruang_id, pengawas_guru_id, data_guru(id, nama, tanggal_keluar)'),
      ]);
      const allRuang = ruangRes.data || [];
      const jadwalIdSet = new Set(sorted.map((j: any) => Number(j.id)));
      const pengawasMap: Record<number, Record<number, string>> = {};
      const usedRuangIds = new Set<number>();
      (baRes.data || []).forEach((item: any) => {
        if (!item.jadwal_id || !item.ruang_id || !jadwalIdSet.has(Number(item.jadwal_id))) return;
        if (item.data_guru?.tanggal_keluar) return;
        usedRuangIds.add(Number(item.ruang_id));
        const jKey = Number(item.jadwal_id);
        if (!pengawasMap[jKey]) pengawasMap[jKey] = {};
        if (item.data_guru?.nama) pengawasMap[jKey][Number(item.ruang_id)] = item.data_guru.nama;
      });
      const ruangCols = (
        usedRuangIds.size > 0
          ? allRuang.filter((r: any) => usedRuangIds.has(Number(r.id)))
          : allRuang.filter((r: any) => {
              const nr = String(r.nama_ruang || '').trim().toLowerCase();
              return nr !== 'kantor' && nr !== 'teras' && nr !== 'teras kantor';
            })
      ).sort((a: any, b: any) =>
        String(a.kode_ruang || a.nama_ruang || '').localeCompare(
          String(b.kode_ruang || b.nama_ruang || ''),
          'id',
          { numeric: true }
        )
      );
      const totalCols = 6 + Math.max(ruangCols.length, 1);
      const ruangSubHeaders =
        ruangCols.length > 0
          ? ruangCols
              .map((r: any) => `<th style="font-size:8.5pt;">${r.kode_ruang ? `${r.nama_ruang} (${r.kode_ruang})` : r.nama_ruang}</th>`)
              .join('')
          : `<th style="font-size:8.5pt;">Pengawas</th>`;

      const rowsHtml = sorted
        .map((j: any, idx: number) => {
          const ruangCells =
            ruangCols.length > 0
              ? ruangCols
                  .map(
                    (r: any) =>
                      `<td style="border:1px solid #000; padding:3px 5px; text-align:center; font-size:8.5pt;">${pengawasMap[Number(j.id)]?.[Number(r.id)] || '-'}</td>`
                  )
                  .join('')
              : `<td style="border:1px solid #000; padding:3px 5px; text-align:center; font-size:8.5pt;">${j.pengawas?.nama || '-'}</td>`;
          return `
        <tr style="height:28px; ${idx % 2 === 1 ? 'background-color:#f9fafb;' : ''}">
          <td style="border:1px solid #000; text-align:center; font-weight:bold;">${idx + 1}</td>
          <td style="border:1px solid #000; padding:3px 6px; font-weight:600; white-space:nowrap;">${formatDateIndo(j.tanggal_ujian)}</td>
          <td style="border:1px solid #000; text-align:center; font-family:monospace; white-space:nowrap;">${j.jam_mulai?.substring(0, 5)} - ${j.jam_selesai?.substring(0, 5)}</td>
          <td style="border:1px solid #000; text-align:center;">${j.durasi_menit}m</td>
          <td style="border:1px solid #000; text-align:center; font-weight:bold;">${j.jenis_ujian || 'CBT'}</td>
          <td style="border:1px solid #000; padding:3px 6px; font-weight:700;">${j.data_mapel?.nama_mapel || j.nama_ujian}</td>
          ${ruangCells}
        </tr>
      `;
        })
        .join('');

      let ttdKetuaHtml = '';
      if (sop?.tanda_tangan_ketua) {
        if (sop.tanda_tangan_ketua.startsWith('<svg')) {
          ttdKetuaHtml = `<div style="height:60px; display:flex; align-items:center; justify-content:center;">${sop.tanda_tangan_ketua}</div>`;
        } else {
          ttdKetuaHtml = `<img src="${sop.tanda_tangan_ketua}" style="max-height:60px; max-width:160px; object-fit:contain;" />`;
        }
      } else {
        ttdKetuaHtml = '<div style="height:60px;"></div>';
      }

      const htmlContent = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Jadwal Pelaksanaan Ujian CBT - ${lembaga.nama_lembaga || 'SMP IT HM'}</title>
          <style>
            @page { size: A4 landscape; margin: 12mm; }
            body { font-family: 'Times New Roman', Times, serif; font-size: 10.5pt; color: #000; line-height: 1.3; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 3px double #000; padding-bottom: 6px; margin-bottom: 10px; }
            .kop-title { font-size: 14pt; font-weight: bold; text-transform: uppercase; margin: 0; }
            .kop-sub { font-size: 9pt; margin: 2px 0; }
            .doc-title { text-align: center; font-weight: bold; text-decoration: underline; font-size: 12.5pt; text-transform: uppercase; margin: 10px 0 2px 0; }
            .content-table { width: 100%; border-collapse: collapse; border: 1px solid #000; font-size: 9pt; font-family: Arial, sans-serif; margin-top: 10px; }
            .content-table th { border: 1px solid #000; background-color: #f1f5f9; padding: 5px 4px; font-weight: bold; text-align: center; }
            .ttd-container { margin-top: 24px; display: flex; justify-content: space-between; page-break-inside: avoid; }
            .ttd-box { width: 42%; text-align: center; font-size: 10pt; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td style="width: 70px; text-align: center; vertical-align: middle;">
                ${lembaga.logo_url ? `<img src="${lembaga.logo_url}" style="width: 60px; height: 60px; object-fit: contain;" />` : ''}
              </td>
              <td style="text-align: center; vertical-align: middle;">
                <div style="font-size: 10.5pt; font-weight: bold; text-transform: uppercase;">${lembaga.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-title">${lembaga.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-sub">NPSN: ${lembaga.npsn || '70004822'} | ${lembaga.alamat || 'Subang, Jawa Barat'}</div>
                <div class="kop-sub" style="font-size: 8pt; color: #444;">Telp: ${lembaga.telepon || '-'} | Email: ${lembaga.email || '-'}</div>
              </td>
            </tr>
          </table>

          <div class="doc-title">JADWAL PELAKSANAAN UJIAN BERBASIS KOMPUTER (CBT) &amp; PENGAWAS RUANG</div>
          <div style="text-align: center; font-size: 10pt; font-weight: bold; margin-bottom: 10px;">TAHUN AJARAN ${sop.tahun_ajaran || '2025/2026'}</div>

          <table class="content-table">
            <thead>
              <tr>
                <th rowspan="2" style="width: 28px;">No</th>
                <th rowspan="2" style="width: 135px; text-align: left; padding-left: 6px;">Hari, Tanggal</th>
                <th rowspan="2" style="width: 84px;">Waktu (WIB)</th>
                <th rowspan="2" style="width: 46px;">Durasi</th>
                <th rowspan="2" style="width: 52px;">Jenis</th>
                <th rowspan="2" style="text-align: left; padding-left: 6px;">Mata Pelajaran</th>
                <th colspan="${Math.max(ruangCols.length, 1)}">Pengawas Ruang</th>
              </tr>
              <tr>
                ${ruangSubHeaders}
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="${totalCols}" style="text-align:center; padding:15px;">Belum ada jadwal ujian yang terdaftar.</td></tr>`}
            </tbody>
          </table>

          <div class="ttd-container">
            <div class="ttd-box">
              <p style="margin: 0;">Mengetahui,</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Kepala Sekolah,</p>
              <div style="height: 65px;"></div>
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${kepsekNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${kepsekNip}</p>
            </div>
            <div class="ttd-box">
              <p style="margin: 0;">${sop.titimangsa_tempat || 'Compreng'}, ${formatDateIndo(sop.titimangsa_tanggal || new Date().toISOString().split('T')[0])}</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Ketua Panitia CBT,</p>
              ${ttdKetuaHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${ketuaNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${ketuaNip}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      // Langsung kirim ke printer via print dialog (bukan simpan/share PDF)
      await Print.printAsync({ html: htmlContent });
    } catch (e: any) {
      console.error('Error print rekap:', e);
      Alert.alert('Gagal Mencetak', e.message || 'Terjadi kesalahan saat mencetak jadwal.');
    } finally {
      setPrintingRekap(false);
    }
  };

  // Helper mengambil SOP bertanda tangan Ketua Panitia + Identitas Ketua untuk seluruh dokumen cetak
  const fetchKetuaAndSopForPrint = async () => {
    const [panitiaRes, sopRowsRes, jabatanRes] = await Promise.all([
      supabase.from('cbt_struktur_panitia').select('*').order('id', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('cbt_sop_persetujuan').select('*').order('created_at', { ascending: false }).limit(10),
      supabase
        .from('jabatan_guru')
        .select('guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, guru:guru_id(id, nama, nip)'),
    ]);

    const panitia = panitiaRes.data || {};
    const sopList = sopRowsRes.data || [];
    const signedSopRow = sopList.find((r: any) => r?.tanda_tangan_ketua && String(r.tanda_tangan_ketua).trim() !== '');
    const latestSopRow = sopList[0] || activeSop || {};
    const sop: any = {
      ...latestSopRow,
      ...(signedSopRow ? { tanda_tangan_ketua: signedSopRow.tanda_tangan_ketua } : {}),
    };

    let ketuaGuruId: any = panitia.ketua_panitia_guru_id || null;
    let ketuaNama = 'Ketua Panitia';
    let ketuaNip = '-';

    if (ketuaGuruId) {
      const { data: gData } = await supabase.from('data_guru').select('id, nama, nip').eq('id', ketuaGuruId).maybeSingle();
      if (gData) {
        ketuaNama = gData.nama || ketuaNama;
        ketuaNip = gData.nip || ketuaNip;
      }
    } else {
      const foundKetua: any = (jabatanRes.data || []).find((jg: any) =>
        [jg.jabatan_utama, jg.jabatan_lain_1, jg.jabatan_lain_2, jg.jabatan_lain_3].some((r) =>
          (r || '').toLowerCase().includes('ketua panitia')
        )
      );
      const guruObj = Array.isArray(foundKetua?.guru) ? foundKetua.guru[0] : foundKetua?.guru;
      if (guruObj) {
        ketuaGuruId = guruObj.id || foundKetua?.guru_id || null;
        ketuaNama = guruObj.nama || ketuaNama;
        ketuaNip = guruObj.nip || ketuaNip;
      }
    }

    let rawTtdKetua = sop?.tanda_tangan_ketua || '';
    if (!rawTtdKetua && ketuaGuruId) {
      const { data: pgRow } = await supabase
        .from('cbt_persetujuan_guru')
        .select('tanda_tangan_guru')
        .eq('guru_id', Number(ketuaGuruId))
        .not('tanda_tangan_guru', 'is', null)
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (pgRow?.tanda_tangan_guru) {
        rawTtdKetua = pgRow.tanda_tangan_guru;
      }
    }

    let ttdKetuaHtml = '<div style="height:65px;"></div>';
    if (rawTtdKetua) {
      if (String(rawTtdKetua).trim().startsWith('<svg')) {
        ttdKetuaHtml = `<div class="ttd-svg-box" style="height:65px; display:flex; align-items:center; justify-content:center;">${rawTtdKetua}</div>`;
      } else {
        ttdKetuaHtml = `<img src="${rawTtdKetua}" style="max-height:65px; max-width:160px; object-fit:contain;" />`;
      }
    }

    return { sop, ketuaNama, ketuaNip, ttdKetuaHtml };
  };

  // Print PDF Hadir Peserta (Menyesuaikan Ruangan Terpilih)
  const handlePrintHadir = async (jadwal: any, ruangId: string) => {
    try {
      setPrintingId(jadwal.id);
      const selectedRuang = ruangList.find((r) => String(r.id) === String(ruangId)) || jadwal.data_ruang;

      // 1. Siswa peserta ujian (prioritaskan cbt_peserta_ruang yang aktif)
      let qSiswaPeserta = supabase
        .from('cbt_peserta_ruang')
        .select(`
          siswa_id, ruang_id, nomor_meja,
          data_siswa:siswa_id(id, nama_lengkap, nipd, nisn, kelas, status_keaktifan)
        `)
        .eq('jadwal_id', jadwal.id);

      if (ruangId) {
        qSiswaPeserta = qSiswaPeserta.eq('ruang_id', ruangId);
      }

      const [pRuangRes, fallbackSiswaRes, lembagaRes, ketuaSop] = await Promise.all([
        qSiswaPeserta,
        supabase
          .from('data_siswa')
          .select('id, nama_lengkap, nipd, nisn, kelas, status_keaktifan')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa')
          .order('kelas', { ascending: true })
          .order('nama_lengkap', { ascending: true }),
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        fetchKetuaAndSopForPrint(),
      ]);

      let pRuangData = pRuangRes.data || [];
      // Fallback jika jadwal ini belum ada alokasi khusus di cbt_peserta_ruang
      if (pRuangData.length === 0) {
        const { data: latestPR } = await supabase
          .from('cbt_peserta_ruang')
          .select('jadwal_id')
          .order('id', { ascending: false })
          .limit(1);

        if (latestPR && latestPR.length > 0) {
          let fbQuery = supabase
            .from('cbt_peserta_ruang')
            .select(`
              siswa_id, ruang_id, nomor_meja,
              data_siswa:siswa_id(id, nama_lengkap, nipd, nisn, kelas, status_keaktifan)
            `)
            .eq('jadwal_id', latestPR[0].jadwal_id);

          if (ruangId) fbQuery = fbQuery.eq('ruang_id', ruangId);
          const { data: fbData } = await fbQuery;
          if (fbData && fbData.length > 0) pRuangData = fbData;
        }
      }

      let siswaList: any[] = [];
      if (pRuangData.length > 0) {
        siswaList = pRuangData
          .filter((p: any) => p.data_siswa && (p.data_siswa.status_keaktifan || '').trim().toLowerCase() === 'aktif' && p.data_siswa.kelas !== 'Calon Siswa')
          .map((p: any) => ({
            ...p.data_siswa,
            nomor_meja: p.nomor_meja,
          }));
      } else {
        siswaList = fallbackSiswaRes.data || [];
        if (jadwal.kelas_id) {
          const kObj = (kelasList || []).find((k: any) => Number(k.id) === Number(jadwal.kelas_id));
          if (kObj?.nama_kelas) {
            siswaList = siswaList.filter((s: any) => (s.kelas || '').trim() === kObj.nama_kelas.trim());
          }
        }
      }
      const lembaga = lembagaRes.data || {};
      const { sop, ketuaNama, ketuaNip, ttdKetuaHtml } = ketuaSop;

      // Ambil Tanda Tangan Daftar Hadir Siswa & TTD Pengawas (jika sudah menandatangani selesai ujian)
      const studentSigMap: Record<string, string> = {};
      let pengawasNamaPrint = jadwal.pengawas?.nama || '( ........................................... )';
      let pengawasNipPrint = jadwal.pengawas?.nip || '-';
      let ttdPengawasHtml = '<div style="height: 65px;"></div>';

      try {
        let baQuery = supabase
          .from('cbt_berita_acara')
          .select('pengawas_guru_id, tanda_tangan_pengawas, pengawas:pengawas_guru_id(nama, nip)')
          .eq('jadwal_id', jadwal.id);
        if (ruangId) {
          baQuery = baQuery.eq('ruang_id', Number(ruangId));
        }
        const [sesiRowsRes, baPrintRes] = await Promise.all([
          supabase.from('cbt_sesi_siswa').select('id, siswa_id').eq('jadwal_id', jadwal.id),
          baQuery.order('id', { ascending: false }).limit(1),
        ]);

        const baRow: any = baPrintRes?.data?.[0];
        if (baRow?.pengawas?.nama) {
          pengawasNamaPrint = baRow.pengawas.nama;
          pengawasNipPrint = baRow.pengawas.nip || '-';
        }
        if (baRow?.tanda_tangan_pengawas) {
          if (String(baRow.tanda_tangan_pengawas).trim().startsWith('<svg')) {
            ttdPengawasHtml = `<div class="ttd-svg-box" style="height:65px; display:flex; align-items:center; justify-content:center;">${baRow.tanda_tangan_pengawas}</div>`;
          } else {
            ttdPengawasHtml = `<img src="${baRow.tanda_tangan_pengawas}" style="max-height:65px; max-width:160px; object-fit:contain;" />`;
          }
        }

        const sesiRows = sesiRowsRes.data || [];
        if (sesiRows.length > 0) {
          const sesiToSiswa: Record<string, string> = {};
          const sesiIds: any[] = [];
          sesiRows.forEach((sr: any) => {
            sesiToSiswa[String(sr.id)] = String(sr.siswa_id);
            sesiIds.push(sr.id);
          });
          const { data: sigLogs } = await supabase
            .from('cbt_log_pelanggaran')
            .select('sesi_id, keterangan')
            .in('sesi_id', sesiIds)
            .eq('jenis_pelanggaran', 'tanda_tangan_hadir_siswa')
            .order('id', { ascending: false });
          (sigLogs || []).forEach((lg: any) => {
            const sId = sesiToSiswa[String(lg.sesi_id)];
            if (sId && lg.keterangan && !studentSigMap[sId]) {
              studentSigMap[sId] = lg.keterangan;
            }
          });
        }
      } catch (_sigErr) {}

      const renderStudentSigHtml = (siswaId: any, nomor: number) => {
        const sig = studentSigMap[String(siswaId)];
        if (!sig) return `${nomor}. .........`;
        if (String(sig).trim().startsWith('<svg')) {
          return `<div style="display:inline-flex; align-items:center; gap:3px; vertical-align:middle;"><span style="font-size:9px; color:#555;">${nomor}.</span><span class="student-sig-svg">${sig}</span></div>`;
        }
        return `<div style="display:inline-flex; align-items:center; gap:3px; vertical-align:middle;"><span style="font-size:9px; color:#555;">${nomor}.</span><img src="${sig}" style="max-height:26px; max-width:56px; object-fit:contain;" /></div>`;
      };

      const rowsHtml = siswaList.map((s: any, idx: number) => `
        <tr style="height:34px;">
          <td style="border:1px solid #000; text-align:center; font-weight:bold;">${idx + 1}</td>
          <td style="border:1px solid #000; text-align:center; font-family:monospace;">${s.nipd || '-'}</td>
          <td style="border:1px solid #000; text-align:center; font-family:monospace;">${s.nisn || '-'}</td>
          <td style="border:1px solid #000; padding:0 8px; font-weight:600;">${s.nama_lengkap || '-'}</td>
          <td style="border:1px solid #000; text-align:center;">${s.kelas || '-'}</td>
          <td style="border:1px solid #000; text-align:center;">${selectedRuang?.nama_ruang || 'Lab CBT'}</td>
          <td style="border:1px solid #000; padding:2px 4px; width:74px; font-size:10px; color:#555; vertical-align:middle;">${idx % 2 === 0 ? renderStudentSigHtml(s.id, idx + 1) : ''}</td>
          <td style="border:1px solid #000; padding:2px 4px; width:74px; font-size:10px; color:#555; vertical-align:middle;">${idx % 2 !== 0 ? renderStudentSigHtml(s.id, idx + 1) : ''}</td>
        </tr>
      `).join('');

      const htmlContent = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Daftar Hadir Peserta - ${jadwal.nama_ujian}</title>
          <style>
            @page { size: A4 portrait; margin: 15mm; }
            body { font-family: 'Times New Roman', Times, serif; font-size: 11pt; color: #000; line-height: 1.3; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 3px double #000; padding-bottom: 8px; margin-bottom: 12px; }
            .kop-title { font-size: 15pt; font-weight: bold; text-transform: uppercase; margin: 0; }
            .kop-sub { font-size: 9pt; margin: 2px 0; }
            .doc-title { text-align: center; font-weight: bold; text-decoration: underline; font-size: 13pt; text-transform: uppercase; margin: 10px 0 2px 0; }
            .meta-table { width: 100%; margin: 10px 0 14px 0; font-size: 10.5pt; }
            .meta-table td { padding: 2px 4px; }
            .content-table { width: 100%; border-collapse: collapse; border: 1px solid #000; font-size: 9.5pt; font-family: Arial, sans-serif; }
            .content-table th { border: 1px solid #000; background-color: #f1f5f9; padding: 6px 4px; font-weight: bold; text-align: center; }
            .student-sig-svg svg { max-height: 26px; max-width: 56px; width: auto; height: auto; display: block; }
            .ttd-svg-box svg { max-height: 65px; max-width: 160px; width: auto; height: auto; display: block; }
            .ttd-container { margin-top: 30px; display: flex; justify-content: space-between; page-break-inside: avoid; }
            .ttd-box { width: 45%; text-align: center; font-size: 10.5pt; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td style="width: 75px; text-align: center; vertical-align: middle;">
                ${lembaga.logo_url ? `<img src="${lembaga.logo_url}" style="width: 65px; height: 65px; object-fit: contain;" />` : ''}
              </td>
              <td style="text-align: center; vertical-align: middle;">
                <div style="font-size: 11pt; font-weight: bold; text-transform: uppercase;">${lembaga.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-title">${lembaga.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-sub">NPSN: ${lembaga.npsn || '70004822'} | ${lembaga.alamat || 'Subang, Jawa Barat'}</div>
                <div class="kop-sub" style="font-size: 8pt; color: #444;">Telp: ${lembaga.telepon || '-'} | Email: ${lembaga.email || '-'}</div>
              </td>
            </tr>
          </table>

          <div class="doc-title">DAFTAR HADIR PESERTA ${jadwal.jenis_ujian || 'CBT'}</div>
          <div style="text-align: center; font-size: 10pt; font-weight: bold; margin-bottom: 12px;">TAHUN AJARAN ${sop.tahun_ajaran || '2025/2026'}</div>

          <table class="meta-table">
            <tr>
              <td style="width: 18%;">Mata Pelajaran</td>
              <td style="width: 32%;">: <strong>${jadwal.data_mapel?.nama_mapel || jadwal.nama_ujian}</strong></td>
              <td style="width: 18%;">Hari / Tanggal</td>
              <td style="width: 32%;">: ${formatDateIndo(jadwal.tanggal_ujian)}</td>
            </tr>
            <tr>
              <td>Ruang Ujian</td>
              <td>: <strong>${selectedRuang?.nama_ruang || 'Lab CBT'}</strong></td>
              <td>Waktu Ujian</td>
              <td>: ${jadwal.jam_mulai?.substring(0, 5)} - ${jadwal.jam_selesai?.substring(0, 5)} WIB (${jadwal.durasi_menit} Menit)</td>
            </tr>
          </table>

          <table class="content-table">
            <thead>
              <tr>
                <th style="width: 30px;">No</th>
                <th style="width: 75px;">NIPD</th>
                <th style="width: 85px;">NISN</th>
                <th style="text-align: left; padding-left: 8px;">Nama Peserta</th>
                <th style="width: 60px;">Kelas</th>
                <th style="width: 75px;">Ruang</th>
                <th colspan="2" style="width: 140px;">Tanda Tangan</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || '<tr><td colspan="8" style="text-align:center; padding:15px;">Tidak ada data peserta.</td></tr>'}
            </tbody>
          </table>

          <div class="ttd-container">
            <div class="ttd-box">
              <p style="margin: 0; font-weight: bold;">Pengawas Ruang Ujian,</p>
              ${ttdPengawasHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${pengawasNamaPrint}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${pengawasNipPrint}</p>
            </div>
            <div class="ttd-box">
              <p style="margin: 0;">${sop.titimangsa_tempat || 'Compreng'}, ${formatDateIndo(sop.titimangsa_tanggal || jadwal.tanggal_ujian)}</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Ketua Panitia ${jadwal.jenis_ujian || 'CBT'},</p>
              ${ttdKetuaHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${ketuaNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${ketuaNip}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      // Langsung kirim ke printer
      await Print.printAsync({ html: htmlContent });
    } catch (e: any) {
      console.error('Error print daftar hadir:', e);
      Alert.alert('Gagal Mencetak', e.message || 'Terjadi kesalahan cetak.');
    } finally {
      setPrintingId(null);
    }
  };

  // Print PDF Berita Acara (Menyesuaikan Ruangan Terpilih)
  const handlePrintBeritaAcara = async (jadwal: any, ruangId: string) => {
    try {
      setPrintingId(jadwal.id);
      const selectedRuang = ruangList.find((r) => String(r.id) === String(ruangId)) || jadwal.data_ruang;

      let baQuery = supabase
        .from('cbt_berita_acara')
        .select('catatan_pelaksanaan, tanda_tangan_pengawas, pengawas:pengawas_guru_id(nama, nip)')
        .eq('jadwal_id', jadwal.id);
      if (ruangId) {
        baQuery = baQuery.eq('ruang_id', Number(ruangId));
      }

      const [lembagaRes, ketuaSop, sesiRes, baRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        fetchKetuaAndSopForPrint(),
        supabase.from('cbt_sesi_siswa').select('id, status').eq('jadwal_id', jadwal.id),
        baQuery.order('id', { ascending: false }).limit(1),
      ]);

      const lembaga = lembagaRes.data || {};
      const { sop, ketuaNama, ketuaNip, ttdKetuaHtml } = ketuaSop;
      const sesiList = sesiRes.data || [];
      const totalHadir = sesiList.filter((s: any) => ['selesai', 'mengerjakan', 'dijeda', 'sedang_ujian'].includes(s.status)).length;

      const baRow: any = baRes?.data?.[0];
      const baPengawas = Array.isArray(baRow?.pengawas) ? baRow.pengawas[0] : baRow?.pengawas;
      const pengawasNamaPrint = baPengawas?.nama || jadwal.pengawas?.nama || '( ........................................... )';
      const pengawasNipPrint = baPengawas?.nip || jadwal.pengawas?.nip || '-';
      let ttdPengawasHtml = '<div style="height: 65px;"></div>';
      if (baRow?.tanda_tangan_pengawas) {
        if (String(baRow.tanda_tangan_pengawas).trim().startsWith('<svg')) {
          ttdPengawasHtml = `<div class="ttd-svg-box" style="height:65px; display:flex; align-items:center; justify-content:center;">${baRow.tanda_tangan_pengawas}</div>`;
        } else {
          ttdPengawasHtml = `<img src="${baRow.tanda_tangan_pengawas}" style="max-height:65px; max-width:160px; object-fit:contain;" />`;
        }
      }

      const htmlContent = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Berita Acara - ${jadwal.nama_ujian}</title>
          <style>
            @page { size: A4 portrait; margin: 18mm; }
            body { font-family: 'Times New Roman', Times, serif; font-size: 11.5pt; color: #000; line-height: 1.5; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 3px double #000; padding-bottom: 8px; margin-bottom: 16px; }
            .kop-title { font-size: 15pt; font-weight: bold; text-transform: uppercase; margin: 0; }
            .kop-sub { font-size: 9pt; margin: 2px 0; }
            .doc-title { text-align: center; font-weight: bold; text-decoration: underline; font-size: 13.5pt; text-transform: uppercase; margin: 12px 0 2px 0; }
            .meta-list { margin: 14px 0; }
            .meta-row { display: flex; margin-bottom: 4px; }
            .meta-label { width: 220px; font-weight: 500; }
            .meta-val { flex: 1; font-weight: bold; }
            .catatan-box { border: 1px solid #333; background-color: #fafafa; padding: 12px; border-radius: 4px; min-height: 80px; margin: 14px 0; font-size: 10.5pt; }
            .ttd-svg-box svg { max-height: 65px; max-width: 160px; width: auto; height: auto; display: block; }
            .ttd-container { margin-top: 36px; display: flex; justify-content: space-between; page-break-inside: avoid; }
            .ttd-box { width: 45%; text-align: center; font-size: 11pt; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td style="width: 75px; text-align: center; vertical-align: middle;">
                ${lembaga.logo_url ? `<img src="${lembaga.logo_url}" style="width: 65px; height: 65px; object-fit: contain;" />` : ''}
              </td>
              <td style="text-align: center; vertical-align: middle;">
                <div style="font-size: 11pt; font-weight: bold; text-transform: uppercase;">${lembaga.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-title">${lembaga.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-sub">NPSN: ${lembaga.npsn || '70004822'} | ${lembaga.alamat || 'Subang, Jawa Barat'}</div>
                <div class="kop-sub" style="font-size: 8pt; color: #444;">Telp: ${lembaga.telepon || '-'} | Email: ${lembaga.email || '-'}</div>
              </td>
            </tr>
          </table>

          <div class="doc-title">BERITA ACARA PELAKSANAAN UJIAN ${jadwal.jenis_ujian || 'CBT'}</div>
          <div style="text-align: center; font-size: 10.5pt; font-weight: bold; margin-bottom: 16px;">TAHUN AJARAN ${sop.tahun_ajaran || '2025/2026'}</div>

          <p style="text-align: justify; text-indent: 28px;">
            Pada hari ini <strong>${calculateHari(jadwal.tanggal_ujian)}</strong> tanggal <strong>${formatDateIndo(jadwal.tanggal_ujian)}</strong>,
            telah diselenggarakan Ujian Berbasis Komputer (CBT) untuk mata pelajaran <strong>${jadwal.data_mapel?.nama_mapel || jadwal.nama_ujian}</strong>
            pada satuan pendidikan <strong>${lembaga.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien'}</strong> dengan rincian sebagai berikut:
          </p>

          <div class="meta-list">
            <div class="meta-row"><div class="meta-label">1. Sesi Ujian / Jenis</div><div class="meta-val">: ${jadwal.nama_ujian} (${jadwal.jenis_ujian || 'CBT'})</div></div>
            <div class="meta-row"><div class="meta-label">2. Ruang Ujian</div><div class="meta-val">: ${selectedRuang?.nama_ruang || 'Lab CBT'}</div></div>
            <div class="meta-row"><div class="meta-label">3. Waktu Pelaksanaan</div><div class="meta-val">: Pukul ${jadwal.jam_mulai?.substring(0, 5)} s.d. ${jadwal.jam_selesai?.substring(0, 5)} WIB (${jadwal.durasi_menit} Menit)</div></div>
            <div class="meta-row"><div class="meta-label">4. Jumlah Peserta Hadir</div><div class="meta-val">: ${totalHadir > 0 ? `${totalHadir} Siswa` : 'Tercatat sesuai presensi'}</div></div>
          </div>

          <p style="font-weight: bold; margin-bottom: 4px;">Catatan Selama Ujian Berlangsung:</p>
          <div class="catatan-box">
            Pelaksanaan ujian CBT berlangsung tertib, aman, dan terkendali. Tidak ditemukan kendala teknis ataupun kecurangan pada sistem proctoring ruang ujian.
          </div>

          <p style="text-align: justify;">
            Demikian berita acara pelaksanaan ujian ini dibuat dengan sesungguhnya dan penuh tanggung jawab untuk dipergunakan sebagaimana mestinya.
          </p>

          <div class="ttd-container">
            <div class="ttd-box">
              <p style="margin: 0; font-weight: bold;">Pengawas Ruang Ujian,</p>
              ${ttdPengawasHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${pengawasNamaPrint}</p>
              <p style="margin: 2px 0 0 0; font-size: 9.5pt; color: #444;">NIP. ${pengawasNipPrint}</p>
            </div>
            <div class="ttd-box">
              <p style="margin: 0;">${sop.titimangsa_tempat || 'Compreng'}, ${formatDateIndo(sop.titimangsa_tanggal || jadwal.tanggal_ujian)}</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Ketua Panitia ${jadwal.jenis_ujian || 'CBT'},</p>
              ${ttdKetuaHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${ketuaNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9.5pt; color: #444;">NIP. ${ketuaNip}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      // Langsung kirim ke printer
      await Print.printAsync({ html: htmlContent });
    } catch (e: any) {
      console.error('Error print berita acara:', e);
      Alert.alert('Gagal Mencetak', e.message || 'Terjadi kesalahan cetak.');
    } finally {
      setPrintingId(null);
    }
  };

  // Print PDF/Cetak Langsung Hadir Pengawas (Menyesuaikan Ruangan Terpilih)
  const handlePrintHadirPengawas = async (jadwal: any, ruangId: string) => {
    try {
      setPrintingId(jadwal.id);
      const selectedRuang = ruangList.find((r) => String(r.id) === String(ruangId)) || jadwal.data_ruang;

      const [lembagaRes, ketuaSop, allJadwalRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        fetchKetuaAndSopForPrint(),
        supabase.from('cbt_jadwal_ujian').select(`
          *,
          data_mapel(nama_mapel),
          data_ruang(nama_ruang),
          pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(id, nama, nip)
        `).order('tanggal_ujian', { ascending: true }).order('jam_mulai', { ascending: true })
      ]);

      const lembaga = lembagaRes.data || {};
      const { sop, ketuaNama, ketuaNip, ttdKetuaHtml } = ketuaSop;
      const allJadwals = allJadwalRes.data || [];

      let kepsekNama = lembaga.kepala_sekolah || 'Kepala Sekolah';
      let kepsekNip = lembaga.nip_kepala_sekolah || '-';

      const targetList = allJadwals.filter(j => String(j.id) === String(jadwal.id) || (j.tanggal_ujian === jadwal.tanggal_ujian));
      const listToRender = targetList.length > 0 ? targetList : [jadwal];

      const rowsHtml = listToRender.map((item: any, idx: number) => `
        <tr style="height:38px;">
          <td style="border:1px solid #000; text-align:center; font-weight:bold;">${idx + 1}</td>
          <td style="border:1px solid #000; padding:0 8px; font-weight:600;">${item.hari || calculateHari(item.tanggal_ujian)}, ${formatDateIndo(item.tanggal_ujian)}</td>
          <td style="border:1px solid #000; padding:0 8px; font-weight:bold;">${item.pengawas?.nama || 'Guru Pengawas'}</td>
          <td style="border:1px solid #000; text-align:center;">${selectedRuang?.nama_ruang || item.data_ruang?.nama_ruang || 'Lab CBT'}</td>
          <td style="border:1px solid #000; padding:0 8px;">${item.data_mapel?.nama_mapel || item.nama_ujian}</td>
          <td style="border:1px solid #000; padding:0 8px; font-size:10pt; color:#64748b;">${idx + 1}. ....................</td>
        </tr>
      `).join('');

      const htmlContent = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Daftar Hadir Pengawas - ${lembaga.nama_lembaga || 'SMP IT HM'}</title>
          <style>
            @page { size: A4 portrait; margin: 15mm; }
            body { font-family: 'Times New Roman', Times, serif; font-size: 11pt; color: #000; line-height: 1.3; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 3px double #000; padding-bottom: 8px; margin-bottom: 12px; }
            .kop-title { font-size: 15pt; font-weight: bold; text-transform: uppercase; margin: 0; }
            .kop-sub { font-size: 9pt; margin: 2px 0; }
            .doc-title { text-align: center; font-weight: bold; text-decoration: underline; font-size: 13pt; text-transform: uppercase; margin: 12px 0 2px 0; }
            .content-table { width: 100%; border-collapse: collapse; border: 1px solid #000; font-size: 10pt; font-family: Arial, sans-serif; margin-top: 14px; }
            .content-table th { border: 1px solid #000; background-color: #f1f5f9; padding: 7px 4px; font-weight: bold; text-align: center; }
            .ttd-svg-box svg { max-height: 65px; max-width: 160px; width: auto; height: auto; display: block; }
            .ttd-container { margin-top: 35px; display: flex; justify-content: space-between; page-break-inside: avoid; }
            .ttd-box { width: 45%; text-align: center; font-size: 10.5pt; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td style="width: 75px; text-align: center; vertical-align: middle;">
                ${lembaga.logo_url ? `<img src="${lembaga.logo_url}" style="width: 65px; height: 65px; object-fit: contain;" />` : ''}
              </td>
              <td style="text-align: center; vertical-align: middle;">
                <div style="font-size: 11pt; font-weight: bold; text-transform: uppercase;">${lembaga.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-title">${lembaga.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-sub">NPSN: ${lembaga.npsn || '70004822'} | ${lembaga.alamat || 'Subang, Jawa Barat'}</div>
                <div class="kop-sub" style="font-size: 8pt; color: #444;">Telp: ${lembaga.telepon || '-'} | Email: ${lembaga.email || '-'}</div>
              </td>
            </tr>
          </table>

          <div class="doc-title">DAFTAR HADIR PENGAWAS UJIAN ${jadwal.jenis_ujian || 'CBT'}</div>
          <div style="text-align: center; font-size: 10pt; font-weight: bold; margin-bottom: 12px;">TAHUN AJARAN ${sop.tahun_ajaran || '2025/2026'}</div>

          <table class="content-table">
            <thead>
              <tr>
                <th style="width: 32px;">No</th>
                <th style="width: 130px; text-align: left; padding-left: 8px;">Hari / Tanggal</th>
                <th style="text-align: left; padding-left: 8px;">Nama Pengawas</th>
                <th style="width: 90px;">Ruang</th>
                <th style="width: 140px; text-align: left; padding-left: 8px;">Mata Pelajaran</th>
                <th style="width: 110px;">Tanda Tangan</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          <div class="ttd-container">
            <div class="ttd-box">
              <p style="margin: 0; font-weight: bold;">Ketua Panitia CBT,</p>
              ${ttdKetuaHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${ketuaNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${ketuaNip}</p>
            </div>
            <div class="ttd-box">
              <p style="margin: 0;">${sop.titimangsa_tempat || 'Compreng'}, ${formatDateIndo(sop.titimangsa_tanggal || jadwal.tanggal_ujian)}</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Kepala Sekolah,</p>
              <div style="height: 65px;"></div>
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${kepsekNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${kepsekNip}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      await Print.printAsync({ html: htmlContent });
    } catch (e: any) {
      console.error('Error print daftar hadir pengawas:', e);
      Alert.alert('Gagal Mencetak', e.message || 'Terjadi kesalahan cetak daftar hadir pengawas.');
    } finally {
      setPrintingId(null);
    }
  };

  // Helper: Pemetaan Default Ruang Berdasarkan Kelas Asal Siswa (Bukan Kantor)
  // Helper: Pemetaan Default Ruang Berdasarkan Kelas Asal Siswa (Prioritas data_kelas)
  const getRuangDefaultForSiswa = (siswa: any, kList: any[], rList: any[]) => {
    const sKelas = (siswa?.kelas || '').trim().toLowerCase();

    // 1. Cek dari data_kelas: jika kelas siswa memiliki ruang_id di data_kelas, gunakan langsung!
    const matchedK = (kList || []).find((k: any) => (k.nama_kelas || '').trim().toLowerCase() === sKelas);
    if (matchedK && matchedK.ruang_id) {
      const foundR = (rList || []).find((r: any) => Number(r.id) === Number(matchedK.ruang_id));
      if (foundR) {
        return String(foundR.id);
      }
    }

    // Ruangan non-kantor umum (hanya mengecualikan ruang yang bernama persis kantor/teras kantor)
    const validRuang = (rList || []).filter((r: any) => {
      const nr = (r.nama_ruang || '').trim().toLowerCase();
      return nr !== 'kantor' && nr !== 'teras' && nr !== 'teras kantor';
    });

    // 2. Pencocokan cerdas teks nama kelas dengan nama ruang (jika di data_kelas belum diatur)
    if (sKelas.includes('vii') || sKelas.startsWith('7')) {
      const r7 = validRuang.find(
        (r: any) => r.nama_ruang.toLowerCase().includes('7') || r.nama_ruang.toLowerCase().includes('vii')
      );
      if (r7) return String(r7.id);
    }
    if (sKelas.includes('viii') || sKelas.startsWith('8')) {
      const r8 = validRuang.find(
        (r: any) => r.nama_ruang.toLowerCase().includes('8') || r.nama_ruang.toLowerCase().includes('viii')
      );
      if (r8) return String(r8.id);
    }
    if (sKelas.includes('ix-a') || sKelas.includes('9-a') || sKelas.includes('9a')) {
      const r9a = validRuang.find((r: any) => {
        const nr = r.nama_ruang.toLowerCase().replace(/[\s-]/g, '');
        return nr.includes('9a') || nr.includes('ixa');
      });
      if (r9a) return String(r9a.id);
    }
    if (sKelas.includes('ix-b') || sKelas.includes('9-b') || sKelas.includes('9b')) {
      const r9b = validRuang.find((r: any) => {
        const nr = r.nama_ruang.toLowerCase().replace(/[\s-]/g, '');
        return nr.includes('9b') || nr.includes('ixb');
      });
      if (r9b) return String(r9b.id);
    }
    if (sKelas.includes('ix-c') || sKelas.includes('9-c') || sKelas.includes('9c')) {
      const r9c = validRuang.find((r: any) => {
        const nr = r.nama_ruang.toLowerCase().replace(/[\s-]/g, '');
        return nr.includes('9c') || nr.includes('ixc');
      });
      if (r9c) return String(r9c.id);
    }
    if (sKelas.includes('ix') || sKelas.startsWith('9')) {
      const r9 = validRuang.find(
        (r: any) => r.nama_ruang.toLowerCase().includes('9') || r.nama_ruang.toLowerCase().includes('ix')
      );
      if (r9) return String(r9.id);
    }

    if (matchedK && matchedK.ruang_id) return String(matchedK.ruang_id);
    if (validRuang.length > 0) return String(validRuang[0].id);
    return rList?.[0] ? String(rList[0].id) : '1';
  };

  // Pengaturan Ruang Peserta Handlers
  const handleOpenPengaturanRuang = async (jadwal?: any) => {
    const target = jadwal || activeJadwalItem || (filteredJadwal.length > 0 ? filteredJadwal[0] : jadwalList[0]);
    if (!target) {
      Alert.alert('Peringatan', 'Tidak ada jadwal ujian yang dipilih.');
      return;
    }
    setTargetJadwalForRuang(target);
    setActiveJadwalItem(target);
    setApplyToAllJadwal(true);
    setIsRuangPesertaModalOpen(true);
    setLoadingRuangPeserta(true);

    try {
      const { data: sData } = await supabase
        .from('data_siswa')
        .select('id, nama, nipd, nisn, kelas, foto_url, status_keaktifan')
        .eq('status_keaktifan', 'Aktif')
        .neq('kelas', 'Calon Siswa')
        .order('kelas', { ascending: true })
        .order('nama', { ascending: true });

      const allSiswa = sData || [];
      setSiswaPesertaList(allSiswa);

      // Coba ambil alokasi untuk target spesifik terlebih dahulu
      let { data: existingAlloc } = await supabase
        .from('cbt_peserta_ruang')
        .select('siswa_id, ruang_id, jadwal_id, nomor_meja')
        .eq('jadwal_id', target.id);

      // Jika jadwal spesifik ini belum memiliki alokasi, cari dari alokasi yang sudah pernah diatur dari jadwal mana pun
      if (!existingAlloc || existingAlloc.length === 0) {
        const { data: anyAlloc } = await supabase
          .from('cbt_peserta_ruang')
          .select('siswa_id, ruang_id, jadwal_id, nomor_meja')
          .order('id', { ascending: false });
        if (anyAlloc && anyAlloc.length > 0) {
          const fallbackJId = anyAlloc[0].jadwal_id;
          existingAlloc = anyAlloc.filter((a: any) => a.jadwal_id === fallbackJId);
        }
      }

      const currentMode = (target.mode_ruang as 'default' | 'acak' | 'custom') || 'default';
      setModeRuang(currentMode);

      const allRIds = (ruangList || []).map((r: any) => String(r.id));
      setSelectedActiveRuangIds(allRIds);

      const newMap: Record<string, string> = {};
      const seatMap: Record<string, number> = {};
      const allDistinctKelas: string[] = Array.from(
        new Set(allSiswa.map((s: any) => s.kelas).filter(Boolean))
      ).sort((a: any, b: any) => String(a).localeCompare(String(b), 'id', { numeric: true })) as string[];

      if (existingAlloc && existingAlloc.length > 0) {
        const allocSiswaIds = new Set<string>();
        existingAlloc.forEach((a: any) => {
          newMap[String(a.siswa_id)] = String(a.ruang_id);
          allocSiswaIds.add(String(a.siswa_id));
          if (a.nomor_meja) seatMap[String(a.siswa_id)] = Number(a.nomor_meja);
        });
        const allocatedKelas: string[] = Array.from(
          new Set(
            allSiswa
              .filter((s: any) => allocSiswaIds.has(String(s.id)))
              .map((s: any) => s.kelas)
              .filter(Boolean)
          )
        ) as string[];
        setSelectedExamKelasNames(allocatedKelas.length > 0 ? allocatedKelas : allDistinctKelas);
      } else {
        setSelectedExamKelasNames(allDistinctKelas);
        allSiswa.forEach((s: any) => {
          const targetRId = getRuangDefaultForSiswa(s, kelasList, ruangList);
          newMap[String(s.id)] = String(targetRId);
        });
      }
      setAlokasiRuangMap(newMap);
      setAlokasiSeatMap(seatMap);

      // Inisialisasi ruangan target untuk mode custom (prioritas ruang kelas non kantor)
      const firstClassroom = (ruangList || []).find((r: any) => !r.nama_ruang.toLowerCase().includes('kantor')) || ruangList?.[0];
      if (firstClassroom) {
        setCustomTargetRuangId(String(firstClassroom.id));
      }
    } catch (err: any) {
      console.error('Error open pengaturan ruang peserta:', err);
      Alert.alert('Gagal Memuat', err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setLoadingRuangPeserta(false);
    }
  };

  const availableExamKelasNames = useMemo(() => {
    return (Array.from(
      new Set((siswaPesertaList || []).map((s: any) => s.kelas).filter(Boolean))
    ) as string[]).sort((a, b) => String(a).localeCompare(String(b), 'id', { numeric: true }));
  }, [siswaPesertaList]);

  const eligibleSiswaPesertaList = useMemo(() => {
    const allowedSet = new Set(selectedExamKelasNames);
    return (siswaPesertaList || []).filter((s: any) => allowedSet.has(s.kelas));
  }, [siswaPesertaList, selectedExamKelasNames]);

  const handleToggleExamKelas = (kelasName: string) => {
    const isChecked = selectedExamKelasNames.includes(kelasName);
    const nextKelas = isChecked
      ? selectedExamKelasNames.filter((k) => k !== kelasName)
      : [...selectedExamKelasNames, kelasName];
    setSelectedExamKelasNames(nextKelas);

    if (isChecked) {
      const removedIds = new Set(
        siswaPesertaList.filter((s: any) => s.kelas === kelasName).map((s: any) => String(s.id))
      );
      setAlokasiRuangMap((prev) => {
        const next = { ...prev };
        removedIds.forEach((id) => delete next[id]);
        return next;
      });
      setAlokasiSeatMap((prev) => {
        const next = { ...prev };
        removedIds.forEach((id) => delete next[id]);
        return next;
      });
    } else {
      const addedSiswa = siswaPesertaList.filter((s: any) => s.kelas === kelasName);
      setAlokasiRuangMap((prev) => {
        const next = { ...prev };
        addedSiswa.forEach((s: any) => {
          if (!next[String(s.id)]) {
            next[String(s.id)] = String(getRuangDefaultForSiswa(s, kelasList, ruangList));
          }
        });
        return next;
      });
    }
  };

  const handleToggleAllExamKelas = (selectAll: boolean) => {
    if (selectAll) {
      setSelectedExamKelasNames(availableExamKelasNames);
      setAlokasiRuangMap((prev) => {
        const next = { ...prev };
        siswaPesertaList.forEach((s: any) => {
          if (!next[String(s.id)]) {
            next[String(s.id)] = String(getRuangDefaultForSiswa(s, kelasList, ruangList));
          }
        });
        return next;
      });
    } else {
      setSelectedExamKelasNames([]);
      setAlokasiRuangMap({});
      setAlokasiSeatMap({});
    }
  };

  const handleAcakRuangan = () => {
    if (selectedActiveRuangIds.length === 0) {
      Alert.alert('Peringatan', 'Silakan centang minimal 1 ruangan untuk pengacakan.');
      return;
    }
    if (eligibleSiswaPesertaList.length === 0) {
      Alert.alert('Peringatan', 'Silakan ceklis minimal 1 kelas peserta ujian terlebih dahulu.');
      return;
    }
    // 1b. Acak merata per kelas ke semua ruangan aktif (hanya kelas yang diceklis)
    const newMap = distributeStudentsEvenlyByClass(eligibleSiswaPesertaList, selectedActiveRuangIds);
    // 2a. Acak urutan tempat duduk antar kelas di tiap ruangan
    const seatedRooms = buildRoomSeatingOrder(eligibleSiswaPesertaList, newMap, ruangList, 'acak');
    const newSeatMap: Record<string, number> = {};
    seatedRooms.forEach((rm) => {
      rm.seats.forEach((st: any) => {
        newSeatMap[String(st.id)] = st.nomor_meja;
      });
    });

    setAlokasiRuangMap(newMap);
    setAlokasiSeatMap(newSeatMap);
    Alert.alert(
      'Berhasil Diacak Merata',
      `${eligibleSiswaPesertaList.length} peserta (${selectedExamKelasNames.length} kelas terpilih) telah diacak merata ke ${selectedActiveRuangIds.length} ruangan terpilih.`
    );
  };

  const handleResetToDefault = () => {
    const defMap: Record<string, string> = {};
    eligibleSiswaPesertaList.forEach((s: any) => {
      const targetRId = getRuangDefaultForSiswa(s, kelasList, ruangList);
      defMap[String(s.id)] = String(targetRId);
    });
    setAlokasiRuangMap(defMap);
    setAlokasiSeatMap({});
  };

  const handleOpenPrintRoomPicker = (docType: 'denah' | 'kartu') => {
    const roomsWithSeats = buildRoomsForPrint(
      eligibleSiswaPesertaList,
      alokasiRuangMap,
      ruangList,
      modeRuang,
      alokasiSeatMap
    );
    if (roomsWithSeats.length === 0) {
      Alert.alert('Info', 'Belum ada peserta yang dialokasikan ke ruangan.');
      return;
    }
    setPrintRoomPickerRooms(roomsWithSeats);
    setPrintRoomPickerDocType(docType);
  };

  const handlePrintRuangDocument = async (docType: 'denah' | 'kartu', targetRuangId?: string | number) => {
    try {
      setPrintingRoomId(String(targetRuangId || 'all'));
      const allRooms = buildRoomsForPrint(
        eligibleSiswaPesertaList,
        alokasiRuangMap,
        ruangList,
        modeRuang,
        alokasiSeatMap
      );
      const roomsWithSeats = targetRuangId
        ? allRooms.filter((r) => String(r.ruangId) === String(targetRuangId))
        : allRooms;

      if (roomsWithSeats.length === 0) {
        Alert.alert('Info', 'Belum ada peserta yang dialokasikan pada ruangan tersebut.');
        return;
      }

      const { data: lembagaData } = await supabase
        .from('data_lembaga')
        .select('*')
        .limit(1)
        .maybeSingle();

      const jenisUjian = targetJadwalForRuang?.jenis_ujian || 'UJIAN CBT';
      const tahunAjaran = activePanitia?.tahun_ajaran || '';

      const html =
        docType === 'denah'
          ? generateDenahTempatDudukHtml({ roomsWithSeats, lembaga: lembagaData, jenisUjian, tahunAjaran })
          : generateKartuMejaHtml({ roomsWithSeats, lembaga: lembagaData, jenisUjian, tahunAjaran });

      await Print.printAsync({ html });
    } catch (err: any) {
      Alert.alert('Gagal Mencetak', err?.message || 'Terjadi kesalahan saat mencetak dokumen.');
    } finally {
      setPrintingRoomId(null);
    }
  };

  const handleSavePengaturanRuang = async () => {
    if (!targetJadwalForRuang?.id && (!jadwalList || jadwalList.length === 0)) return;
    if (eligibleSiswaPesertaList.length === 0) {
      Alert.alert('Peringatan', 'Pilih minimal 1 kelas peserta ujian sebelum menyimpan.');
      return;
    }
    try {
      setSavingRuangPeserta(true);

      const targetJadwalIds = applyToAllJadwal
        ? (jadwalList || []).map((j: any) => j.id)
        : [targetJadwalForRuang.id];

      await supabase
        .from('cbt_jadwal_ujian')
        .update({ mode_ruang: modeRuang })
        .in('id', targetJadwalIds);

      // Hapus alokasi lama untuk jadwal-jadwal target
      await supabase
        .from('cbt_peserta_ruang')
        .delete()
        .in('jadwal_id', targetJadwalIds);

      // 2a. Susun nomor_meja 1..N per ruangan (hanya untuk siswa dari kelas yang diceklis)
      const seatedRooms =
        modeRuang === 'acak' && Object.keys(alokasiSeatMap).length > 0
          ? buildRoomsForPrint(eligibleSiswaPesertaList, alokasiRuangMap, ruangList, modeRuang, alokasiSeatMap)
          : buildRoomSeatingOrder(eligibleSiswaPesertaList, alokasiRuangMap, ruangList, modeRuang);

      const newSeatMap: Record<string, number> = {};
      const payload: any[] = [];
      targetJadwalIds.forEach((jId: any) => {
        seatedRooms.forEach((room) => {
          room.seats.forEach((seat: any, idx: number) => {
            const seatNo = idx + 1;
            newSeatMap[String(seat.id)] = seatNo;
            payload.push({
              jadwal_id: jId,
              siswa_id: Number(seat.id),
              ruang_id: Number(room.ruangId),
              nomor_meja: seatNo,
            });
          });
        });
      });
      setAlokasiSeatMap(newSeatMap);

      if (payload.length > 0) {
        const batchSize = 500;
        for (let i = 0; i < payload.length; i += batchSize) {
          const batch = payload.slice(i, i + batchSize);
          const { error } = await supabase
            .from('cbt_peserta_ruang')
            .insert(batch);
          if (error) throw error;
        }
      }

      Alert.alert(
        'Sukses',
        `Pengaturan ruang peserta berhasil disimpan dengan mode ${modeRuang.toUpperCase()}${
          targetJadwalIds.length > 1 ? ` untuk ${targetJadwalIds.length} jadwal pelaksanaan ujian` : ''
        }!`
      );
      setIsRuangPesertaModalOpen(false);
      fetchJadwal();
    } catch (err: any) {
      console.error('Error save ruang peserta:', err);
      Alert.alert('Gagal Menyimpan', err.message || 'Terjadi kesalahan saat menyimpan pengaturan ruang.');
    } finally {
      setSavingRuangPeserta(false);
    }
  };

  // Handlers Pengaturan Pengawas Setiap Ruangan Mobile
  const handleOpenPengawasRuangModal = async (jadwal: any) => {
    if (!jadwal) return;
    setTargetJadwalForPengawas(jadwal);
    setIsPengawasRuangModalOpen(true);
    setLoadingPengawasRuang(true);
    setGlobalPengawasId('');

    try {
      let { data: pRuangData } = await supabase
        .from('cbt_peserta_ruang')
        .select('ruang_id')
        .eq('jadwal_id', jadwal.id);

      if (!pRuangData || pRuangData.length === 0) {
        const { data: fallbackPRuang } = await supabase
          .from('cbt_peserta_ruang')
          .select('ruang_id');
        if (fallbackPRuang && fallbackPRuang.length > 0) {
          pRuangData = fallbackPRuang;
        }
      }

      const pesertaPerRuang: Record<string, number> = {};
      (pRuangData || []).forEach((p: any) => {
        if (p.ruang_id) {
          const rKey = String(p.ruang_id);
          pesertaPerRuang[rKey] = (pesertaPerRuang[rKey] || 0) + 1;
        }
      });

      const { data: existingBA } = await supabase
        .from('cbt_berita_acara')
        .select('ruang_id, pengawas_guru_id, data_guru(tanggal_keluar)')
        .eq('jadwal_id', jadwal.id);

      const existingPengawasMap: Record<string, any> = {};
      (existingBA || []).forEach((ba: any) => {
        if (ba.data_guru?.tanggal_keluar) return; // Abaikan jika pengawas sudah tidak aktif
        if (ba.ruang_id) {
          existingPengawasMap[String(ba.ruang_id)] = ba.pengawas_guru_id;
        }
      });

      const hasPesertaAllocation = Object.keys(pesertaPerRuang).length > 0;
      const targetRuangList = hasPesertaAllocation
        ? (ruangList || []).filter((r: any) => (pesertaPerRuang[String(r.id)] || 0) > 0 || existingPengawasMap[String(r.id)])
        : (ruangList || []).filter((r: any) => !r.nama_ruang.toLowerCase().includes('kantor'));

      const targetRooms = targetRuangList.length > 0 ? targetRuangList : (ruangList || []);
      const rooms = targetRooms.map((r: any) => {
        const rKey = String(r.id);
        const pesertaCount = pesertaPerRuang[rKey] || 0;
        const assignedGuruId = existingPengawasMap[rKey] || (existingBA?.length ? '' : (jadwal.pengawas_guru_id || ''));
        return {
          ruang_id: r.id,
          nama_ruang: r.nama_ruang,
          kode_ruang: r.kode_ruang || '',
          jumlah_peserta: pesertaCount,
          pengawas_guru_id: assignedGuruId ? String(assignedGuruId) : ''
        };
      });

      rooms.sort((a, b) => {
        return (a.nama_ruang || '').localeCompare(b.nama_ruang || '', undefined, { numeric: true });
      });

      setPengawasRuangList(rooms);
    } catch (err: any) {
      console.error('Error open pengawas ruang modal mobile:', err);
      Alert.alert('Error', 'Gagal memuat data pengawas ruangan.');
    } finally {
      setLoadingPengawasRuang(false);
    }
  };

  const handleSavePengawasRuang = async () => {
    if (!targetJadwalForPengawas) return;
    setSavingPengawasRuang(true);
    try {
      const upsertPayload = pengawasRuangList
        .filter((item) => Boolean(item.pengawas_guru_id) || item.jumlah_peserta > 0)
        .map((item) => ({
          jadwal_id: targetJadwalForPengawas.id,
          ruang_id: Number(item.ruang_id),
          pengawas_guru_id: item.pengawas_guru_id ? Number(item.pengawas_guru_id) : null
        }));

      if (upsertPayload.length > 0) {
        const { error: upsertErr } = await supabase
          .from('cbt_berita_acara')
          .upsert(upsertPayload, { onConflict: 'jadwal_id, ruang_id' });
        if (upsertErr) throw upsertErr;
      }

      const firstAssigned = pengawasRuangList.find((item) => Boolean(item.pengawas_guru_id));
      if (firstAssigned) {
        await supabase
          .from('cbt_jadwal_ujian')
          .update({ pengawas_guru_id: Number(firstAssigned.pengawas_guru_id) })
          .eq('id', targetJadwalForPengawas.id);
      }

      Alert.alert(
        'Berhasil Disimpan',
        `Pengawas berhasil diatur untuk setiap ruangan pada sesi ujian "${targetJadwalForPengawas.nama_ujian}".`
      );

      setIsPengawasRuangModalOpen(false);
      await fetchJadwal();
    } catch (err: any) {
      console.error('Error save pengawas ruang mobile:', err);
      Alert.alert('Gagal Menyimpan', err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setSavingPengawasRuang(false);
    }
  };

  // Semua guru (apapun jabatannya) dapat mengakses seluruh daftar jadwal ujian
  const userCanSeeCard = (_item: any) => true;

  // Filter List Jadwal
  const accessibleJadwal = jadwalList.filter(userCanSeeCard);

  const filteredJadwal = accessibleJadwal.filter((item) => {
    if (filterHari !== 'Semua') {
      const itemHari = item.hari || calculateHari(item.tanggal_ujian);
      if (itemHari.toLowerCase() !== filterHari.toLowerCase()) {
        return false;
      }
    }
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      const nama = (item.nama_ujian || '').toLowerCase();
      const mapel = (item.data_mapel?.nama_mapel || '').toLowerCase();
      return nama.includes(q) || mapel.includes(q);
    }
    return true;
  });

  const canManagePengaturan = isOperatorOrPanitiaCore || isWakaKurikulum;
  const canManageJadwal = isOperatorOrPanitiaCore;
  const canPrintJadwal = isOperatorOrPanitiaCore || isWakaKurikulum;
  const showHeaderActions = canManageJadwal || canManagePengaturan || canPrintJadwal;

  // Komputasi Status Kelengkapan Soal (Hanya Mata Pelajaran yang Diampunya untuk Guru Mapel)
  const statusKelengkapanSoalSemua = useMemo(() => {
    if (!accessibleJadwal || accessibleJadwal.length === 0) return null;

    const sudahAda: any[] = [];
    const belumAda: any[] = [];

    // Kumpulkan mapel unik dari jadwal (untuk Guru Mapel: hanya mata pelajaran yang diampunya saja)
    const mapelInJadwal: any[] = [];
    const seenMapel = new Set<number>();
    accessibleJadwal.forEach(j => {
      const isTaughtByMe = taughtMapelIds.includes(String(j.mapel_id)) || Number(j.guru_id) === Number(currentUser?.id);
      if (!isOperatorOrPanitiaCore && !isWakaKurikulum && !isTaughtByMe) {
        return;
      }
      if (j.mapel_id && !seenMapel.has(Number(j.mapel_id))) {
        seenMapel.add(Number(j.mapel_id));
        mapelInJadwal.push({
          mapelId: Number(j.mapel_id),
          mapelNama: j.data_mapel?.nama_mapel || j.nama_ujian,
          jadwal: j
        });
      }
    });

    mapelInJadwal.sort((a, b) => a.mapelNama.localeCompare(b.mapelNama));

    const tingkatList = ['7', '8', '9'];

    mapelInJadwal.forEach(({ mapelId, mapelNama, jadwal }) => {
      const jenisUjian = jadwal.jenis_ujian || 'PSTS';

      // Tentukan tingkat kelas yang diampu oleh guru login untuk mapel ini
      const myClassesForMapel = (pembelajaranList || [])
        .filter((p: any) => Number(p.mapel_id) === mapelId && Number(p.guru_id) === Number(currentUser?.id))
        .map((p: any) => Number(p.kelas_id));

      const myTingkatSet = new Set<string>();
      (kelasList || []).forEach((k: any) => {
        if (myClassesForMapel.includes(Number(k.id))) {
          let grade = k.tingkat ? String(k.tingkat) : '';
          if (!grade && k.nama_kelas) {
            const u = k.nama_kelas.toUpperCase();
            if (u.includes('VII') && !u.includes('VIII')) grade = '7';
            else if (u.includes('VIII')) grade = '8';
            else if (u.includes('IX')) grade = '9';
          }
          if (grade) myTingkatSet.add(grade);
        }
      });

      tingkatList.forEach(tk => {
        if (!isOperatorOrPanitiaCore && !isWakaKurikulum && myTingkatSet.size > 0 && !myTingkatSet.has(tk)) {
          return;
        }

        const jDateObj = jadwal?.tanggal_ujian ? new Date(jadwal.tanggal_ujian) : new Date();
        const safeJDate = Number.isNaN(jDateObj.getTime()) ? new Date() : jDateObj;
        const jYear = safeJDate.getFullYear();
        const jIsGanjil = safeJDate.getMonth() >= 6;
        const targetTahun = jIsGanjil ? `${jYear}/${jYear + 1}` : `${jYear - 1}/${jYear}`;
        const targetSem = jIsGanjil ? 'ganjil' : 'genap';

        const matchedBanks = (bankSoalList || []).filter(b =>
          Number(b.mapel_id) === mapelId &&
          (String(b.tingkat_kelas) === tk || String(b.tingkat_kelas) === 'Semua') &&
          (!b.jenis_ujian || String(b.jenis_ujian).toUpperCase() === String(jenisUjian).toUpperCase()) &&
          (!b.tahun_pelajaran || String(b.tahun_pelajaran).trim() === targetTahun) &&
          (!b.semester || String(b.semester).trim().toLowerCase() === targetSem)
        );

        const totalSoal = matchedBanks.reduce((sum, b) => sum + (Number(b.total_soal) || 0), 0);
        const bankUtama = matchedBanks[0];

        const classesInTingkat = (kelasList || []).filter((k: any) => {
          let grade = k.tingkat ? String(k.tingkat) : '';
          if (!grade && k.nama_kelas) {
            const u = k.nama_kelas.toUpperCase();
            if (u.includes('VII') && !u.includes('VIII')) grade = '7';
            else if (u.includes('VIII')) grade = '8';
            else if (u.includes('IX')) grade = '9';
          }
          return grade === tk;
        }).map((k: any) => Number(k.id));

        const matchingPemb = (pembelajaranList || []).filter((p: any) =>
          Number(p.mapel_id) === mapelId && classesInTingkat.includes(Number(p.kelas_id))
        );

        const guruIdsSet = new Set<number>();
        matchingPemb.forEach((p: any) => {
          if (p.guru_id) guruIdsSet.add(Number(p.guru_id));
        });
        if (guruIdsSet.size === 0 && jadwal.guru_id) {
          guruIdsSet.add(Number(jadwal.guru_id));
        }

        const guruPengampuNama = Array.from(guruIdsSet)
          .map(gId => (guruList || []).find((g: any) => Number(g.id) === gId)?.nama)
          .filter(Boolean)
          .join(', ') || jadwal.guru_pengampu?.nama || null;

        const infoItem = {
          tingkat: tk,
          mapelId,
          mapelNama,
          bankId: bankUtama?.id || null,
          bankJudul: bankUtama?.judul || null,
          totalSoal,
          guruPengampuNama,
          jadwalId: jadwal.id,
          jenisUjian: jenisUjian,
        };

        if (totalSoal > 0) {
          sudahAda.push(infoItem);
        } else {
          belumAda.push(infoItem);
        }
      });
    });

    return {
      totalMapel: mapelInJadwal.length,
      sudahAda,
      belumAda
    };
  }, [accessibleJadwal, bankSoalList, kelasList, pembelajaranList, guruList, isOperatorOrPanitiaCore, isWakaKurikulum, currentUser]);

  const filterStatusItemBySearch = (item: any) => {
    if (!searchStatusSoal.trim()) return true;
    const q = searchStatusSoal.toLowerCase();
    const matchMapel = (item.mapelNama || '').toLowerCase().includes(q);
    const matchKelas = `kelas ${item.tingkat}`.includes(q) || String(item.tingkat).includes(q);
    const matchGuru = (item.guruPengampuNama || '').toLowerCase().includes(q);
    const matchJudul = (item.bankJudul || '').toLowerCase().includes(q);
    return matchMapel || matchKelas || matchGuru || matchJudul;
  };

  const filteredStatusSudahAda = useMemo(() => {
    if (!statusKelengkapanSoalSemua) return [];
    return statusKelengkapanSoalSemua.sudahAda.filter(filterStatusItemBySearch);
  }, [statusKelengkapanSoalSemua, searchStatusSoal]);

  const filteredStatusBelumAda = useMemo(() => {
    if (!statusKelengkapanSoalSemua) return [];
    return statusKelengkapanSoalSemua.belumAda.filter(filterStatusItemBySearch);
  }, [statusKelengkapanSoalSemua, searchStatusSoal]);

  // Daftar Paket Soal untuk Tab ke-3: Kisi-Kisi Ujian
  // Aturan: Hanya Operator Sekolah yang melihat semua mapel; guru lainnya hanya melihat mapel & tingkat kelas yang diampunya saja.
  const kisiKisiTabData = useMemo(() => {
    const items: any[] = [];
    const seenBankIds = new Set<number>();

    const mapelNameById = new Map<number, string>((mapelList || []).map((m: any) => [Number(m.id), m.nama_mapel]));
    const guruNameById = new Map<number, string>((guruList || []).map((g: any) => [Number(g.id), g.nama]));
    const kelasById = new Map<number, any>((kelasList || []).map((k: any) => [Number(k.id), k]));

    const resolveGrade = (kelasObj: any): string => {
      if (!kelasObj) return '';
      if (kelasObj.tingkat) return String(kelasObj.tingkat).trim();
      const upper = String(kelasObj.nama_kelas || '').toUpperCase().trim();
      if (upper.includes('VII') && !upper.includes('VIII')) return '7';
      if (upper.includes('VIII')) return '8';
      if (upper.includes('IX')) return '9';
      const m = upper.match(/\b([789])\b/);
      return m ? m[1] : '';
    };

    const myMapelTingkatMap = new Map<number, Set<string>>();
    if (currentUser?.id) {
      (pembelajaranList || []).forEach((p: any) => {
        if (Number(p.guru_id) !== Number(currentUser.id) || !p.mapel_id) return;
        const mId = Number(p.mapel_id);
        if (!myMapelTingkatMap.has(mId)) myMapelTingkatMap.set(mId, new Set<string>());
        const kObj = p.data_kelas || kelasById.get(Number(p.kelas_id));
        const grade = resolveGrade(kObj);
        if (grade) myMapelTingkatMap.get(mId)!.add(grade);
      });
    }

    const canAccessBankForKisi = (bank: any): boolean => {
      if (isOperatorOnly) return true;
      if (!currentUser?.id || !bank) return false;
      const mId = Number(bank.mapel_id);
      const bankTingkat = String(bank.tingkat_kelas || '').trim();
      if (myMapelTingkatMap.size > 0) {
        const tingkatSet = myMapelTingkatMap.get(mId);
        if (!tingkatSet) return false;
        if (!bankTingkat || bankTingkat.toLowerCase() === 'semua' || tingkatSet.size === 0) return true;
        return tingkatSet.has(bankTingkat);
      }
      return Number(bank.guru_id) === Number(currentUser.id);
    };

    (statusKelengkapanSoalSemua?.sudahAda || []).forEach((it: any) => {
      if (!it.bankId || seenBankIds.has(Number(it.bankId))) return;
      const fullBank = (bankSoalList || []).find((b: any) => Number(b.id) === Number(it.bankId));
      if (!fullBank || !canAccessBankForKisi(fullBank)) return;
      seenBankIds.add(Number(fullBank.id));
      const { kisiKisi } = parseBankDeskripsiMeta(fullBank.deskripsi);
      const kisiStatus = !kisiKisi ? 'belum' : kisiKisi.status === 'published' ? 'published' : 'draft';
      items.push({
        bank: { ...fullBank, data_mapel: { nama_mapel: it.mapelNama } },
        bankId: fullBank.id,
        mapelId: it.mapelId,
        mapelNama: it.mapelNama,
        tingkat: String(fullBank.tingkat_kelas || it.tingkat || '-'),
        jenisUjian: fullBank.jenis_ujian || it.jenisUjian || 'PSTS',
        totalSoal: Number(fullBank.total_soal) || it.totalSoal || 0,
        guruPengampuNama: it.guruPengampuNama || guruNameById.get(Number(fullBank.guru_id)) || null,
        jadwalId: it.jadwalId || null,
        kisiKisi,
        kisiStatus,
        isOutdated: isKisiKisiOutdated(kisiKisi, Number(fullBank.total_soal) || 0),
      });
    });

    (bankSoalList || []).forEach((b: any) => {
      if ((Number(b.total_soal) || 0) <= 0 || seenBankIds.has(Number(b.id))) return;
      if (!canAccessBankForKisi(b)) return;
      seenBankIds.add(Number(b.id));
      const mNama = mapelNameById.get(Number(b.mapel_id)) || b.judul || 'Mata Pelajaran';
      const { kisiKisi } = parseBankDeskripsiMeta(b.deskripsi);
      const kisiStatus = !kisiKisi ? 'belum' : kisiKisi.status === 'published' ? 'published' : 'draft';
      items.push({
        bank: { ...b, data_mapel: { nama_mapel: mNama } },
        bankId: b.id,
        mapelId: b.mapel_id,
        mapelNama: mNama,
        tingkat: String(b.tingkat_kelas || '-'),
        jenisUjian: b.jenis_ujian || 'PSAS',
        totalSoal: Number(b.total_soal) || 0,
        guruPengampuNama: guruNameById.get(Number(b.guru_id)) || null,
        jadwalId: null,
        kisiKisi,
        kisiStatus,
        isOutdated: isKisiKisiOutdated(kisiKisi, Number(b.total_soal) || 0),
      });
    });

    items.sort((a, b) => {
      const mCmp = a.mapelNama.localeCompare(b.mapelNama);
      if (mCmp !== 0) return mCmp;
      return String(a.tingkat).localeCompare(String(b.tingkat));
    });

    const terbitCount = items.filter((i) => i.kisiStatus === 'published').length;
    const draftCount = items.filter((i) => i.kisiStatus === 'draft').length;
    const belumCount = items.filter((i) => i.kisiStatus === 'belum').length;

    return { items, terbitCount, draftCount, belumCount, totalCount: items.length };
  }, [statusKelengkapanSoalSemua, bankSoalList, mapelList, guruList, kelasList, pembelajaranList, isOperatorOnly, currentUser]);

  const filteredKisiKisiList = useMemo(() => {
    return (kisiKisiTabData.items || []).filter((item: any) => {
      if (filterKisiStatus !== 'semua' && item.kisiStatus !== filterKisiStatus) return false;
      if (!searchKisiKisi.trim()) return true;
      const q = searchKisiKisi.toLowerCase();
      return (
        (item.mapelNama || '').toLowerCase().includes(q) ||
        `kelas ${item.tingkat}`.toLowerCase().includes(q) ||
        (item.bank?.judul || '').toLowerCase().includes(q) ||
        (item.guruPengampuNama || '').toLowerCase().includes(q)
      );
    });
  }, [kisiKisiTabData, filterKisiStatus, searchKisiKisi]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
      {/* Header Solid #1E257F */}
      <View style={[styles.header, { backgroundColor: '#1E257F', paddingTop: insets.top + 12 }]}>
        {/* Baris Atas Header: Tombol Back & Judul */}
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Jadwal Ujian CBT</Text>
            <Text style={styles.headerSubtitle}>Manajemen pelaksanaan ujian & kontrol pengawas</Text>
          </View>
        </View>

        {/* Baris Bawah Header: Tombol-tombol Aksi Manajemen Ujian (Icon Only) */}
        {showHeaderActions && (
          <View style={styles.headerActionsRow}>
            {canManageJadwal && (
              <TouchableOpacity
                style={styles.headerActionBtnPrimary}
                onPress={() => {
                  setFormData(initialForm);
                  setIsModalOpen(true);
                }}
                accessibilityLabel="Tambah Jadwal Ujian"
              >
                <Plus size={20} color="#2a2c87" />
              </TouchableOpacity>
            )}

            {canManagePengaturan && (
              <TouchableOpacity
                style={styles.headerActionBtnSecondary}
                onPress={() => setIsPengaturanModalOpen(true)}
                accessibilityLabel="Pengaturan Ujian CBT"
              >
                <Settings size={19} color="#fff" />
              </TouchableOpacity>
            )}

            {canManagePengaturan && (
              <TouchableOpacity
                style={styles.headerActionBtnRoom}
                onPress={() => handleOpenPengaturanRuang(null)}
                accessibilityLabel="Pengaturan Ruang Peserta"
              >
                <Building size={19} color="#fff" />
              </TouchableOpacity>
            )}

            {canPrintJadwal && (
              <TouchableOpacity
                style={styles.headerActionBtnPrint}
                onPress={handlePrintRekap}
                disabled={printingRekap}
                accessibilityLabel="Cetak Jadwal Ujian"
              >
                {printingRekap ? (
                  <ActivityIndicator size="small" color="#1e293b" />
                ) : (
                  <Printer size={19} color="#1e293b" />
                )}
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* Tab Utama di bawah Header (Dapat digeser horizontal agar tidak tumpang tindih) */}
      <View
        style={{
          backgroundColor: '#ffffff',
          marginHorizontal: 14,
          marginTop: 10,
          marginBottom: 4,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: '#e2e8f0',
        }}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            flexDirection: 'row',
            alignItems: 'center',
            padding: 4,
            gap: 6,
          }}
        >
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setActiveMainTab('jadwal')}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 8,
              paddingHorizontal: 14,
              borderRadius: 10,
              backgroundColor: activeMainTab === 'jadwal' ? '#1E257F' : '#f8fafc',
            }}
          >
            <Calendar size={14} color={activeMainTab === 'jadwal' ? '#ffffff' : '#475569'} />
            <Text
              style={{
                fontSize: 12,
                fontWeight: '800',
                color: activeMainTab === 'jadwal' ? '#ffffff' : '#475569',
              }}
            >
              Jadwal Ujian ({accessibleJadwal.length})
            </Text>
          </TouchableOpacity>

          {statusKelengkapanSoalSemua && (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setActiveMainTab('kelengkapan')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                paddingVertical: 8,
                paddingHorizontal: 14,
                borderRadius: 10,
                backgroundColor: activeMainTab === 'kelengkapan' ? '#1E257F' : '#f8fafc',
              }}
            >
              <FileCheck size={14} color={activeMainTab === 'kelengkapan' ? '#ffffff' : '#475569'} />
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '800',
                  color: activeMainTab === 'kelengkapan' ? '#ffffff' : '#475569',
                }}
              >
                Kelengkapan Soal ({statusKelengkapanSoalSemua.sudahAda.length}/
                {statusKelengkapanSoalSemua.sudahAda.length + statusKelengkapanSoalSemua.belumAda.length})
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setActiveMainTab('kisi_kisi')}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 8,
              paddingHorizontal: 14,
              borderRadius: 10,
              backgroundColor: activeMainTab === 'kisi_kisi' ? '#1E257F' : '#ECEEFF',
            }}
          >
            <ClipboardList size={14} color={activeMainTab === 'kisi_kisi' ? '#ffffff' : '#1E257F'} />
            <Text
              style={{
                fontSize: 12,
                fontWeight: '800',
                color: activeMainTab === 'kisi_kisi' ? '#ffffff' : '#1E257F',
              }}
            >
              Kisi-Kisi ({kisiKisiTabData.terbitCount}/{kisiKisiTabData.totalCount})
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* Filter Section (Hanya tampil pada Tab Jadwal Ujian) */}
      {activeMainTab === 'jadwal' && (
      <View style={styles.filterSection}>
        {/* Search Bar */}
        <View style={styles.searchBar}>
          <Search size={18} color="#9ca3af" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama sesi ujian atau mata pelajaran..."
            placeholderTextColor="#9ca3af"
            value={searchQuery}
            onFocus={handleSearchFocus}
            onBlur={handleSearchBlur}
            onChangeText={handleSearchChange}
          />
          {searchQuery !== '' && (
            <TouchableOpacity onPress={handleClearSearch}>
              <X size={16} color="#9ca3af" />
            </TouchableOpacity>
          )}
        </View>

        {/* Tab Navigasi Hari Ujian (Senin s/d Sabtu) dengan Penanda */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
          {['Semua', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((hari) => {
            const count = hari === 'Semua'
              ? accessibleJadwal.length
              : accessibleJadwal.filter(j => (j.hari || calculateHari(j.tanggal_ujian)).toLowerCase() === hari.toLowerCase()).length;
            const isActive = filterHari === hari;
            const todayName = getOperationalDayName();
            const isHariIni = todayName.toLowerCase() === hari.toLowerCase();
            const hasUserSchedule = count > 0 && hari !== 'Semua';

            return (
              <TouchableOpacity
                key={hari}
                style={[
                  styles.tabBtn,
                  isActive && styles.tabBtnActive,
                  hasUserSchedule && !isActive && styles.tabBtnWithSchedule
                ]}
                onPress={() => handleSelectHari(hari)}
              >
                {hasUserSchedule && !isActive && (
                  <View style={styles.tabScheduleDot} />
                )}
                <Text style={[styles.tabText, isActive && styles.tabTextActive]}>
                  {hari === 'Semua' ? 'Semua Hari' : hari} {count > 0 ? `(${count})` : ''}
                </Text>
                {isHariIni && (
                  <View style={[styles.todayBadge, isActive && { backgroundColor: '#85c226' }]}>
                    <Text style={[styles.todayText, isActive && { color: '#000' }]}>Hari Ini</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
      )}

      {/* Konten Daftar Card Sesi & Tab Status Kelengkapan Soal */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#2a2c87" />
          <Text style={styles.loadingText}>Memuat jadwal ujian CBT...</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.content}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 24) + 52 },
          ]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#2a2c87']} />}
        >
          {activeMainTab === 'jadwal' && (
          <>
          {filteredJadwal.length === 0 ? (
            <View style={styles.emptyCard}>
              <Calendar size={48} color="#9ca3af" />
              <Text style={styles.emptyTitle}>Tidak Ada Jadwal</Text>
              <Text style={styles.emptySubtitle}>
                {canManageJadwal
                  ? 'Belum ada jadwal ujian. Klik "+ Jadwal" di header atas untuk membuat sesi baru.'
                  : `Tidak ada jadwal ujian yang sesuai dengan filter atau penugasan ${getSapaanPegawai()}.`}
              </Text>
            </View>
          ) : (
            filteredJadwal.map((jadwal) => {
              const dynamicStatus = getDynamicJadwalStatus(jadwal);
              const isBerlangsung = dynamicStatus === 'berlangsung';
              const isSelesai = dynamicStatus === 'selesai';
              const isPrinting = printingId === jadwal.id;
              const mapelTitle = jadwal.data_mapel?.nama_mapel || jadwal.nama_ujian || '-';
              const jDateObj = jadwal.tanggal_ujian ? new Date(jadwal.tanggal_ujian) : new Date();
              const safeCardDate = Number.isNaN(jDateObj.getTime()) ? new Date() : jDateObj;
              const cardYear = safeCardDate.getFullYear();
              const cardIsGanjil = safeCardDate.getMonth() >= 6;
              const cardTahun = cardIsGanjil ? `${cardYear}/${cardYear + 1}` : `${cardYear - 1}/${cardYear}`;
              const cardSem = cardIsGanjil ? 'ganjil' : 'genap';
              const mapelBanks = (bankSoalList || [])
                .filter((b: any) =>
                  Number(b.mapel_id) === Number(jadwal.mapel_id) &&
                  (!b.jenis_ujian || !jadwal.jenis_ujian || String(b.jenis_ujian).toUpperCase() === String(jadwal.jenis_ujian).toUpperCase()) &&
                  (!b.tahun_pelajaran || String(b.tahun_pelajaran).trim() === cardTahun) &&
                  (!b.semester || String(b.semester).trim().toLowerCase() === cardSem)
                )
                .sort((a: any, b: any) => Number(a.tingkat_kelas || 0) - Number(b.tingkat_kelas || 0));
              const totalSoalAll = mapelBanks.reduce((sum: number, b: any) => sum + (Number(b.total_soal) || 0), 0);
              const soalSummaryText =
                mapelBanks.length > 0
                  ? `${mapelBanks.map((b: any) => `Kls ${b.tingkat_kelas} (${b.total_soal || 0})`).join(' • ')} • Total ${totalSoalAll} butir`
                  : jadwal.cbt_bank_soal?.judul
                  ? `${jadwal.cbt_bank_soal.judul} (${jadwal.cbt_bank_soal.total_soal || 0} butir)`
                  : 'Belum ada paket soal';

              // Hak Akses Tombol per Card
              const isTaughtByMe = taughtMapelIds.includes(String(jadwal.mapel_id)) || Number(jadwal.guru_id) === Number(currentUser?.id);
              const rProctorsForCard = jadwalPengawasRuangMap[String(jadwal.id)] || [];
              const isRoomProctor = rProctorsForCard.some((rp) => Number(rp.guru_id) === Number(currentUser?.id));
              const isAssignedProctor = Number(currentUser?.id) === Number(jadwal.pengawas_guru_id) || isRoomProctor;
              const canProctorThis = isOperatorOrPanitiaCore || isWakaKurikulum || isAssignedProctor || isTaughtByMe;
              const showSoalBtn = isOperatorOrPanitiaCore || (!isWakaKurikulum && isTaughtByMe);
              const showAwasiBtn = canProctorThis;
              const showNilaiBtn = isOperatorOrPanitiaCore || isWakaKurikulum || isTaughtByMe || isAssignedProctor;
              const showPengawasBtn = canManageJadwal || isOperatorOrPanitiaCore || isWakaKurikulum;
              const showCrudBtns = isOperatorOrPanitiaCore;
              const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(jadwal);
              const canToggleRemedialSusulan = isOperatorOrPanitiaCore || isWakaKurikulum || isTaughtByMe;

              return (
                <View key={jadwal.id} style={[styles.card, { padding: 10, borderRadius: 14 }]}>
                  {/* Header Card: [PSAS/CBT] — [Nama Mapel di tengah, marquee jika panjang] — [Status Dinamis] */}
                  <View style={[styles.cardHeader, { marginBottom: 4, gap: 6 }]}>
                    <View style={styles.badgeJenis}>
                      <Text style={styles.badgeJenisText}>{jadwal.jenis_ujian || 'CBT'}</Text>
                    </View>

                    <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 2 }}>
                      <MobileMarqueeText
                        text={mapelTitle}
                        align="center"
                        style={{ fontSize: 13.5, fontWeight: '800', color: '#0f172a' }}
                      />
                    </View>

                    <View
                      style={[
                        styles.statusBadge,
                        isBerlangsung
                          ? { backgroundColor: '#dcfce7' }
                          : isSelesai
                            ? { backgroundColor: '#f1f5f9' }
                            : { backgroundColor: '#eff6ff' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          isBerlangsung
                            ? { color: '#16a34a' }
                            : isSelesai
                              ? { color: '#64748b' }
                              : { color: '#2563eb' },
                        ]}
                      >
                        ● {dynamicStatus.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {/* Informasi Tanggal & Waktu (Rapat & Ringkas) */}
                  <View style={[styles.cardDateTimeBox, { marginTop: 0, marginBottom: 4, paddingVertical: 4, paddingHorizontal: 8 }]}>
                    <View style={styles.dateTimeItem}>
                      <Calendar size={12} color="#2a2c87" />
                      <Text style={[styles.dateTimeText, { fontSize: 11 }]}>{formatDateIndo(jadwal.tanggal_ujian)}</Text>
                    </View>
                    <View style={styles.dateTimeDivider} />
                    <View style={styles.dateTimeItem}>
                      <Clock size={12} color="#0284c7" />
                      <Text style={[styles.dateTimeText, { fontSize: 11 }]}>
                        {jadwal.jam_mulai?.substring(0, 5)} - {jadwal.jam_selesai?.substring(0, 5)} ({jadwal.durasi_menit}m)
                      </Text>
                    </View>
                  </View>

                  {/* Penanda Status Remedial / Susulan Aktif */}
                  {(bukaRemedial || bukaSusulan) && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginBottom: 4 }}>
                      {bukaRemedial && (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            backgroundColor: '#FEF9C3',
                            borderColor: '#EBD66C',
                            borderWidth: 1,
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                          }}
                        >
                          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#d97706' }} />
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#713F12' }}>
                            REMEDIAL AKTIF
                          </Text>
                        </View>
                      )}
                      {bukaSusulan && (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            backgroundColor: '#FDECEC',
                            borderColor: '#F5B7B1',
                            borderWidth: 1,
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                          }}
                        >
                          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#e11d48' }} />
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#7F1D1D' }}>
                            SUSULAN AKTIF
                          </Text>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Info Guru Pengampu per Kelas (Expand/Collapse — diambil dari database Jadwal Mengajar) */}
                  {(() => {
                    const pengampuRows = mapelPengampuPerKelasMap[String(jadwal.mapel_id)] || [];
                    const isPengampuOpen = Boolean(expandedPengampuMap[String(jadwal.id)]);
                    return (
                      <View
                        style={[
                          styles.proctorListBox,
                          { backgroundColor: '#eef2ff', borderColor: '#c7d2fe', marginTop: 0, marginBottom: 4, padding: 0, overflow: 'hidden' },
                        ]}
                      >
                        <TouchableOpacity
                          activeOpacity={0.75}
                          onPress={() => togglePengampuCard(jadwal.id)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                            <Users size={12} color="#3730a3" />
                            <Text style={[styles.proctorListTitle, { color: '#1e1b4b', fontSize: 11 }]}>Guru Pengampu</Text>
                            <View style={{ backgroundColor: '#e0e7ff', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#3730a3' }}>
                                {pengampuRows.length > 0 ? `${pengampuRows.length} Kelas` : 'Belum diatur'}
                              </Text>
                            </View>
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#4338ca' }}>
                              {isPengampuOpen ? 'Tutup' : 'Lihat'}
                            </Text>
                            {isPengampuOpen ? (
                              <ChevronUp size={13} color="#4338ca" />
                            ) : (
                              <ChevronDown size={13} color="#4338ca" />
                            )}
                          </View>
                        </TouchableOpacity>
                        {isPengampuOpen && (
                          <View
                            style={{
                              paddingHorizontal: 10,
                              paddingBottom: 6,
                              paddingTop: 4,
                              borderTopWidth: 1,
                              borderTopColor: '#c7d2fe',
                            }}
                          >
                            {pengampuRows.length > 0 ? (
                              pengampuRows.map((pg) => (
                                <View key={pg.kelas_id} style={styles.proctorPointItem}>
                                  <Text style={[styles.proctorBullet, { color: '#4338ca' }]}>•</Text>
                                  <Text style={styles.proctorPointText}>
                                    <Text style={{ fontWeight: '700', color: '#1e293b' }}>{pg.nama_kelas}: </Text>
                                    {pg.guru_nama}
                                  </Text>
                                </View>
                              ))
                            ) : (
                              <View style={styles.proctorPointItem}>
                                <Text style={[styles.proctorBullet, { color: '#4338ca' }]}>•</Text>
                                <Text style={styles.proctorPointText}>
                                  {jadwal.guru_pengampu?.nama || 'Belum ada di jadwal mengajar'}
                                </Text>
                              </View>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })()}

                  {/* Info Pengawas Ruangan (Expand/Collapse — Bentuk Poin-poin) */}
                  {(() => {
                    const rProctors = jadwalPengawasRuangMap[String(jadwal.id)] || [];
                    const isPengawasOpen = Boolean(expandedPengawasMap[String(jadwal.id)]);
                    return (
                      <View style={[styles.proctorListBox, { marginTop: 0, marginBottom: 4, padding: 0, overflow: 'hidden' }]}>
                        <TouchableOpacity
                          activeOpacity={0.75}
                          onPress={() => togglePengawasCard(jadwal.id)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                            <UserCheck size={12} color="#0f766e" />
                            <Text style={[styles.proctorListTitle, { fontSize: 11 }]}>Pengawas Ruangan</Text>
                            <View style={{ backgroundColor: '#ccfbf1', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#0f766e' }}>
                                {rProctors.length > 0 ? `${rProctors.length} Ruang` : 'Belum diatur'}
                              </Text>
                            </View>
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#0f766e' }}>
                              {isPengawasOpen ? 'Tutup' : 'Lihat'}
                            </Text>
                            {isPengawasOpen ? (
                              <ChevronUp size={13} color="#0f766e" />
                            ) : (
                              <ChevronDown size={13} color="#0f766e" />
                            )}
                          </View>
                        </TouchableOpacity>
                        {isPengawasOpen && (
                          <View
                            style={{
                              paddingHorizontal: 10,
                              paddingBottom: 6,
                              paddingTop: 4,
                              borderTopWidth: 1,
                              borderTopColor: '#e2e8f0',
                            }}
                          >
                            {rProctors.length > 0 ? (
                              rProctors.map((rp, idx) => (
                                <View key={idx} style={styles.proctorPointItem}>
                                  <Text style={styles.proctorBullet}>•</Text>
                                  <Text style={styles.proctorPointText}>
                                    <Text style={{ fontWeight: '700', color: '#1e293b' }}>{rp.nama_ruang}: </Text>
                                    {rp.guru_nama}
                                  </Text>
                                </View>
                              ))
                            ) : (
                              <View style={styles.proctorPointItem}>
                                <Text style={styles.proctorBullet}>•</Text>
                                <Text style={styles.proctorPointText}>
                                  {jadwal.pengawas?.nama || 'Belum diatur'}
                                </Text>
                              </View>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })()}

                  {/* 2 Baris Tombol (2 Tombol 2 Tombol: Soal & Daftar Nilai berdampingan, di bawahnya Pengawas di kiri & Awasi di kanan) */}
                  {/* Baris 1: Tombol Soal (Kiri) dan Tombol Daftar Nilai (Kanan) */}
                  {(showSoalBtn || showNilaiBtn) && (
                    <View style={[styles.actionRow, { marginTop: 2, gap: 5 }]}>
                      {showSoalBtn ? (
                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: '#7c3aed', paddingVertical: 6.5 }]}
                          onPress={() => handleOpenKelasModal(jadwal, 'soal')}
                        >
                          <FileQuestion size={13} color="#fff" />
                          <Text style={styles.actionBtnTextWhite}>Soal</Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={{ flex: 1 }} />
                      )}

                      {showNilaiBtn ? (
                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: '#2a2c87', paddingVertical: 6.5 }]}
                          onPress={() => handleOpenKelasModal(jadwal, 'nilai')}
                        >
                          <BookOpenCheck size={13} color="#fff" />
                          <Text style={styles.actionBtnTextWhite}>Daftar Nilai</Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={{ flex: 1 }} />
                      )}
                    </View>
                  )}

                  {/* Baris 2: Tombol Pengawas (Kiri) dan Tombol Awasi (Kanan) */}
                  {(showPengawasBtn || showAwasiBtn) && (
                    <View style={[styles.actionRow, { marginTop: (showSoalBtn || showNilaiBtn) ? 4 : 2, gap: 5 }]}>
                      {showPengawasBtn ? (
                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: '#0d9488', paddingVertical: 6.5 }]}
                          onPress={() => handleOpenPengawasRuangModal(jadwal)}
                        >
                          <UserCheck size={13} color="#fff" />
                          <Text style={styles.actionBtnTextWhite}>Pengawas</Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={{ flex: 1 }} />
                      )}

                      {showAwasiBtn ? (
                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: '#dc2626', paddingVertical: 6.5 }]}
                          onPress={() => handleOpenRuangModal(jadwal, 'awasi')}
                        >
                          <Eye size={13} color="#fff" />
                          <Text style={styles.actionBtnTextWhite}>Awasi</Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={{ flex: 1 }} />
                      )}
                    </View>
                  )}

                  {/* Baris 3: Toggle Remedial (Kiri) & Susulan (Kanan) — Panitia/OPS/Kurikulum & Guru Pengampu */}
                  {canToggleRemedialSusulan && (
                    <View style={[styles.actionRow, { marginTop: 4, gap: 5 }]}>
                      <TouchableOpacity
                        disabled={togglingModeKey === `${jadwal.id}:remedial`}
                        onPress={() => handleToggleRemedialSusulan(jadwal, 'remedial')}
                        style={[
                          styles.actionBtn,
                          {
                            paddingVertical: 6.5,
                            backgroundColor: bukaRemedial ? '#d97706' : '#FEF9C3',
                            borderWidth: 1,
                            borderColor: bukaRemedial ? '#b45309' : '#EBD66C',
                            opacity: togglingModeKey === `${jadwal.id}:remedial` ? 0.6 : 1,
                          },
                        ]}
                      >
                        <RotateCcw size={12.5} color={bukaRemedial ? '#ffffff' : '#713F12'} />
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: '800',
                            color: bukaRemedial ? '#ffffff' : '#713F12',
                          }}
                        >
                          {bukaRemedial ? 'Remedial • ON' : 'Remedial'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        disabled={togglingModeKey === `${jadwal.id}:susulan`}
                        onPress={() => handleToggleRemedialSusulan(jadwal, 'susulan')}
                        style={[
                          styles.actionBtn,
                          {
                            paddingVertical: 6.5,
                            backgroundColor: bukaSusulan ? '#e11d48' : '#FDECEC',
                            borderWidth: 1,
                            borderColor: bukaSusulan ? '#be123c' : '#F5B7B1',
                            opacity: togglingModeKey === `${jadwal.id}:susulan` ? 0.6 : 1,
                          },
                        ]}
                      >
                        <Clock size={12.5} color={bukaSusulan ? '#ffffff' : '#7F1D1D'} />
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: '800',
                            color: bukaSusulan ? '#ffffff' : '#7F1D1D',
                          }}
                        >
                          {bukaSusulan ? 'Susulan • ON' : 'Susulan'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}


                  {/* Baris Tombol CRUD: Edit & Hapus (Khusus Operator & Panitia) */}
                  {/* Baris Paling Bawah: Keterangan Jumlah Soal (Kiri, marquee jika panjang) sejajar dengan Edit & Hapus (Kanan) */}
                  <View
                    style={[
                      styles.crudRow,
                      {
                        marginTop: 5,
                        paddingTop: 5,
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 6,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <FileQuestion size={12} color="#7c3aed" />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <MobileMarqueeText
                          text={soalSummaryText}
                          style={{
                            fontSize: 11,
                            fontWeight: '600',
                            color: mapelBanks.length > 0 || jadwal.cbt_bank_soal?.judul ? '#475569' : '#e11d48',
                          }}
                        />
                      </View>
                    </View>

                    {showCrudBtns && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <TouchableOpacity
                          style={[styles.editBtn, { paddingVertical: 4, paddingHorizontal: 8 }]}
                          onPress={() => {
                            setFormData({
                              id: jadwal.id,
                              nama_ujian: jadwal.nama_ujian || '',
                              jenis_ujian: jadwal.jenis_ujian || 'PSTS',
                              tanggal_ujian: jadwal.tanggal_ujian || new Date().toISOString().split('T')[0],
                              hari: jadwal.hari || calculateHari(jadwal.tanggal_ujian),
                              jam_mulai: jadwal.jam_mulai?.substring(0, 5) || '07:30',
                              jam_selesai: jadwal.jam_selesai?.substring(0, 5) || '09:00',
                              durasi_menit: jadwal.durasi_menit || 90,
                              mapel_id: jadwal.mapel_id || '',
                              status: jadwal.status || 'terjadwal',
                              acak_soal: jadwal.acak_soal ?? true,
                              acak_opsi: jadwal.acak_opsi ?? true,
                              wajib_dijawab: jadwal.wajib_dijawab ?? false,
                              mode_berkelanjutan: jadwal.mode_berkelanjutan ?? true,
                            });
                            setIsModalOpen(true);
                          }}
                        >
                          <Edit3 size={12} color="#2563eb" />
                          <Text style={[styles.editBtnText, { fontSize: 11 }]}>Edit</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.deleteBtn, { paddingVertical: 4, paddingHorizontal: 8 }]}
                          onPress={() => handleDeleteJadwal(jadwal.id, jadwal.nama_ujian)}
                        >
                          <Trash2 size={12} color="#dc2626" />
                          <Text style={[styles.deleteBtnText, { fontSize: 11 }]}>Hapus</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>
              );
            })
          )}
          </>
          )}

          {/* Tab 2: Widget Kelengkapan Soal Seluruh Mata Pelajaran Ujian */}
          {activeMainTab === 'kelengkapan' && statusKelengkapanSoalSemua && (
            <View style={styles.statusWidgetContainer}>
              <View style={styles.statusWidgetHeader}>
                <View style={styles.statusWidgetIconBox}>
                  <FileCheck size={20} color="#2a2c87" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.statusWidgetTitle}>Status Kelengkapan Paket Soal CBT</Text>
                  <Text style={styles.statusWidgetSubtitle}>
                    {statusKelengkapanSoalSemua.totalMapel} Mapel Terjadwal (Kelas 7, 8, 9)
                  </Text>
                </View>
              </View>

              <View style={styles.statusPillsRow}>
                <View style={[styles.statusPill, { backgroundColor: '#dcfce7' }]}>
                  <CheckCircle2 size={12} color="#16a34a" />
                  <Text style={[styles.statusPillText, { color: '#16a34a' }]}>
                    {filteredStatusSudahAda.length} Sudah Ada Soal
                  </Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: '#fee2e2' }]}>
                  <AlertCircle size={12} color="#dc2626" />
                  <Text style={[styles.statusPillText, { color: '#dc2626' }]}>
                    {filteredStatusBelumAda.length} Belum Ada Soal
                  </Text>
                </View>
              </View>

              {/* Pencarian Status Kelengkapan Soal (Tanpa Filter Dropdown) */}
              <View style={[styles.searchBar, { marginBottom: 12, backgroundColor: '#f8fafc', borderColor: '#e2e8f0' }]}>
                <Search size={15} color="#64748b" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Cari mata pelajaran, tingkat kelas, atau guru..."
                  placeholderTextColor="#94a3b8"
                  value={searchStatusSoal}
                  onChangeText={setSearchStatusSoal}
                />
                {searchStatusSoal.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchStatusSoal('')}>
                    <X size={15} color="#94a3b8" />
                  </TouchableOpacity>
                )}
              </View>

              {filteredStatusSudahAda.length === 0 && filteredStatusBelumAda.length === 0 && (
                <Text style={{ fontSize: 12, color: '#94a3b8', fontStyle: 'italic', textAlign: 'center', paddingVertical: 12 }}>
                  Tidak ada data mata pelajaran yang sesuai dengan pencarian.
                </Text>
              )}

              {/* List Sudah Ada Soal */}
              {filteredStatusSudahAda.length > 0 && (
                <View style={styles.statusSection}>
                  <Text style={styles.statusSectionTitle}>🟢 Mata Pelajaran & Kelas Siap:</Text>
                  {filteredStatusSudahAda.map((item: any, idx: number) => (
                    <View key={`sudah-${idx}`} style={styles.statusItemCardSuccess}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <View style={styles.badgeGradeSuccess}>
                            <Text style={styles.badgeGradeTextSuccess}>Kelas {item.tingkat}</Text>
                          </View>
                          <Text style={styles.statusItemMapel}>{item.mapelNama}</Text>
                        </View>
                        {item.guruPengampuNama ? (
                          <Text style={styles.statusItemSub}>Pengampu: {item.guruPengampuNama}</Text>
                        ) : null}
                      </View>
                      <View style={styles.statusItemBadgeSuccess}>
                        <Text style={styles.statusItemBadgeTextSuccess}>{item.totalSoal} Soal</Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {/* List Belum Ada Soal */}
              {filteredStatusBelumAda.length > 0 && (
                <View style={styles.statusSection}>
                  <Text style={[styles.statusSectionTitle, { color: '#dc2626' }]}>🔴 Belum Ada Soal:</Text>
                  {filteredStatusBelumAda.map((item: any, idx: number) => (
                    <View key={`belum-${idx}`} style={styles.statusItemCardWarning}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <View style={styles.badgeGradeWarning}>
                            <Text style={styles.badgeGradeTextWarning}>Kelas {item.tingkat}</Text>
                          </View>
                          <Text style={styles.statusItemMapel}>{item.mapelNama}</Text>
                        </View>
                        {item.guruPengampuNama ? (
                          <Text style={styles.statusItemSub}>Pengampu: {item.guruPengampuNama}</Text>
                        ) : null}
                        <Text style={styles.statusItemSubWarning}>
                          {item.bankJudul ? `Paket ada (${item.totalSoal} butir)` : 'Paket soal belum dibuat'}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.statusCreateBtn}
                        onPress={() => router.push({
                          pathname: '/ujian/soal' as any,
                          params: {
                            bankSoalId: item.bankId || '',
                            mapelId: item.mapelId,
                            tingkat: item.tingkat,
                            jenisUjian: item.jenisUjian,
                            jadwalId: item.jadwalId,
                          }
                        })}
                      >
                        <Plus size={12} color="#fff" />
                        <Text style={styles.statusCreateBtnText}>Buat</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Tab 3: Pengelolaan & Pemantauan Kisi-Kisi Ujian Siswa */}
          {activeMainTab === 'kisi_kisi' && (
            <View style={styles.statusWidgetContainer}>
              <View style={styles.statusWidgetHeader}>
                <View style={styles.statusWidgetIconBox}>
                  <ClipboardList size={20} color="#1E257F" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.statusWidgetTitle}>Kisi-Kisi Ujian CBT Siswa</Text>
                  <Text style={styles.statusWidgetSubtitle}>
                    {kisiKisiTabData.terbitCount} Terbit • {kisiKisiTabData.draftCount} Draf • {kisiKisiTabData.belumCount} Belum Dibuat
                  </Text>
                </View>
              </View>

              {/* Chip Filter Status */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {[
                    { key: 'semua' as const, label: `Semua (${kisiKisiTabData.totalCount})` },
                    { key: 'published' as const, label: `Terbit (${kisiKisiTabData.terbitCount})` },
                    { key: 'draft' as const, label: `Draf (${kisiKisiTabData.draftCount})` },
                    { key: 'belum' as const, label: `Belum (${kisiKisiTabData.belumCount})` },
                  ].map((st) => {
                    const active = filterKisiStatus === st.key;
                    return (
                      <TouchableOpacity
                        key={st.key}
                        onPress={() => setFilterKisiStatus(st.key)}
                        style={{
                          paddingHorizontal: 11,
                          paddingVertical: 6,
                          borderRadius: 10,
                          backgroundColor: active ? '#1E257F' : '#f1f5f9',
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: active ? '#ffffff' : '#475569' }}>
                          {st.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              {/* Pencarian Kisi-Kisi */}
              <View style={[styles.searchBar, { marginBottom: 12, backgroundColor: '#f8fafc', borderColor: '#e2e8f0' }]}>
                <Search size={15} color="#64748b" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Cari mapel, tingkat kelas, atau guru..."
                  placeholderTextColor="#94a3b8"
                  value={searchKisiKisi}
                  onChangeText={setSearchKisiKisi}
                />
                {searchKisiKisi ? (
                  <TouchableOpacity onPress={() => setSearchKisiKisi('')}>
                    <X size={15} color="#94a3b8" />
                  </TouchableOpacity>
                ) : null}
              </View>

              {filteredKisiKisiList.length === 0 ? (
                <View style={{ paddingVertical: 28, alignItems: 'center' }}>
                  <Text style={{ fontSize: 12, color: '#64748b', fontWeight: '700' }}>
                    {kisiKisiTabData.totalCount === 0
                      ? 'Belum ada paket soal yang memiliki butir soal.'
                      : 'Tidak ada kisi-kisi yang cocok dengan filter.'}
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {filteredKisiKisiList.map((item: any) => (
                    <View
                      key={item.bankId}
                      style={{
                        backgroundColor: '#ffffff',
                        borderRadius: 14,
                        padding: 12,
                        borderWidth: 1,
                        borderColor: item.kisiStatus === 'published' ? '#a7f3d0' : '#e2e8f0',
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          <View style={{ backgroundColor: '#ECEEFF', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: '#1E257F' }}>Kelas {item.tingkat}</Text>
                          </View>
                          <View style={{ backgroundColor: '#f1f5f9', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569' }}>{item.jenisUjian} • {item.totalSoal} Soal</Text>
                          </View>
                        </View>
                        <View
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 99,
                            backgroundColor:
                              item.kisiStatus === 'published'
                                ? '#dcfce7'
                                : item.kisiStatus === 'draft'
                                ? '#fef3c7'
                                : '#f1f5f9',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '800',
                              color:
                                item.kisiStatus === 'published'
                                  ? '#15803d'
                                  : item.kisiStatus === 'draft'
                                  ? '#b45309'
                                  : '#64748b',
                            }}
                          >
                            {item.kisiStatus === 'published'
                              ? '✓ Terbit'
                              : item.kisiStatus === 'draft'
                              ? 'Draf'
                              : 'Belum Ada'}
                          </Text>
                        </View>
                      </View>

                      <View>
                        <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a' }}>{item.mapelNama}</Text>
                        <Text style={{ fontSize: 11, color: '#64748b', marginTop: 1 }} numberOfLines={1}>
                          {item.bank?.judul || item.bank?.kode_bank}
                          {item.guruPengampuNama ? ` • ${item.guruPengampuNama}` : ''}
                        </Text>
                      </View>

                      {item.isOutdated && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <AlertTriangle size={12} color="#d97706" />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#b45309' }}>
                            Jumlah soal berubah, pertimbangkan perbarui kisi-kisi.
                          </Text>
                        </View>
                      )}

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 }}>
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={() => {
                            setSelectedBankForKisi(item.bank);
                            setIsKisiModalOpen(true);
                          }}
                          style={{
                            flex: 1,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            paddingVertical: 9,
                            borderRadius: 10,
                            backgroundColor: item.kisiStatus === 'belum' ? '#6d28d9' : '#1E257F',
                          }}
                        >
                          {item.kisiStatus === 'belum' ? (
                            <Sparkles size={14} color="#ffffff" />
                          ) : (
                            <ClipboardList size={14} color="#ffffff" />
                          )}
                          <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '800' }}>
                            {item.kisiStatus === 'belum' ? 'Susun Kisi-Kisi AI' : 'Kelola / Edit Kisi-Kisi'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() =>
                            router.push({
                              pathname: '/ujian/soal' as any,
                              params: {
                                bankSoalId: item.bankId,
                                mapelId: item.mapelId,
                                tingkat: item.tingkat,
                                jenisUjian: item.jenisUjian,
                                jadwalId: item.jadwalId || '',
                              },
                            })
                          }
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 9,
                            borderRadius: 10,
                            backgroundColor: '#f1f5f9',
                          }}
                        >
                          <BookOpen size={15} color="#475569" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* ========================================================
          POPUP MODAL PILIH KELAS (Menyesuaikan Tabel Pembelajaran)
      ======================================================== */}
      <Modal visible={isKelasModalOpen} animationType="fade" transparent>
        <View style={styles.modalOverlayCenter}>
          <View style={styles.popupCard}>
            <View style={styles.popupHeader}>
              <View style={styles.popupIconCirclePurple}>
                <School size={20} color="#7c3aed" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.popupTitle}>
                  {targetKelasAction === 'soal' ? 'Pilih Kelas - Paket Soal' : 'Pilih Kelas - Daftar Nilai'}
                </Text>
                <Text style={styles.popupSubtitle}>
                  {activeJadwalItem?.data_mapel?.nama_mapel || activeJadwalItem?.nama_ujian}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsKelasModalOpen(false)}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <View style={styles.popupBody}>
              <Text style={styles.popupLabel}>Pilih Kelas Siswa :</Text>
              {availableKelasForModal.length === 0 ? (
                <View style={styles.emptyKelasNotice}>
                  <Text style={styles.emptyKelasNoticeText}>
                    Belum ada kelas yang terdaftar pada mata pelajaran ini di tabel pembelajaran.
                  </Text>
                </View>
              ) : (
                <View style={styles.pickerWrapper}>
                  <Picker
                    selectedValue={selectedKelasId}
                    onValueChange={(val) => setSelectedKelasId(val)}
                    style={styles.picker}
                    dropdownIconColor="#2a2c87"
                  >
                    {availableKelasForModal.map((k) => (
                      <Picker.Item key={k.id} label={`Kelas ${k.nama_kelas}`} value={String(k.id)} />
                    ))}
                  </Picker>
                </View>
              )}
            </View>

            <View style={styles.popupFooter}>
              <TouchableOpacity
                style={styles.popupCancelBtn}
                onPress={() => setIsKelasModalOpen(false)}
              >
                <Text style={styles.popupCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.popupSubmitBtn,
                  { backgroundColor: '#7c3aed' },
                  availableKelasForModal.length === 0 && { opacity: 0.5 }
                ]}
                disabled={availableKelasForModal.length === 0}
                onPress={handleConfirmKelasModal}
              >
                <Text style={styles.popupSubmitBtnText}>Lanjutkan</Text>
                <ChevronRight size={16} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ========================================================
          POPUP MODAL PILIH RUANGAN (Untuk Awasi, Hadir, Berita Acara)
      ======================================================== */}
      <Modal visible={isRuangModalOpen} animationType="fade" transparent>
        <View style={styles.modalOverlayCenter}>
          <View style={styles.popupCard}>
            <View style={styles.popupHeader}>
              <View style={styles.popupIconCircleRed}>
                <Building size={20} color="#dc2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.popupTitle}>
                  {targetRuangAction === 'awasi'
                    ? 'Pilih Ruang Pengawasan'
                    : targetRuangAction === 'hadir'
                    ? 'Pilih Ruang - Hadir Peserta'
                    : targetRuangAction === 'hadir_pengawas'
                      ? 'Pilih Ruang - Hadir Pengawas'
                      : 'Pilih Ruang - Berita Acara'}
                </Text>
                <Text style={styles.popupSubtitle}>
                  {activeJadwalItem?.data_mapel?.nama_mapel || activeJadwalItem?.nama_ujian}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsRuangModalOpen(false)}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <View style={styles.popupBody}>
              <Text style={styles.popupLabel}>Pilih Ruang Ujian :</Text>
              <View style={styles.pickerWrapper}>
                <Picker
                  selectedValue={selectedRuangId}
                  onValueChange={(val) => setSelectedRuangId(val)}
                  style={styles.picker}
                  dropdownIconColor="#dc2626"
                >
                  {ruangList.map((r) => (
                    <Picker.Item key={r.id} label={r.nama_ruang} value={String(r.id)} />
                  ))}
                </Picker>
              </View>
            </View>

            <View style={styles.popupFooter}>
              <TouchableOpacity
                style={styles.popupCancelBtn}
                onPress={() => setIsRuangModalOpen(false)}
              >
                <Text style={styles.popupCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.popupSubmitBtn, { backgroundColor: '#dc2626' }]}
                onPress={handleConfirmRuangModal}
              >
                <Text style={styles.popupSubmitBtnText}>
                  {targetRuangAction === 'awasi' ? 'Mulai Awasi' : 'Cetak Dokumen'}
                </Text>
                <ChevronRight size={16} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ========================================================
          MODAL PENGATURAN UJIAN CBT
      ======================================================== */}
      <Modal visible={isPengaturanModalOpen} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Settings size={20} color="#2a2c87" />
                <Text style={styles.modalTitle}>Pengaturan Sistem Ujian CBT</Text>
              </View>
              <TouchableOpacity onPress={() => setIsPengaturanModalOpen(false)} style={styles.modalCloseBtn}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Kelompok 1: Timer & Tampilan Pengawasan */}
              <Text style={styles.pengaturanSectionHeader}>Timer & Tampilan Pengawasan</Text>

              {/* Waktu Mulai Fleksibel */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <Clock size={20} color="#0284c7" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Waktu Mulai Fleksibel</Text>
                    <Text style={styles.settingItemDesc}>
                      Izinkan siswa masuk sebelum jam mulai pada hari operasional ujian (pergantian hari 18.00 WIB). Jika mati, pintu masuk terkunci hingga jam mulai.
                    </Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.waktu_mulai_fleksibel}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, waktu_mulai_fleksibel: val })}
                  trackColor={{ false: '#cbd5e1', true: '#1E257F' }}
                />
              </View>

              {/* Waktu Selesai Fleksibel */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <AlertCircle size={20} color="#1E257F" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Waktu Selesai Fleksibel</Text>
                    <Text style={styles.settingItemDesc}>
                      Siswa yang sudah masuk sebelum jam selesai tetap mendapat durasi penuh. Jika mati (default ketat), ujian otomatis selesai serentak tepat pada jam selesai.
                    </Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.waktu_selesai_fleksibel}
                  onValueChange={(val) =>
                    setPengaturanData({ ...pengaturanData, waktu_selesai_fleksibel: val })
                  }
                  trackColor={{ false: '#cbd5e1', true: '#1E257F' }}
                />
              </View>

              {/* Hentikan Timer Ujian */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <RotateCcw size={20} color="#d97706" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Hentikan Timer Ujian</Text>
                    <Text style={styles.settingItemDesc}>Jeda countdown serentak untuk seluruh siswa tanpa keluar ujian</Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.hentikan_timer}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, hentikan_timer: val })}
                  trackColor={{ false: '#cbd5e1', true: '#f59e0b' }}
                />
              </View>

              {/* Tampilkan Kamera */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <Camera size={20} color="#2a2c87" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Aktifkan Kamera AI Proctoring</Text>
                    <Text style={styles.settingItemDesc}>Kamera &amp; deteksi wajah AI aktif di layar siswa (jika dimatikan, kamera benar-benar nonaktif)</Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.tampilkan_kamera}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, tampilkan_kamera: val })}
                  trackColor={{ false: '#cbd5e1', true: '#85c226' }}
                />
              </View>

              {/* Durasi Blokir Otomatis */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>Durasi Blokir Otomatis (Menit Pembekuan) :</Text>
                <View style={styles.pickerWrapper}>
                  <Picker
                    selectedValue={pengaturanData.durasi_blokir_menit}
                    onValueChange={(val) => setPengaturanData({ ...pengaturanData, durasi_blokir_menit: Number(val) })}
                    style={styles.picker}
                  >
                    <Picker.Item label="0 Menit (Hanya Buka Manual Pengawas)" value={0} />
                    <Picker.Item label="1 Menit" value={1} />
                    <Picker.Item label="2 Menit" value={2} />
                    <Picker.Item label="3 Menit" value={3} />
                    <Picker.Item label="5 Menit (Default)" value={5} />
                    <Picker.Item label="10 Menit" value={10} />
                    <Picker.Item label="15 Menit" value={15} />
                    <Picker.Item label="30 Menit" value={30} />
                    {![0, 1, 2, 3, 5, 10, 15, 30].includes(Number(pengaturanData.durasi_blokir_menit)) && (
                      <Picker.Item
                        label={`${pengaturanData.durasi_blokir_menit} Menit (Kustom)`}
                        value={Number(pengaturanData.durasi_blokir_menit)}
                      />
                    )}
                  </Picker>
                </View>
              </View>

              {/* Kelompok 1B: Jenis Soal Aktif & Batas Kata Jawaban */}
              <Text style={styles.pengaturanSectionHeader}>Jenis Soal Aktif &amp; Batas Kata Jawaban</Text>

              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <CheckCircle2 size={20} color="#1E257F" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Pilihan Ganda (PG)</Text>
                    <Text style={styles.settingItemDesc}>Izinkan penyusunan &amp; pelaksanaan soal Pilihan Ganda</Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.izinkan_soal_pg}
                  onValueChange={(val) => handleToggleJenisSoalSetting('izinkan_soal_pg', val)}
                  trackColor={{ false: '#cbd5e1', true: '#1E257F' }}
                />
              </View>

              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <FileText size={20} color="#d97706" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Jawaban Singkat</Text>
                    <Text style={styles.settingItemDesc}>
                      Otomatis dibatasi maksimal {liveSoalPolicy.maxIsianWords} kata per jawaban/alternatif
                    </Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.izinkan_soal_isian}
                  onValueChange={(val) => handleToggleJenisSoalSetting('izinkan_soal_isian', val)}
                  trackColor={{ false: '#cbd5e1', true: '#1E257F' }}
                />
              </View>

              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <BookOpen size={20} color="#7c3aed" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Esai / Uraian</Text>
                    <Text style={styles.settingItemDesc}>
                      {liveSoalPolicy.isEsaiMinRelaxed
                        ? 'Keringanan otomatis: minimal 1 kata (Jawaban Singkat sedang nonaktif)'
                        : `Wajib minimal ${liveSoalPolicy.minEsaiWords} kata uraian agar bukan sekadar jawaban singkat`}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.izinkan_soal_esai}
                  onValueChange={(val) => handleToggleJenisSoalSetting('izinkan_soal_esai', val)}
                  trackColor={{ false: '#cbd5e1', true: '#1E257F' }}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Minimal Kata Jawaban Esai (Pemisah Singkat vs Esai) :</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <TextInput
                    style={{
                      width: 84,
                      height: 42,
                      borderWidth: 1,
                      borderColor: '#cbd5e1',
                      borderRadius: 10,
                      backgroundColor: '#ffffff',
                      textAlign: 'center',
                      fontSize: 14,
                      fontWeight: '700',
                      color: '#1e293b',
                    }}
                    keyboardType="number-pad"
                    value={String(pengaturanData.minimal_kata_esai ?? 5)}
                    onChangeText={(txt) => {
                      const clean = txt.replace(/[^0-9]/g, '');
                      setPengaturanData({
                        ...pengaturanData,
                        minimal_kata_esai: clean === '' ? ('' as any) : Number(clean),
                      });
                    }}
                    placeholder="5"
                    maxLength={2}
                  />
                  <Text style={{ flex: 1, fontSize: 11.5, color: '#475569', lineHeight: 16 }}>
                    {liveSoalPolicy.isEsaiMinRelaxed
                      ? 'Keringanan aktif: Esai min. 1 kata karena Jawaban Singkat dimatikan.'
                      : `Jawaban Singkat: maks. ${liveSoalPolicy.maxIsianWords} kata • Esai: min. ${liveSoalPolicy.minEsaiWords} kata`}
                  </Text>
                </View>
              </View>

              {/* Kelompok 2: Detektor Pelanggaran & Pemblokiran */}
              <Text style={styles.pengaturanSectionHeader}>Detektor Pelanggaran & Pemblokiran</Text>

              {/* Blokir Menengok */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <ShieldAlert size={20} color="#dc2626" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Menoleh / Posisi Wajah Tidak Sesuai</Text>
                    <Text style={styles.settingItemDesc}>Pemicu blokir jika menoleh (&gt; 35°), wajah tidak terdeteksi, atau terdeteksi lebih dari 1 wajah secara berulang</Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.blokir_menengok}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, blokir_menengok: val })}
                  trackColor={{ false: '#cbd5e1', true: '#dc2626' }}
                />
              </View>

              {/* Blokir Tekan Tombol */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <AlertCircle size={20} color="#ea580c" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Tekan Tombol Luar / Navigasi</Text>
                    <Text style={styles.settingItemDesc}>
                      Blokir tombol Back &amp; notifikasi (Mobile) serta klik kanan/pintasan keyboard (Web Ketat Penuh)
                    </Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.blokir_tekan_tombol}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, blokir_tekan_tombol: val })}
                  trackColor={{ false: '#cbd5e1', true: '#dc2626' }}
                />
              </View>

              {/* Blokir Keluar Browser / Aplikasi */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <Layers size={20} color="#dc2626" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Membuka Tab Lain / Keluar Aplikasi</Text>
                    <Text style={styles.settingItemDesc}>Blokir saat kehilangan fokus layar, Home, Recent Apps, atau pindah tab</Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.blokir_keluar_browser}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, blokir_keluar_browser: val })}
                  trackColor={{ false: '#cbd5e1', true: '#dc2626' }}
                />
              </View>

              {/* Keyboard Aman Aplikasi (Anti-Terjemahan Global) */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <ShieldAlert size={20} color="#1E257F" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Keyboard Aman Aplikasi (Anti-Terjemahan)</Text>
                    <Text style={styles.settingItemDesc}>
                      Ganti keyboard HP (Gboard/Samsung Translate) dengan keyboard internal aplikasi untuk semua ujian. Guru juga dapat mengaktifkannya khusus per Paket Soal.
                    </Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.gunakan_keyboard_aman}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, gunakan_keyboard_aman: val })}
                  trackColor={{ false: '#cbd5e1', true: '#1E257F' }}
                />
              </View>

              {/* Kelompok 3: Pengaturan Hasil & Tombol Selesai */}
              <Text style={styles.pengaturanSectionHeader}>Pengaturan Hasil & Tombol Selesai</Text>

              {/* Tampilkan Hasil */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <Award size={20} color="#16a34a" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Tampilkan Hasil</Text>
                    <Text style={styles.settingItemDesc}>Nilai langsung muncul usai submit &amp; di halaman jadwal siswa</Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.tampilkan_hasil}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, tampilkan_hasil: val })}
                  trackColor={{ false: '#cbd5e1', true: '#85c226' }}
                />
              </View>

              {/* Tampilkan Ranking */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <Award size={20} color="#ca8a04" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Tampilkan Ranking</Text>
                    <Text style={styles.settingItemDesc}>Peringkat rombel &amp; angkatan terlihat oleh siswa</Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.tampilkan_ranking}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, tampilkan_ranking: val })}
                  trackColor={{ false: '#cbd5e1', true: '#85c226' }}
                />
              </View>

              {/* Tampilkan Kesalahan */}
              <View style={styles.settingItemRow}>
                <View style={styles.settingItemLeft}>
                  <Eye size={20} color="#2a2c87" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingItemTitle}>Tampilkan Kesalahan</Text>
                    <Text style={styles.settingItemDesc}>Nomor butir salah &amp; rincian koreksi diperlihatkan ke siswa</Text>
                  </View>
                </View>
                <Switch
                  value={pengaturanData.tampilkan_kesalahan}
                  onValueChange={(val) => setPengaturanData({ ...pengaturanData, tampilkan_kesalahan: val })}
                  trackColor={{ false: '#cbd5e1', true: '#85c226' }}
                />
              </View>

              {/* Kemunculan Tombol Selesai (Menit Terakhir) */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>Kemunculan Tombol &quot;Selesai&quot; (Menit Terakhir) :</Text>
                <View style={styles.pickerWrapper}>
                  <Picker
                    selectedValue={pengaturanData.tampilkan_tombol_selesai_menit}
                    onValueChange={(val) =>
                      setPengaturanData({ ...pengaturanData, tampilkan_tombol_selesai_menit: Number(val) })
                    }
                    style={styles.picker}
                  >
                    <Picker.Item label="Langsung Aktif (0 Menit)" value={0} />
                    <Picker.Item label="5 Menit Terakhir" value={5} />
                    <Picker.Item label="10 Menit Terakhir" value={10} />
                    <Picker.Item label="15 Menit Terakhir (Default)" value={15} />
                    <Picker.Item label="20 Menit Terakhir" value={20} />
                    <Picker.Item label="30 Menit Terakhir" value={30} />
                    <Picker.Item label="45 Menit Terakhir" value={45} />
                    <Picker.Item label="60 Menit Terakhir" value={60} />
                    {![0, 5, 10, 15, 20, 30, 45, 60].includes(Number(pengaturanData.tampilkan_tombol_selesai_menit)) && (
                      <Picker.Item
                        label={`${pengaturanData.tampilkan_tombol_selesai_menit} Menit Terakhir (Kustom)`}
                        value={Number(pengaturanData.tampilkan_tombol_selesai_menit)}
                      />
                    )}
                  </Picker>
                </View>
              </View>
            </ScrollView>

            {/* Modal Footer */}
            <View style={[
              styles.modalFooter,
              { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 36 : 24) + 12 }
            ]}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsPengaturanModalOpen(false)}
                disabled={savingPengaturan}
              >
                <Text style={styles.modalCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSavePengaturan}
                disabled={savingPengaturan}
              >
                {savingPengaturan ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Check size={16} color="#fff" />
                    <Text style={styles.modalSubmitText}>Simpan Pengaturan</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ========================================================
          MODAL PENGATURAN RUANG PESERTA (Default, Acak, Custom)
      ======================================================== */}
      <Modal visible={isRuangPesertaModalOpen} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContainer, { maxHeight: '92%' }]}>
            {/* Header Modal */}
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: '#e0f2fe', alignItems: 'center', justifyContent: 'center' }}>
                  <Building size={18} color="#0284c7" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>Pengaturan Ruang Peserta</Text>
                  <Text style={{ fontSize: 11.5, color: '#64748b', marginTop: 1 }} numberOfLines={1}>
                    {applyToAllJadwal
                      ? `Semua Jadwal Ujian CBT (${jadwalList.length} Jadwal)`
                      : (targetJadwalForRuang?.data_mapel?.nama_mapel || targetJadwalForRuang?.nama_ujian || 'Ujian CBT')}
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setIsRuangPesertaModalOpen(false)} style={styles.modalCloseBtn}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            {loadingRuangPeserta ? (
              <View style={{ padding: 40, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator size="large" color="#2a2c87" />
                <Text style={{ marginTop: 12, fontSize: 13, color: '#64748b' }}>Memuat data peserta & ruangan...</Text>
              </View>
            ) : (
              <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                {/* Checklist Kelas Peserta Ujian */}
                <View
                  style={{
                    backgroundColor: '#EEF2FF',
                    borderWidth: 1,
                    borderColor: '#C7D2FE',
                    borderRadius: 12,
                    padding: 10,
                    marginBottom: 12,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#1E257F' }}>
                        Kelas Peserta Ujian ({selectedExamKelasNames.length}/{availableExamKelasNames.length} Kelas • {eligibleSiswaPesertaList.length} Siswa)
                      </Text>
                      <Text style={{ fontSize: 10.5, color: '#475569', marginTop: 1 }}>
                        Kelas yang tidak diceklis tidak termasuk peserta ujian.
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() =>
                        handleToggleAllExamKelas(selectedExamKelasNames.length < availableExamKelasNames.length)
                      }
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#1E257F' }}>
                        {selectedExamKelasNames.length < availableExamKelasNames.length ? 'Pilih Semua' : 'Kosongkan'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {availableExamKelasNames.map((kName) => {
                      const checked = selectedExamKelasNames.includes(kName);
                      const kCount = siswaPesertaList.filter((s: any) => s.kelas === kName).length;
                      return (
                        <TouchableOpacity
                          key={kName}
                          onPress={() => handleToggleExamKelas(kName)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 8,
                            borderWidth: 1,
                            backgroundColor: checked ? '#1E257F' : '#fff',
                            borderColor: checked ? '#1E257F' : '#cbd5e1',
                          }}
                        >
                          {checked ? (
                            <CheckSquare size={13} color="#fff" />
                          ) : (
                            <Square size={13} color="#94a3b8" />
                          )}
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: checked ? '#fff' : '#475569' }}>
                            {kName} ({kCount})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Mode Selector Tabs */}
                <View style={styles.modeTabsRow}>
                  <TouchableOpacity
                    style={[styles.modeTabBtn, modeRuang === 'default' && styles.modeTabBtnActive]}
                    onPress={() => {
                      setModeRuang('default');
                      handleResetToDefault();
                    }}
                  >
                    <School size={14} color={modeRuang === 'default' ? '#fff' : '#475569'} />
                    <Text style={[styles.modeTabBtnText, modeRuang === 'default' && styles.modeTabBtnTextActive]}>
                      Default (Kelas)
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.modeTabBtn, modeRuang === 'acak' && styles.modeTabBtnActive]}
                    onPress={() => setModeRuang('acak')}
                  >
                    <Shuffle size={14} color={modeRuang === 'acak' ? '#fff' : '#475569'} />
                    <Text style={[styles.modeTabBtnText, modeRuang === 'acak' && styles.modeTabBtnTextActive]}>
                      Acak Ruangan
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.modeTabBtn, modeRuang === 'custom' && styles.modeTabBtnActive]}
                    onPress={() => setModeRuang('custom')}
                  >
                    <Users size={14} color={modeRuang === 'custom' ? '#fff' : '#475569'} />
                    <Text style={[styles.modeTabBtnText, modeRuang === 'custom' && styles.modeTabBtnTextActive]}>
                      Custom
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* 1. Mode Default: Info Card & Breakdown */}
                {modeRuang === 'default' && (
                  <View style={{ marginTop: 14 }}>
                    <View style={styles.infoBoxBlue}>
                      <Text style={styles.infoBoxBlueTitle}>Mode Default (Sesuai Kelas Siswa)</Text>
                      <Text style={styles.infoBoxBlueDesc}>
                        Siswa secara otomatis ditempatkan di ruang ujian yang sesuai dengan kelas aslinya (bukan ruang kantor).
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, marginBottom: 8 }}>
                      <Text style={[styles.inputLabel, { marginBottom: 0 }]}>Ringkasan Pembagian Ruang Kelas :</Text>
                      <TouchableOpacity
                        style={styles.btnResetDefault}
                        onPress={() => {
                          handleResetToDefault();
                          Alert.alert('Berhasil', 'Alokasi ruang seluruh siswa telah dikembalikan ke ruang kelas masing-masing.');
                        }}
                      >
                        <RotateCcw size={12} color="#2a2c87" />
                        <Text style={styles.btnResetDefaultText}>Terapkan Ulang</Text>
                      </TouchableOpacity>
                    </View>

                    {kelasList
                      .filter(k => selectedExamKelasNames.includes(k.nama_kelas))
                      .map(k => {
                      const count = eligibleSiswaPesertaList.filter(s => (s.kelas || '').toLowerCase() === (k.nama_kelas || '').toLowerCase()).length;
                      const dummySiswa = { kelas: k.nama_kelas };
                      const defaultRuangId = getRuangDefaultForSiswa(dummySiswa, kelasList, ruangList);
                      const r = ruangList.find(ru => String(ru.id) === String(defaultRuangId));
                      return (
                        <View key={k.id} style={styles.roomSummaryRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 13, fontWeight: '700', color: '#1e293b' }}>Kelas {k.nama_kelas}</Text>
                            <Text style={{ fontSize: 11, color: '#64748b' }}>{count} Siswa Terdaftar</Text>
                          </View>
                          <View style={{ backgroundColor: '#eff6ff', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: '#bfdbfe' }}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#2a2c87' }}>{r?.nama_ruang || 'Lab CBT'}</Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* 2. Mode Acak: Checkboxes Ruangan & Tombol Acak */}
                {modeRuang === 'acak' && (
                  <View style={{ marginTop: 14 }}>
                    <View style={styles.infoBoxBlue}>
                      <Text style={styles.infoBoxBlueTitle}>Mode Acak Ruangan (Distribusi Merata)</Text>
                      <Text style={styles.infoBoxBlueDesc}>
                        Pilih ruangan yang digunakan ujian, lalu klik tombol "Acak Ruangan Sekarang" untuk mendistribusikan seluruh siswa secara acak.
                      </Text>
                    </View>

                    <Text style={[styles.inputLabel, { marginTop: 14 }]}>Pilih Ruangan yang Aktif / Digunakan :</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                      {ruangList.map(r => {
                        const isChecked = selectedActiveRuangIds.includes(String(r.id));
                        return (
                          <TouchableOpacity
                            key={r.id}
                            style={[styles.ruangCheckChip, isChecked && styles.ruangCheckChipActive]}
                            onPress={() => {
                              if (isChecked) {
                                setSelectedActiveRuangIds(prev => prev.filter(id => id !== String(r.id)));
                              } else {
                                setSelectedActiveRuangIds(prev => [...prev, String(r.id)]);
                              }
                            }}
                          >
                            {isChecked ? <CheckSquare size={14} color="#fff" /> : <Square size={14} color="#64748b" />}
                            <Text style={[styles.ruangCheckChipText, isChecked && styles.ruangCheckChipTextActive]}>
                              {r.nama_ruang}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <TouchableOpacity
                      style={styles.acakActionBtn}
                      onPress={handleAcakRuangan}
                    >
                      <Shuffle size={16} color="#fff" />
                      <Text style={styles.acakActionBtnText}>Acak Ruangan Sekarang</Text>
                    </TouchableOpacity>

                    {/* Ringkasan Hasil Acak */}
                    <Text style={[styles.inputLabel, { marginTop: 16 }]}>Hasil Alokasi per Ruangan :</Text>
                    {ruangList.filter(r => selectedActiveRuangIds.includes(String(r.id))).map(r => {
                      const count = Object.values(alokasiRuangMap).filter(rId => String(rId) === String(r.id)).length;
                      return (
                        <View key={r.id} style={styles.roomSummaryRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 13, fontWeight: '700', color: '#1e293b' }}>{r.nama_ruang}</Text>
                            <Text style={{ fontSize: 11, color: '#64748b' }}>Ruang Ujian</Text>
                          </View>
                          <View style={{ backgroundColor: '#ecfdf5', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: '#a7f3d0' }}>
                            <Text style={{ fontSize: 12, fontWeight: '800', color: '#047857' }}>{count} Siswa</Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* 3. Mode Custom: Konsep Ceklis Ruang Ngaji */}
                {modeRuang === 'custom' && (() => {
                  const filteredSiswa = eligibleSiswaPesertaList.filter(s => {
                    const matchKls = filterKelasRuang === 'Semua' || (s.kelas || '').toLowerCase() === filterKelasRuang.toLowerCase();
                    const matchQuery = !searchSiswaRuang || (s.nama || '').toLowerCase().includes(searchSiswaRuang.toLowerCase()) || (s.nisn || '').includes(searchSiswaRuang);
                    return matchKls && matchQuery;
                  });

                  const activeRoom = ruangList.find(r => String(r.id) === String(customTargetRuangId));
                  const activeRoomCount = Object.values(alokasiRuangMap).filter(rId => String(rId) === String(customTargetRuangId)).length;
                  const allFilteredChecked = filteredSiswa.length > 0 && filteredSiswa.every(s => alokasiRuangMap[String(s.id)] === customTargetRuangId);

                  const toggleCheckAll = () => {
                    if (!customTargetRuangId) {
                      Alert.alert('Peringatan', 'Silakan pilih Ruangan Target terlebih dahulu di bagian atas.');
                      return;
                    }
                    setAlokasiRuangMap(prev => {
                      const next = { ...prev };
                      if (allFilteredChecked) {
                        filteredSiswa.forEach(s => {
                          if (next[String(s.id)] === customTargetRuangId) {
                            delete next[String(s.id)];
                          }
                        });
                      } else {
                        filteredSiswa.forEach(s => {
                          next[String(s.id)] = customTargetRuangId;
                        });
                      }
                      return next;
                    });
                  };

                  return (
                    <View style={{ marginTop: 14 }}>
                      <View style={styles.infoBoxBlue}>
                        <Text style={styles.infoBoxBlueTitle}>Mode Custom (Ceklis Peserta per Ruangan)</Text>
                        <Text style={styles.infoBoxBlueDesc}>
                          Pilih Ruangan Target di bawah, lalu centang siswa untuk menempatkannya ke ruangan tersebut secara instan.
                        </Text>
                      </View>

                      {/* 1. Pilih Ruangan Target (Horizontal Scroll Chips) */}
                      <Text style={[styles.inputLabel, { marginTop: 14 }]}>Pilih Ruangan Target :</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          {ruangList.map(r => {
                            const isSelected = String(r.id) === String(customTargetRuangId);
                            const count = Object.values(alokasiRuangMap).filter(rId => String(rId) === String(r.id)).length;
                            return (
                              <TouchableOpacity
                                key={r.id}
                                style={[styles.customTargetChip, isSelected && styles.customTargetChipActive]}
                                onPress={() => setCustomTargetRuangId(String(r.id))}
                              >
                                <School size={13} color={isSelected ? '#fff' : '#2a2c87'} />
                                <Text style={[styles.customTargetChipText, isSelected && styles.customTargetChipTextActive]}>
                                  {r.nama_ruang}
                                </Text>
                                <View style={[styles.customTargetCounter, isSelected && styles.customTargetCounterActive]}>
                                  <Text style={[styles.customTargetCounterText, isSelected && styles.customTargetCounterTextActive]}>
                                    {count}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </ScrollView>

                      {/* 2. Banner Ruangan Terpilih */}
                      {activeRoom && (
                        <View style={styles.activeRoomBanner}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.activeRoomBannerLabel}>Ruangan Target Aktif :</Text>
                            <Text style={styles.activeRoomBannerName}>{activeRoom.nama_ruang}</Text>
                          </View>
                          <View style={styles.activeRoomBadge}>
                            <Users size={12} color="#047857" />
                            <Text style={styles.activeRoomBadgeText}>{activeRoomCount} Peserta Terpilih</Text>
                          </View>
                        </View>
                      )}

                      {/* 3. Search & Filter Bar */}
                      <View style={{ marginTop: 10, marginBottom: 8 }}>
                        <TextInput
                          style={[styles.searchInput, { backgroundColor: '#fff', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 12 }]}
                          placeholder="Cari nama siswa atau NISN..."
                          placeholderTextColor="#9ca3af"
                          value={searchSiswaRuang}
                          onChangeText={setSearchSiswaRuang}
                        />
                      </View>

                      {/* Filter Tab Kelas */}
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {['Semua', ...kelasList.map(k => k.nama_kelas)].map(kls => {
                            const isActive = filterKelasRuang === kls;
                            return (
                              <TouchableOpacity
                                key={kls}
                                style={[styles.filterChipSm, isActive && styles.filterChipSmActive]}
                                onPress={() => setFilterKelasRuang(kls)}
                              >
                                <Text style={[styles.filterChipSmText, isActive && styles.filterChipSmTextActive]}>
                                  {kls === 'Semua' ? 'Semua Kelas' : `Kelas ${kls}`}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </ScrollView>

                      {/* Tombol Centang Semua Filtered */}
                      <View style={styles.actionCheckAllRow}>
                        <TouchableOpacity
                          style={[styles.btnCheckAll, allFilteredChecked && styles.btnCheckAllActive]}
                          onPress={toggleCheckAll}
                        >
                          {allFilteredChecked ? (
                            <CheckSquare size={16} color="#2a2c87" />
                          ) : (
                            <Square size={16} color="#64748b" />
                          )}
                          <Text style={[styles.btnCheckAllText, allFilteredChecked && styles.btnCheckAllTextActive]}>
                            {allFilteredChecked ? 'Batal Semua (Filtered)' : `Centang Semua (${filteredSiswa.length})`}
                          </Text>
                        </TouchableOpacity>
                        <Text style={{ fontSize: 11, color: '#64748b' }}>
                          {filteredSiswa.filter(s => alokasiRuangMap[String(s.id)] === customTargetRuangId).length} dari {filteredSiswa.length} dicentang
                        </Text>
                      </View>

                      {/* 4. Daftar Siswa Menggunakan Ceklis */}
                      <View style={{ gap: 8, marginBottom: 16 }}>
                        {filteredSiswa.length === 0 ? (
                          <View style={{ padding: 20, alignItems: 'center' }}>
                            <Text style={{ fontSize: 12, color: '#9ca3af' }}>Tidak ada siswa ditemukan.</Text>
                          </View>
                        ) : (
                          filteredSiswa.map(s => {
                            const isChecked = alokasiRuangMap[String(s.id)] === customTargetRuangId;
                            const curRuangId = alokasiRuangMap[String(s.id)];
                            const curRuang = ruangList.find(r => String(r.id) === String(curRuangId));

                            return (
                              <TouchableOpacity
                                key={s.id}
                                style={[styles.customCheckItem, isChecked && styles.customCheckItemActive]}
                                onPress={() => {
                                  if (!customTargetRuangId) {
                                    Alert.alert('Peringatan', 'Silakan pilih Ruangan Target terlebih dahulu di bagian atas.');
                                    return;
                                  }
                                  setAlokasiRuangMap(prev => {
                                    const next = { ...prev };
                                    if (next[String(s.id)] === customTargetRuangId) {
                                      delete next[String(s.id)];
                                    } else {
                                      next[String(s.id)] = customTargetRuangId;
                                    }
                                    return next;
                                  });
                                }}
                              >
                                <View style={{ marginRight: 10 }}>
                                  {isChecked ? (
                                    <CheckSquare size={20} color="#10b981" />
                                  ) : (
                                    <Square size={20} color="#94a3b8" />
                                  )}
                                </View>
                                <View style={{ flex: 1, marginRight: 8 }}>
                                  <Text style={[styles.customCheckItemName, isChecked && { color: '#065f46' }]}>
                                    {s.nama}
                                  </Text>
                                  <Text style={styles.customCheckItemSub}>
                                    Kelas {s.kelas || '-'} • NISN: {s.nisn || '-'}
                                  </Text>
                                </View>
                                <View>
                                  {isChecked ? (
                                    <View style={styles.badgeRuangIni}>
                                      <Text style={styles.badgeRuangIniText}>✓ Ruang Ini</Text>
                                    </View>
                                  ) : curRuang ? (
                                    <View style={styles.badgeRuangLain}>
                                      <Text style={styles.badgeRuangLainText}>{curRuang.nama_ruang}</Text>
                                    </View>
                                  ) : (
                                    <View style={styles.badgeRuangNone}>
                                      <Text style={styles.badgeRuangNoneText}>Belum Diatur</Text>
                                    </View>
                                  )}
                                </View>
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </View>
                    </View>
                  );
                })()}
              </ScrollView>
            )}

            {/* Opsi Terapkan ke Semua Jadwal */}
            <TouchableOpacity
              onPress={() => setApplyToAllJadwal(!applyToAllJadwal)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: '#eff6ff',
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderTopWidth: 1,
                borderTopColor: '#dbeafe',
              }}
            >
              {applyToAllJadwal ? (
                <CheckSquare size={18} color="#2563eb" />
              ) : (
                <Square size={18} color="#64748b" />
              )}
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#1e40af', flex: 1 }}>
                Terapkan ke Semua Jadwal CBT ({jadwalList.length} jadwal)
              </Text>
            </TouchableOpacity>

            {/* Tombol Cetak Denah Duduk (1c) & Kartu Meja (1d) — Per Ruangan via Pop-up */}
            <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8 }}>
              <TouchableOpacity
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  backgroundColor: '#059669',
                  paddingVertical: 10,
                  borderRadius: 12,
                }}
                onPress={() => handleOpenPrintRoomPicker('denah')}
                disabled={loadingRuangPeserta}
              >
                <Printer size={14} color="#fff" />
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>Cetak Denah</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  backgroundColor: '#d97706',
                  paddingVertical: 10,
                  borderRadius: 12,
                }}
                onPress={() => handleOpenPrintRoomPicker('kartu')}
                disabled={loadingRuangPeserta}
              >
                <Printer size={14} color="#fff" />
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>Kartu Meja</Text>
              </TouchableOpacity>
            </View>

            {/* Modal Footer */}
            <View style={[
              styles.modalFooter,
              { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 36 : 24) + 12 }
            ]}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsRuangPesertaModalOpen(false)}
                disabled={savingRuangPeserta}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, savingRuangPeserta && { opacity: 0.6 }]}
                onPress={handleSavePengaturanRuang}
                disabled={savingRuangPeserta}
              >
                {savingRuangPeserta ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Check size={16} color="#fff" />
                )}
                <Text style={styles.modalSubmitBtnText}>Simpan Ruang</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* In-Modal Overlay Filter Ruangan untuk Cetak Denah / Kartu Meja (Per Ruang agar ringan) */}
          {printRoomPickerDocType && (
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: 'rgba(15, 23, 42, 0.6)',
                  justifyContent: 'center',
                  alignItems: 'center',
                  padding: 18,
                  zIndex: 50,
                },
              ]}
            >
              <View
                style={{
                  width: '100%',
                  maxWidth: 400,
                  maxHeight: '78%',
                  backgroundColor: '#ffffff',
                  borderRadius: 18,
                  overflow: 'hidden',
                  elevation: 12,
                }}
              >
                <View
                  style={{
                    backgroundColor: printRoomPickerDocType === 'denah' ? '#047857' : '#d97706',
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: '#ffffff' }}>
                      {printRoomPickerDocType === 'denah'
                        ? 'Pilih Ruangan — Cetak Denah'
                        : 'Pilih Ruangan — Kartu Meja'}
                    </Text>
                    <Text style={{ fontSize: 11, color: 'rgba(255,255,255,0.88)', marginTop: 2 }}>
                      Cetak per ruangan agar lebih ringan dan cepat diproses.
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setPrintRoomPickerDocType(null)}
                    style={{ padding: 6, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.16)' }}
                  >
                    <X size={18} color="#ffffff" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ padding: 14 }} contentContainerStyle={{ gap: 10 }}>
                  {printRoomPickerRooms.map((room: any) => {
                    const isPrintingThis = printingRoomId === String(room.ruangId);
                    return (
                      <View
                        key={String(room.ruangId)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: 12,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: '#e2e8f0',
                          backgroundColor: '#f8fafc',
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13, fontWeight: '800', color: '#0f172a' }} numberOfLines={1}>
                            {room.ruangNama}
                          </Text>
                          <Text style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                            {room.seats.length} Peserta dialokasikan
                          </Text>
                        </View>
                        <TouchableOpacity
                          disabled={Boolean(printingRoomId)}
                          onPress={() => handlePrintRuangDocument(printRoomPickerDocType, room.ruangId)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 14,
                            paddingVertical: 9,
                            borderRadius: 10,
                            backgroundColor: printRoomPickerDocType === 'denah' ? '#059669' : '#d97706',
                            opacity: printingRoomId ? 0.6 : 1,
                          }}
                        >
                          {isPrintingThis ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                          ) : (
                            <Printer size={13} color="#ffffff" />
                          )}
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#ffffff' }}>
                            {isPrintingThis ? 'Proses...' : 'Cetak'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </ScrollView>

                <View
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    borderTopWidth: 1,
                    borderTopColor: '#e2e8f0',
                    backgroundColor: '#f8fafc',
                    alignItems: 'flex-end',
                  }}
                >
                  <TouchableOpacity
                    onPress={() => setPrintRoomPickerDocType(null)}
                    style={{
                      paddingHorizontal: 16,
                      paddingVertical: 8,
                      borderRadius: 10,
                      backgroundColor: '#e2e8f0',
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>Tutup</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* ========================================================
          MODAL TAMBAH / EDIT JADWAL CBT (Disimplifikasi)
      ======================================================== */}
      <Modal visible={isModalOpen} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Calendar size={20} color="#2a2c87" />
                <Text style={styles.modalTitle}>
                  {formData.id ? 'Edit Jadwal Ujian CBT' : 'Buat Jadwal Ujian CBT Baru'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsModalOpen(false)} style={styles.modalCloseBtn}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Nama Sesi Ujian */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>Nama Sesi Ujian *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="Misal: PSTS Ganjil - Bahasa Indonesia"
                  value={formData.nama_ujian}
                  onChangeText={(val) => setFormData({ ...formData, nama_ujian: val })}
                />
              </View>

              {/* Jenis Ujian Dropdown */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>Jenis Ujian *</Text>
                <View style={styles.pickerWrapper}>
                  <Picker
                    selectedValue={formData.jenis_ujian}
                    onValueChange={(val) => setFormData({ ...formData, jenis_ujian: val })}
                    style={styles.picker}
                    dropdownIconColor="#2a2c87"
                  >
                    <Picker.Item label="PSTS (Penilaian Sumatif Tengah Semester)" value="PSTS" />
                    <Picker.Item label="PSAS (Penilaian Sumatif Akhir Semester)" value="PSAS" />
                    <Picker.Item label="PSAT (Penilaian Sumatif Akhir Tahun)" value="PSAT" />
                    <Picker.Item label="PSAJ (Penilaian Sumatif Akhir Jenjang)" value="PSAJ" />
                    <Picker.Item label="Tugas / Penilaian Harian" value="Tugas" />
                  </Picker>
                </View>
              </View>

              {/* Tanggal & Hari Pelaksanaan (Menggunakan Date Picker) */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>Tanggal & Hari Pelaksanaan *</Text>
                <TouchableOpacity
                  style={styles.datePickerBtn}
                  onPress={() => setShowDatePicker(true)}
                >
                  <View style={styles.dateIconWrapper}>
                    <CalendarDays size={20} color="#2a2c87" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.datePickerText}>{formatDateIndo(formData.tanggal_ujian)}</Text>
                    <Text style={styles.datePickerSubtext}>
                      Hari: <Text style={styles.datePickerHariHighlight}>{calculateHari(formData.tanggal_ujian)}</Text>
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>

              {/* Waktu Pelaksanaan (Menggunakan Time Picker) */}
              <View style={styles.formRow}>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.label}>Jam Mulai *</Text>
                  <TouchableOpacity
                    style={styles.timePickerButton}
                    onPress={() => openTimePicker('jam_mulai')}
                  >
                    <Clock size={16} color="#2a2c87" />
                    <Text style={styles.timePickerButtonText}>{formData.jam_mulai || '07:30'} WIB</Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.label}>Jam Selesai *</Text>
                  <TouchableOpacity
                    style={styles.timePickerButton}
                    onPress={() => openTimePicker('jam_selesai')}
                  >
                    <Clock size={16} color="#2a2c87" />
                    <Text style={styles.timePickerButtonText}>{formData.jam_selesai || '09:00'} WIB</Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.formGroup, { flex: 0.85 }]}>
                  <Text style={styles.label}>Durasi</Text>
                  <View style={styles.durasiBox}>
                    <Text style={styles.durasiBoxText}>{formData.durasi_menit} Mnt</Text>
                  </View>
                </View>
              </View>

              {/* Mata Pelajaran Dropdown */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>Mata Pelajaran *</Text>
                <View style={styles.pickerWrapper}>
                  <Picker
                    selectedValue={formData.mapel_id}
                    onValueChange={(val) => setFormData({ ...formData, mapel_id: val })}
                    style={styles.picker}
                    dropdownIconColor="#2a2c87"
                  >
                    <Picker.Item label="-- Pilih Mata Pelajaran --" value="" />
                    {mapelList.map((m) => (
                      <Picker.Item key={m.id} label={m.nama_mapel} value={m.id} />
                    ))}
                  </Picker>
                </View>
              </View>
            </ScrollView>

            {/* Modal Actions */}
            <View style={[
              styles.modalFooter,
              { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 36 : 24) + 12 }
            ]}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsModalOpen(false)}
                disabled={saving}
              >
                <Text style={styles.modalCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSaveJadwal}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Check size={16} color="#fff" />
                    <Text style={styles.modalSubmitText}>
                      {formData.id ? 'Simpan Perubahan' : 'Buat Jadwal'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Date & Time Picker Dialogs */}
        {showDatePicker && (
          <DateTimePicker
            value={new Date(formData.tanggal_ujian || new Date())}
            mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={handleDateChange}
          />
        )}

        {showTimePicker && (
          <DateTimePicker
            value={timePickerDate}
            mode="time"
            is24Hour={true}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={handleTimeChange}
          />
        )}
      </Modal>

      {/* MODAL ATUR PENGAWAS SETIAP RUANGAN */}
      <Modal
        visible={isPengawasRuangModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsPengawasRuangModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContainer, { maxHeight: '90%' }]}>
            {/* Modal Header */}
            <LinearGradient colors={['#0f766e', '#115e59']} style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <UserCheck size={20} color="#99f6e4" />
                  <Text style={[styles.modalTitle, { color: '#fff' }]}>Atur Pengawas Ruangan</Text>
                </View>
                <Text style={{ fontSize: 12, fontWeight: '500', color: '#ccfbf1', marginTop: 2 }}>
                  {targetJadwalForPengawas?.nama_ujian || targetJadwalForPengawas?.data_mapel?.nama_mapel || 'Sesi Ujian CBT'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsPengawasRuangModalOpen(false)} style={styles.modalCloseBtn}>
                <X size={20} color="#fff" />
              </TouchableOpacity>
            </LinearGradient>

            <ScrollView style={{ padding: 16 }} showsVerticalScrollIndicator={false}>
              {/* Quick Bulk Assign Bar */}
              <View style={{ backgroundColor: '#f0fdfa', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#ccfbf1', marginBottom: 14 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#134e4a', marginBottom: 6 }}>
                  Terapkan Satu Pengawas ke Semua Ruangan:
                </Text>
                <View style={[styles.pickerWrapper, { backgroundColor: '#fff', height: 44, justifyContent: 'center' }]}>
                  <Picker
                    selectedValue={globalPengawasId}
                    onValueChange={(val) => setGlobalPengawasId(val)}
                    style={styles.picker}
                  >
                    <Picker.Item label="-- Pilih Pengawas Serentak --" value="" />
                    {guruList.map((g) => (
                      <Picker.Item key={g.id} label={g.nama} value={String(g.id)} />
                    ))}
                  </Picker>
                </View>
                <TouchableOpacity
                  style={{ backgroundColor: '#0d9488', paddingVertical: 8, borderRadius: 10, alignItems: 'center', marginTop: 8 }}
                  onPress={() => {
                    if (!globalPengawasId) {
                      Alert.alert('Peringatan', 'Silakan pilih guru pengawas terlebih dahulu.');
                      return;
                    }
                    setPengawasRuangList(prev => prev.map(p => ({
                      ...p,
                      pengawas_guru_id: String(globalPengawasId)
                    })));
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Terapkan ke Semua Ruangan</Text>
                </TouchableOpacity>
              </View>

              {loadingPengawasRuang ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color="#0d9488" />
                  <Text style={{ marginTop: 8, fontSize: 12, color: '#64748b' }}>Memuat data ruangan...</Text>
                </View>
              ) : pengawasRuangList.length === 0 ? (
                <View style={{ paddingVertical: 30, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: '#94a3b8' }}>Tidak ada ruangan tersedia.</Text>
                </View>
              ) : (
                pengawasRuangList.map((room, idx) => {
                  const isAssigned = Boolean(room.pengawas_guru_id);
                  return (
                    <View
                      key={room.ruang_id}
                      style={{
                        backgroundColor: isAssigned ? '#fff' : '#f8fafc',
                        padding: 12,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: isAssigned ? '#5eead4' : '#e2e8f0',
                        marginBottom: 10
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: isAssigned ? '#ccfbf1' : '#e2e8f0', justifyContent: 'center', alignItems: 'center' }}>
                            <Text style={{ fontSize: 11, fontWeight: '800', color: isAssigned ? '#0f766e' : '#475569' }}>
                              {idx + 1}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 13, fontWeight: '700', color: '#1e293b' }}>
                            {room.nama_ruang}
                          </Text>
                        </View>
                        {room.jumlah_peserta > 0 ? (
                          <View style={{ backgroundColor: '#ecfdf5', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#047857' }}>
                              {room.jumlah_peserta} Siswa
                            </Text>
                          </View>
                        ) : (
                          <Text style={{ fontSize: 10, color: '#94a3b8', fontStyle: 'italic' }}>Cadangan</Text>
                        )}
                      </View>

                      <Text style={{ fontSize: 11, fontWeight: '600', color: '#64748b', marginBottom: 4 }}>
                        Guru Pengawas Ruang:
                      </Text>
                      <View style={[styles.pickerWrapper, { backgroundColor: isAssigned ? '#f0fdfa' : '#fff', height: 44, justifyContent: 'center' }]}>
                        <Picker
                          selectedValue={room.pengawas_guru_id || ''}
                          onValueChange={(val) => {
                            setPengawasRuangList(prev => prev.map(p =>
                              p.ruang_id === room.ruang_id ? { ...p, pengawas_guru_id: val } : p
                            ));
                          }}
                          style={styles.picker}
                        >
                          <Picker.Item label="-- Pilih Pengawas --" value="" />
                          {guruList.map((g) => (
                            <Picker.Item key={g.id} label={g.nama} value={String(g.id)} />
                          ))}
                        </Picker>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>

            {/* Modal Footer */}
            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsPengawasRuangModalOpen(false)}
                disabled={savingPengawasRuang}
              >
                <Text style={styles.modalCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: '#0d9488' }, savingPengawasRuang && { opacity: 0.6 }]}
                onPress={handleSavePengawasRuang}
                disabled={savingPengawasRuang}
              >
                {savingPengawasRuang ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Check size={16} color="#fff" />
                    <Text style={styles.modalSubmitText}>Simpan Pengawas</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <CbtKisiKisiModal
        visible={isKisiModalOpen}
        onClose={() => setIsKisiModalOpen(false)}
        bank={selectedBankForKisi}
        canEdit={true}
        onSaved={(updatedBank) => {
          setBankSoalList((prev: any[]) =>
            prev.map((b) => (Number(b.id) === Number(updatedBank.id) ? { ...b, ...updatedBank } : b))
          );
          setSelectedBankForKisi((prev: any) => (prev ? { ...prev, ...updatedBank } : prev));
        }}
      />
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
    paddingBottom: 16,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    elevation: 4,
    shadowColor: '#2a2c87',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    padding: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 2,
  },
  headerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.15)',
  },
  headerActionBtnPrimary: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 38,
    height: 38,
    backgroundColor: '#fff',
    borderRadius: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  headerActionBtnSecondary: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 38,
    height: 38,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  headerActionBtnRoom: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 38,
    height: 38,
    backgroundColor: '#0284c7',
    borderRadius: 12,
    elevation: 2,
    shadowColor: '#0284c7',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  headerActionBtnPrint: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 38,
    height: 38,
    backgroundColor: '#85c226',
    borderRadius: 12,
    elevation: 2,
  },
  roomBadgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  roomBadgeBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#0369a1',
  },
  // Ruang Peserta Modal Styles
  modeTabsRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    padding: 4,
    borderRadius: 12,
    gap: 4,
  },
  modeTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 9,
  },
  modeTabBtnActive: {
    backgroundColor: '#2a2c87',
  },
  modeTabBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  modeTabBtnTextActive: {
    color: '#fff',
  },
  infoBoxBlue: {
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  infoBoxBlueTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e40af',
    marginBottom: 2,
  },
  infoBoxBlueDesc: {
    fontSize: 11,
    color: '#3b82f6',
    lineHeight: 16,
  },
  roomSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 6,
  },
  ruangCheckChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f8fafc',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  ruangCheckChipActive: {
    backgroundColor: '#2a2c87',
    borderColor: '#2a2c87',
  },
  ruangCheckChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
  },
  ruangCheckChipTextActive: {
    color: '#fff',
    fontWeight: '700',
  },
  acakActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0284c7',
    paddingVertical: 10,
    borderRadius: 12,
    elevation: 2,
  },
  acakActionBtnText: {
    color: '#fff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  filterChipSm: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  filterChipSmActive: {
    backgroundColor: '#2a2c87',
    borderColor: '#2a2c87',
  },
  filterChipSmText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748b',
  },
  filterChipSmTextActive: {
    color: '#fff',
    fontWeight: '700',
  },
  btnResetDefault: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  btnResetDefaultText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2a2c87',
  },
  customTargetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  customTargetChipActive: {
    backgroundColor: '#2a2c87',
    borderColor: '#2a2c87',
  },
  customTargetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  customTargetChipTextActive: {
    color: '#fff',
  },
  customTargetCounter: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
  },
  customTargetCounterActive: {
    backgroundColor: '#3b82f6',
  },
  customTargetCounterText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#475569',
  },
  customTargetCounterTextActive: {
    color: '#fff',
  },
  activeRoomBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ecfdf5',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    marginBottom: 4,
  },
  activeRoomBannerLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
    textTransform: 'uppercase',
  },
  activeRoomBannerName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#065f46',
    marginTop: 2,
  },
  activeRoomBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  activeRoomBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
  },
  actionCheckAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  btnCheckAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  btnCheckAllActive: {},
  btnCheckAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  btnCheckAllTextActive: {
    color: '#2a2c87',
  },
  customCheckItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  customCheckItemActive: {
    backgroundColor: '#f0fdf4',
    borderColor: '#86efac',
  },
  customCheckItemName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
  },
  customCheckItemSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  badgeRuangIni: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#86efac',
  },
  badgeRuangIniText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#15803d',
  },
  badgeRuangLain: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  badgeRuangLainText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#475569',
  },
  badgeRuangNone: {
    backgroundColor: '#fef2f2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  badgeRuangNoneText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#b91c1c',
  },
  filterSection: {
    backgroundColor: '#fff',
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginHorizontal: 16,
    marginBottom: 8,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#1e293b',
    paddingVertical: 8,
  },
  tabsScroll: {
    paddingHorizontal: 16,
    gap: 6,
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
  },
  tabBtnActive: {
    backgroundColor: '#2a2c87',
  },
  tabBtnWithSchedule: {
    borderWidth: 1,
    borderColor: '#bfdbfe',
    backgroundColor: '#eff6ff',
  },
  tabScheduleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#2563eb',
    marginRight: 2,
  },
  todayBadge: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  todayText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#16a34a',
  },
  tabText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  tabTextActive: {
    color: '#fff',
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
    padding: 12,
    gap: 8,
    paddingBottom: 24,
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
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  badgeJenis: {
    backgroundColor: '#e0e7ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeJenisText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2a2c87',
    textTransform: 'uppercase',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  mapelTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 2,
  },
  cardDateTimeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginTop: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  dateTimeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateTimeDivider: {
    width: 1,
    height: 12,
    backgroundColor: '#cbd5e1',
  },
  dateTimeText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
  },
  proctorListBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 8,
    marginTop: 8,
    marginBottom: 4,
  },
  proctorListTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f766e',
  },
  proctorPointItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 2,
  },
  proctorBullet: {
    fontSize: 13,
    color: '#0d9488',
    fontWeight: 'bold',
    marginRight: 6,
    lineHeight: 16,
  },
  proctorPointText: {
    fontSize: 11,
    color: '#334155',
    flex: 1,
    lineHeight: 16,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 8,
  },
  actionBtnTextWhite: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#fff',
  },
  docBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  docBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  crudRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  editBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2563eb',
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  deleteBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#dc2626',
  },

  // Popup Modal Center Styles
  modalOverlayCenter: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  popupCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    width: '100%',
    maxWidth: 380,
    padding: 18,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  popupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  popupIconCirclePurple: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#f3e8ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupIconCircleRed: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#fee2e2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1e293b',
  },
  popupSubtitle: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  popupBody: {
    paddingVertical: 16,
  },
  popupLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 8,
  },
  emptyKelasNotice: {
    padding: 12,
    backgroundColor: '#fff7ed',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#ffedd5',
  },
  emptyKelasNoticeText: {
    fontSize: 12,
    color: '#c2410c',
    textAlign: 'center',
    lineHeight: 16,
  },
  popupFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  popupCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupCancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b',
  },
  popupSubmitBtn: {
    flex: 1.6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
  },
  popupSubmitBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },

  // Modal Bottom Sheet Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
    paddingBottom: 0,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e293b',
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalBody: {
    padding: 16,
  },
  pengaturanSectionHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 4,
    marginBottom: 10,
  },
  settingItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 12,
  },
  settingItemLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  settingItemTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#1e293b',
  },
  settingItemDesc: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  formGroup: {
    marginTop: 14,
    marginBottom: 6,
  },
  formRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#1e293b',
    backgroundColor: '#fff',
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    backgroundColor: '#fff',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  picker: {
    minHeight: 50,
    height: Platform.OS === 'android' ? 56 : 50,
    color: '#1e293b',
    ...(Platform.OS === 'android' && {
      transform: [{ translateY: -2 }],
    }),
  },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#f8fafc',
  },
  dateIconWrapper: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#e0e7ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePickerText: {
    fontSize: 13.5,
    color: '#1e293b',
    fontWeight: '700',
  },
  datePickerSubtext: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 2,
  },
  datePickerHariHighlight: {
    fontWeight: '800',
    color: '#2a2c87',
  },
  timePickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 8,
    backgroundColor: '#f8fafc',
  },
  timePickerButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
  },
  durasiBox: {
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 6,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  durasiBoxText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2563eb',
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 34 : 32,
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    backgroundColor: '#fff',
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b',
  },
  modalCancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b',
  },
  modalSubmitBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: '#2a2c87',
  },
  modalSubmitText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  modalSubmitBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  statusWidgetContainer: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  statusWidgetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  statusWidgetIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusWidgetTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#1e293b',
  },
  statusWidgetSubtitle: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  statusPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  statusSection: {
    marginTop: 6,
    gap: 6,
  },
  statusSectionTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#16a34a',
    marginBottom: 2,
  },
  statusItemCardSuccess: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  badgeGradeSuccess: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeGradeTextSuccess: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#16a34a',
  },
  statusItemMapel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#1e293b',
  },
  statusItemSub: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 2,
  },
  statusItemBadgeSuccess: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  statusItemBadgeTextSuccess: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#16a34a',
  },
  statusItemCardWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    backgroundColor: '#fff5f5',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
    gap: 8,
  },
  badgeGradeWarning: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeGradeTextWarning: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#dc2626',
  },
  statusItemSubWarning: {
    fontSize: 10,
    color: '#e11d48',
    marginTop: 2,
  },
  statusCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#dc2626',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  statusCreateBtnText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#fff',
  },
});
