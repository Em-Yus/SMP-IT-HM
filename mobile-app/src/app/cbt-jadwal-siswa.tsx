import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Platform,
  Modal,
  Image,
  Animated,
  Easing
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Calendar,
  Clock,
  BookOpen,
  Users,
  UserCheck,
  CheckCircle2,
  PlayCircle,
  AlertCircle,
  Lock,
  FileQuestion,
  Award,
  Building,
  ShieldAlert,
  FileText,
  X,
  Check,
  XCircle,
  ClipboardList,
  Lightbulb,
  RefreshCw,
  LogOut,
  RotateCcw,
  CalendarClock
} from 'lucide-react-native';
import { supabase } from '../../services/supabaseClient';
import { resolveFreshSiswaSession } from '../utils/resolveFreshSiswaSession';
import { autoFinalizeExpiredCbtSessions } from '../services/cbt/cbtAutoFinalizeService';
import { checkSiswaCbtExamEligibility, CbtEligibilityResult } from '../utils/cbtKeuanganHelper';
import { fetchPublishedKisiKisiForSiswa, normalizeDifficultyLevel, PublishedKisiKisiEntry } from '../utils/cbtKisiKisiHelper';
import {
  computeStudentExamRanks,
  isActiveStudentRow,
  type StudentRankSummary,
  type ParticipantRankMeta,
} from '../utils/cbtRankingHelper';
import {
  DEFAULT_CBT_TIME_SETTINGS,
  mergeExamTimeSettings,
  getExamOperationalDateStr,
  evaluateExamScheduleWindow,
} from '../utils/cbtExamTimeHelper';
import { DEFAULT_CBT_KKM, fetchMapelKkmMap } from '../services/cbt/scoringService';
import { resolveJadwalRemedialSusulanFlags } from '../utils/cbtRemedialSusulanHelper';
import CbtZoomableImage from '../components/CbtZoomableImage';

const formatDateIndo = (dateStr?: string | null) => {
  if (!dateStr) return 'Hari ini';
  const parts = String(dateStr).split('-');
  const d =
    parts.length === 3
      ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
      : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
};

// Komponen Teks Berjalan Kanan -> Kiri (hanya bergerak jika teks melebihi lebar kontainer, selaras Jadwal CBT Guru)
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

const DEFAULT_PENGATURAN_UJIAN = {
  ...DEFAULT_CBT_TIME_SETTINGS,
  hentikan_timer: false,
  tampilkan_kamera: true,
  durasi_blokir_menit: 5,
  tampilkan_hasil: false,
  tampilkan_ranking: false,
  tampilkan_kesalahan: false,
  blokir_menengok: true,
  blokir_tekan_tombol: true,
  blokir_keluar_browser: true,
  tampilkan_tombol_selesai_menit: 15,
};

export default function CbtJadwalSiswa() {
  const insets = useSafeAreaInsets();
  const [siswa, setSiswa] = useState<any>(null);
  const [jadwalList, setJadwalList] = useState<any[]>([]);
  const [sesiMap, setSesiMap] = useState<Record<string, any>>({});
  const [settingsUjian, setSettingsUjian] = useState<any>(DEFAULT_PENGATURAN_UJIAN);
  const [rankingMap, setRankingMap] = useState<Record<string, StudentRankSummary>>({});
  const [kkmMap, setKkmMap] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filterTab, setFilterTab] = useState<'semua' | 'aktif' | 'selesai' | 'kisi_kisi'>('semua');
  const [publishedKisiList, setPublishedKisiList] = useState<PublishedKisiKisiEntry[]>([]);
  const [selectedKisiPreview, setSelectedKisiPreview] = useState<PublishedKisiKisiEntry | null>(null);
  const [isStudentActive, setIsStudentActive] = useState(true);
  const [statusKeaktifan, setStatusKeaktifan] = useState('Aktif');
  const [statusCheckError, setStatusCheckError] = useState<string | null>(null);
  const [keuanganStatus, setKeuanganStatus] = useState<CbtEligibilityResult | null>(null);
  const [expandedPengampuMap, setExpandedPengampuMap] = useState<Record<string, boolean>>({});
  const [expandedPengawasMap, setExpandedPengawasMap] = useState<Record<string, boolean>>({});

  const togglePengampuCard = (jadwalId: any) => {
    const key = String(jadwalId);
    setExpandedPengampuMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const togglePengawasCard = (jadwalId: any) => {
    const key = String(jadwalId);
    setExpandedPengawasMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // State Review Lembar Koreksi Soal
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [selectedReviewJadwal, setSelectedReviewJadwal] = useState<any>(null);
  const [selectedReviewSesi, setSelectedReviewSesi] = useState<any>(null);
  const [reviewSoalList, setReviewSoalList] = useState<any[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewTabFilter, setReviewTabFilter] = useState<'all' | 'salah' | 'pg' | 'isian' | 'esai'>('all');

  useFocusEffect(
    useCallback(() => {
      loadSiswaAndJadwal();
    }, [])
  );

  const loadSiswaAndJadwal = async () => {
    try {
      setLoading(true);
      const userStr = await AsyncStorage.getItem('user_siswa');
      if (!userStr) {
        Alert.alert('Perhatian', 'Sesi login siswa tidak ditemukan. Silakan login kembali.');
        router.replace('/login');
        return;
      }

      let parsedSiswa = JSON.parse(userStr);
      setSiswa(parsedSiswa);

      // Resolusi sesi siswa segar dari Supabase (dengan retry & auto-heal fallback via NISN/NIPD)
      const resolved = await resolveFreshSiswaSession(parsedSiswa);
      if (resolved.status === 'network_error') {
        setStatusCheckError(
          resolved.errorMessage ||
            'Gagal memeriksa status akun karena koneksi internet tidak stabil.'
        );
        setIsStudentActive(true);
        setJadwalList([]);
        setLoading(false);
        return;
      }
      if (resolved.status !== 'active') {
        setStatusCheckError(null);
        setIsStudentActive(false);
        setStatusKeaktifan(resolved.statusKeaktifan || 'Nonaktif');
        setJadwalList([]);
        setLoading(false);
        return;
      }

      parsedSiswa = resolved.siswa;
      const dbSiswa = resolved.dbSiswa;
      setSiswa(parsedSiswa);
      setStatusCheckError(null);
      setIsStudentActive(true);
      setStatusKeaktifan('Aktif');

      // Cek kelayakan keuangan & izin Kepala Sekolah memakai ID hasil auto-heal
      if (parsedSiswa?.id) {
        checkSiswaCbtExamEligibility(parsedSiswa.id)
          .then((elig) => setKeuanganStatus(elig))
          .catch(() => {});
      }

      const kelasSiswa = dbSiswa?.kelas || parsedSiswa.kelas || '';

      // Tentukan kelasId, tingkatSiswa, serta ruang default kelas
      let kelasId: number | null = null;
      let tingkatSiswa: string | null = null;
      let kelasRuangId: number | null = null;
      let kelasRuangNama: string | null = null;
      let resolvedKelasNama: string | null = kelasSiswa.trim() || null;
      if (kelasSiswa) {
        const { data: kelasData } = await supabase
          .from('data_kelas')
          .select('id, nama_kelas, tingkat, ruang_id, data_ruang(id, nama_ruang)')
          .ilike('nama_kelas', kelasSiswa.trim())
          .maybeSingle();
        if (kelasData) {
          kelasId = kelasData.id;
          if (kelasData.nama_kelas) resolvedKelasNama = kelasData.nama_kelas;
          if (kelasData.tingkat) tingkatSiswa = String(kelasData.tingkat);
          if (kelasData.ruang_id) kelasRuangId = kelasData.ruang_id;
          const kRuangRel: any = Array.isArray(kelasData.data_ruang) ? kelasData.data_ruang[0] : kelasData.data_ruang;
          if (kRuangRel?.nama_ruang) kelasRuangNama = kRuangRel.nama_ruang;
        }
      }

      if (!tingkatSiswa && kelasSiswa) {
        const upper = kelasSiswa.toUpperCase().trim();
        if (upper.includes('VII') && !upper.includes('VIII')) tingkatSiswa = '7';
        else if (upper.includes('VIII')) tingkatSiswa = '8';
        else if (upper.includes('IX')) tingkatSiswa = '9';
        else {
          const m = upper.match(/\b([789])\b/);
          if (m) tingkatSiswa = m[1];
        }
      }

      // Ambil daftar Kisi-Kisi Ujian yang sudah diterbitkan guru untuk tingkat kelas siswa (tanpa query cbt_soal)
      fetchPublishedKisiKisiForSiswa(supabase, { tingkatSiswa, kelasId })
        .then((list) => setPublishedKisiList(list || []))
        .catch(() => setPublishedKisiList([]));

      // 1. Cek apakah siswa ini terdaftar di cbt_peserta_ruang
      const { data: pRuangData } = await supabase
        .from('cbt_peserta_ruang')
        .select('jadwal_id, ruang_id, nomor_meja, data_ruang(id, nama_ruang)')
        .eq('siswa_id', parsedSiswa.id);

      const pRuangMap = new Map();
      let defaultPRuang: any = null;
      (pRuangData || []).forEach((pr: any) => {
        pRuangMap.set(Number(pr.jadwal_id), pr);
        if (!defaultPRuang) defaultPRuang = pr;
      });
      const allocatedJadwalIds = Array.from(pRuangMap.keys());

      // 2. Ambil jadwal ujian yang relevan (ikutkan ruang, pengawas utama & pengampu)
      let query = supabase
        .from('cbt_jadwal_ujian')
        .select(`
          id, nama_ujian, jenis_ujian, tanggal_ujian, jam_mulai, jam_selesai, durasi_menit, status, kelas_id,
          mapel_id, data_mapel(nama_mapel),
          ruang_id, data_ruang(id, nama_ruang),
          guru_id, data_guru:data_guru!cbt_jadwal_ujian_guru_id_fkey(nama),
          pengawas_guru_id, pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama),
          bank_soal_id, cbt_bank_soal(id, judul, total_soal, tingkat_kelas, guru_id)
        `)
        .order('tanggal_ujian', { ascending: true })
        .order('jam_mulai', { ascending: true });

      if (allocatedJadwalIds.length > 0) {
        if (kelasId) {
          query = query.or(`id.in.(${allocatedJadwalIds.join(',')}),kelas_id.eq.${kelasId},kelas_id.is.null`);
        } else {
          query = query.or(`id.in.(${allocatedJadwalIds.join(',')}),kelas_id.is.null`);
        }
      } else if (kelasId) {
        query = query.or(`kelas_id.eq.${kelasId},kelas_id.is.null`);
      }

      const { data: jadwalData, error: jadwalErr } = await query;
      if (jadwalErr) throw jadwalErr;

      const allJadwalIds = Array.from(new Set((jadwalData || []).map((j: any) => j.id).filter(Boolean)));
      const allMapelIds = Array.from(new Set((jadwalData || []).map((j: any) => j.mapel_id).filter(Boolean)));

      // Selesaikan otomatis sesi milik siswa ini yang sudah melewati batas (18.00 WIB fleksibel / jam_selesai ketat)
      await autoFinalizeExpiredCbtSessions(supabase, { siswaId: parsedSiswa.id });

      // Ambil paralel: bank soal tingkat kelas, pengaturan ujian global, riwayat sesi, pengawas ruangan (cbt_berita_acara), guru pengampu, & KKM mapel
      const [
        { data: availableBanks },
        { data: setRes },
        { data: sesiData },
        baRes,
        jadPelRes,
        pemRes,
        guruAktifRes,
        allKelasRes,
        fetchedKkmMap,
      ] = await Promise.all([
        supabase
          .from('cbt_bank_soal')
          .select('id, judul, total_soal, mapel_id, tingkat_kelas, jenis_ujian, tahun_pelajaran, semester, guru_id, data_guru:data_guru!cbt_bank_soal_guru_id_fkey(nama)')
          .or(`tingkat_kelas.eq.${tingkatSiswa || '0'},tingkat_kelas.eq.Semua`),
        supabase
          .from('cbt_pengaturan_ujian')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('cbt_sesi_siswa')
          .select('*')
          .eq('siswa_id', parsedSiswa.id),
        allJadwalIds.length > 0
          ? supabase
              .from('cbt_berita_acara')
              .select('jadwal_id, ruang_id, pengawas_guru_id, data_guru(id, nama, tanggal_keluar), data_ruang(id, nama_ruang)')
              .in('jadwal_id', allJadwalIds)
          : Promise.resolve({ data: [] as any[] }),
        allMapelIds.length > 0
          ? supabase
              .from('jadwal_pelajaran')
              .select('kelas_id, mapel_id, guru_id, is_istirahat, data_kelas(id, nama_kelas), data_guru(id, nama, tanggal_keluar)')
              .in('mapel_id', allMapelIds)
          : Promise.resolve({ data: [] as any[] }),
        allMapelIds.length > 0
          ? supabase
              .from('pembelajaran')
              .select('kelas_id, mapel_id, guru_id')
              .in('mapel_id', allMapelIds)
          : Promise.resolve({ data: [] as any[] }),
        allMapelIds.length > 0
          ? supabase.from('data_guru').select('id, nama').is('tanggal_keluar', null)
          : Promise.resolve({ data: [] as any[] }),
        allMapelIds.length > 0
          ? supabase.from('data_kelas').select('id, nama_kelas')
          : Promise.resolve({ data: [] as any[] }),
        fetchMapelKkmMap(supabase, allMapelIds, DEFAULT_CBT_KKM),
      ]);
      setKkmMap(fetchedKkmMap || {});

      const guruAktifById = new Map<number, string>();
      (guruAktifRes?.data || []).forEach((g: any) => guruAktifById.set(Number(g.id), g.nama));
      const kelasNamaById = new Map<number, string>();
      (allKelasRes?.data || []).forEach((k: any) => kelasNamaById.set(Number(k.id), k.nama_kelas));

      // Pemetaan pengawas ruangan dari cbt_berita_acara (hanya guru aktif)
      const pengawasRuangByJadwal: Record<string, { ruang_id: any; nama_ruang: string; guru_id: any; guru_nama: string }[]> = {};
      (baRes?.data || []).forEach((item: any) => {
        const guruRel = Array.isArray(item.data_guru) ? item.data_guru[0] : item.data_guru;
        const ruangRel = Array.isArray(item.data_ruang) ? item.data_ruang[0] : item.data_ruang;
        if (guruRel?.tanggal_keluar) return;
        if (item.jadwal_id && item.pengawas_guru_id && guruRel?.nama) {
          const jKey = String(item.jadwal_id);
          if (!pengawasRuangByJadwal[jKey]) pengawasRuangByJadwal[jKey] = [];
          const exists = pengawasRuangByJadwal[jKey].some(
            (x) => Number(x.ruang_id) === Number(item.ruang_id) && Number(x.guru_id) === Number(item.pengawas_guru_id)
          );
          if (!exists) {
            pengawasRuangByJadwal[jKey].push({
              ruang_id: item.ruang_id,
              nama_ruang: ruangRel?.nama_ruang || `Ruang ${item.ruang_id}`,
              guru_id: item.pengawas_guru_id,
              guru_nama: guruRel.nama,
            });
          }
        }
      });
      Object.values(pengawasRuangByJadwal).forEach((list) => {
        list.sort((a, b) => String(a.nama_ruang).localeCompare(String(b.nama_ruang), 'id', { numeric: true }));
      });

      // Helper pemetaan Guru Pengampu per kelas untuk setiap mapel (sinkron dengan ujian/jadwal.tsx)
      const buildPengampuMap = (rows: any[]) => {
        const temp: Record<string, Map<number, { kelas_id: number; nama_kelas: string; guruNames: Set<string> }>> = {};
        (rows || []).forEach((row: any) => {
          if (row?.is_istirahat === true) return;
          if (!row?.mapel_id || !row?.kelas_id || !row?.guru_id) return;
          const guruRel = Array.isArray(row.data_guru) ? row.data_guru[0] : row.data_guru;
          const kelasRel = Array.isArray(row.data_kelas) ? row.data_kelas[0] : row.data_kelas;
          if (guruRel?.tanggal_keluar) return;
          const namaGuru = guruRel?.nama || guruAktifById.get(Number(row.guru_id));
          const namaKelas = kelasRel?.nama_kelas || kelasNamaById.get(Number(row.kelas_id)) || `Kelas ${row.kelas_id}`;
          if (!namaGuru) return;

          const mKey = String(row.mapel_id);
          const kId = Number(row.kelas_id);
          if (!temp[mKey]) temp[mKey] = new Map();
          if (!temp[mKey].has(kId)) {
            temp[mKey].set(kId, { kelas_id: kId, nama_kelas: namaKelas, guruNames: new Set() });
          }
          temp[mKey].get(kId)!.guruNames.add(namaGuru);
        });
        const res: Record<string, { kelas_id: number; nama_kelas: string; guru_nama: string }[]> = {};
        Object.entries(temp).forEach(([mKey, kMap]) => {
          res[mKey] = Array.from(kMap.values())
            .map((it) => ({
              kelas_id: it.kelas_id,
              nama_kelas: it.nama_kelas,
              guru_nama: Array.from(it.guruNames).join(', '),
            }))
            .sort((a, b) => String(a.nama_kelas).localeCompare(String(b.nama_kelas), 'id', { numeric: true }));
        });
        return res;
      };

      const jadPelPengampuMap = buildPengampuMap(jadPelRes?.data || []);
      const pembPengampuMap = buildPengampuMap(pemRes?.data || []);

      const activeSettings = mergeExamTimeSettings(DEFAULT_PENGATURAN_UJIAN, setRes);
      setSettingsUjian(activeSettings);

      const mapping: Record<string, any> = {};
      sesiData?.forEach((s: any) => {
        mapping[s.jadwal_id] = s;
      });
      setSesiMap(mapping);

      // Hitung peringkat rombel & angkatan (khusus angkatan >1 rombel) jika tampilkan_ranking aktif
      const finishedSesiList = (sesiData || []).filter((s: any) => s.status === 'selesai');
      if (activeSettings.tampilkan_ranking && finishedSesiList.length > 0) {
        try {
          const finishedJadwalIds = Array.from(new Set(finishedSesiList.map((s: any) => s.jadwal_id)));
          const [{ data: allFinishedSesi }, { data: allKelasRows }] = await Promise.all([
            supabase
              .from('cbt_sesi_siswa')
              .select('id, jadwal_id, siswa_id, nilai_akhir')
              .in('jadwal_id', finishedJadwalIds)
              .eq('status', 'selesai'),
            supabase.from('data_kelas').select('id, nama_kelas, tingkat'),
          ]);

          const participantIds = Array.from(
            new Set((allFinishedSesi || []).map((s: any) => s.siswa_id).filter(Boolean))
          );
          const participantMetaMap = new Map<string, ParticipantRankMeta>();
          if (participantIds.length > 0) {
            const { data: participantRows } = await supabase
              .from('data_siswa')
              .select('id, kelas, status_keaktifan')
              .in('id', participantIds);
            (participantRows || []).forEach((r: any) => {
              participantMetaMap.set(String(r.id), {
                kelas: (r.kelas || '').trim(),
                aktif: isActiveStudentRow(r),
              });
            });
          }

          const jadwalById = new Map<string, any>();
          (jadwalData || []).forEach((j: any) => jadwalById.set(String(j.id), j));

          const computedRanks: Record<string, StudentRankSummary> = {};
          finishedJadwalIds.forEach((jId: any) => {
            const mySesi = mapping[jId];
            if (!mySesi) return;
            const rowsForJadwal = (allFinishedSesi || []).filter((r: any) => String(r.jadwal_id) === String(jId));
            const rankInfo = computeStudentExamRanks({
              mySiswaId: mySesi.siswa_id,
              myScore: Number(mySesi.nilai_akhir ?? 0),
              myKelasNama: resolvedKelasNama || kelasSiswa,
              jadwalKelasId: jadwalById.get(String(jId))?.kelas_id ?? null,
              finishedRows: rowsForJadwal,
              participantMetaMap,
              allKelasRows: allKelasRows || [],
            });
            if (rankInfo) {
              computedRanks[jId] = rankInfo;
            }
          });
          setRankingMap(computedRanks);
        } catch (rankErr) {
          console.warn('Gagal menghitung peringkat mobile:', rankErr);
          setRankingMap({});
        }
      } else {
        setRankingMap({});
      }

      // Gunakan tanggal operasional sekolah (pergantian hari otomatis pada pukul 18.00 WIB)
      const todayStr = getExamOperationalDateStr();
      const normKelasSiswa = (resolvedKelasNama || '').trim().toLowerCase();

      const filteredJadwalByGrade = (jadwalData || []).filter((j: any) => {
        const sesi = mapping[j.id];
        const { bukaSusulan } = resolveJadwalRemedialSusulanFlags(j);

        // A. Validasi Kesesuaian Kelas:
        // Jika jadwal memiliki kelas_id tertentu (bukan Semua Kelas / null), pastikan kelas siswa cocok
        if (j.kelas_id && kelasId && Number(j.kelas_id) !== Number(kelasId)) {
          if (!pRuangMap.has(Number(j.id))) return false;
        }

        // B. Riwayat Ujian Selesai / Sedang Dikerjakan (selalu tampil)
        if (sesi?.status === 'selesai' || sesi?.status === 'mengerjakan' || sesi?.status === 'diblokir') {
          return true;
        }

        // B2. Ujian Susulan Aktif untuk siswa yang belum mengerjakan (tampil meskipun bukan tanggal ujian asli)
        if (bukaSusulan && (!sesi || sesi.status === 'belum_mulai')) {
          return true;
        }

        // C. Validasi Tanggal Ujian: Hanya tampil jika tanggal ujian adalah hari ini
        if (j.tanggal_ujian !== todayStr) {
          return false;
        }

        return true;
      }).map((j: any) => {
        const pr = pRuangMap.get(Number(j.id)) || defaultPRuang;
        const prRuangRel = Array.isArray(pr?.data_ruang) ? pr.data_ruang[0] : pr?.data_ruang;
        const jRuangRel = Array.isArray(j.data_ruang) ? j.data_ruang[0] : j.data_ruang;
        const studentRuangId = pr?.ruang_id || kelasRuangId || j.ruang_id || null;
        const studentRuangNama =
          prRuangRel?.nama_ruang ||
          (pr?.ruang_id ? `Ruang ${pr.ruang_id}` : null) ||
          kelasRuangNama ||
          jRuangRel?.nama_ruang ||
          null;

        // Cari bank soal yang cocok untuk tingkat kelas & jenis ujian siswa
        const jDateParts = String(j.tanggal_ujian || '').split('-');
        const safeCardDate =
          jDateParts.length === 3
            ? new Date(Number(jDateParts[0]), Number(jDateParts[1]) - 1, Number(jDateParts[2]))
            : new Date();
        const cardYear = safeCardDate.getFullYear();
        const cardIsGanjil = safeCardDate.getMonth() >= 6;
        const cardTahun = cardIsGanjil ? `${cardYear}/${cardYear + 1}` : `${cardYear - 1}/${cardYear}`;
        const cardSem = cardIsGanjil ? 'ganjil' : 'genap';

        const gradeBanks = (availableBanks || []).filter(
          (b: any) =>
            Number(b.mapel_id) === Number(j.mapel_id) &&
            (String(b.tingkat_kelas) === String(tingkatSiswa) || String(b.tingkat_kelas) === 'Semua')
        );
        const exactBank = gradeBanks.find(
          (b: any) =>
            (!b.jenis_ujian || !j.jenis_ujian || String(b.jenis_ujian).toUpperCase() === String(j.jenis_ujian).toUpperCase()) &&
            (!b.tahun_pelajaran || String(b.tahun_pelajaran).trim() === cardTahun) &&
            (!b.semester || String(b.semester).trim().toLowerCase() === cardSem)
        );
        const matchedBank = exactBank || gradeBanks[0] || null;
        const effBank = matchedBank || (j.bank_soal_id ? (Array.isArray(j.cbt_bank_soal) ? j.cbt_bank_soal[0] : j.cbt_bank_soal) : null);

        // Resolusi Guru Pengampu untuk kelas siswa
        const mKey = String(j.mapel_id || '');
        const jpRows = jadPelPengampuMap[mKey] || [];
        const pbRows = pembPengampuMap[mKey] || [];
        const allPengampuRows = jpRows.length > 0 ? jpRows : pbRows;
        const findMyClassRow = (rows: { kelas_id: number; nama_kelas: string; guru_nama: string }[]) =>
          rows.find(
            (r) =>
              (kelasId && Number(r.kelas_id) === Number(kelasId)) ||
              (normKelasSiswa && String(r.nama_kelas || '').trim().toLowerCase() === normKelasSiswa)
          );
        const myPengampuRow = findMyClassRow(jpRows) || findMyClassRow(pbRows) || null;
        const bankGuruRel = Array.isArray(effBank?.data_guru) ? effBank.data_guru[0] : effBank?.data_guru;
        const jGuruRel = Array.isArray(j.data_guru) ? j.data_guru[0] : j.data_guru;
        const pengampuNama =
          myPengampuRow?.guru_nama ||
          jGuruRel?.nama ||
          bankGuruRel?.nama ||
          (allPengampuRows.length === 1 ? allPengampuRows[0].guru_nama : null);

        // Resolusi Pengawas Ruangan untuk ruang ujian siswa
        const rProctors = pengawasRuangByJadwal[String(j.id)] || [];
        const matchedRoomProctors = studentRuangId
          ? rProctors.filter((rp) => Number(rp.ruang_id) === Number(studentRuangId))
          : studentRuangNama
          ? rProctors.filter(
              (rp) => String(rp.nama_ruang || '').trim().toLowerCase() === String(studentRuangNama).trim().toLowerCase()
            )
          : [];
        const jPengawasRel = Array.isArray(j.pengawas) ? j.pengawas[0] : j.pengawas;
        const pengawasNama =
          matchedRoomProctors.length > 0
            ? Array.from(new Set(matchedRoomProctors.map((p) => p.guru_nama))).join(', ')
            : jPengawasRel?.nama ||
              (!studentRuangId && !studentRuangNama && rProctors.length === 1 ? rProctors[0].guru_nama : null);
        const finalRuangNama =
          studentRuangNama ||
          (matchedRoomProctors[0]?.nama_ruang || (rProctors.length === 1 ? rProctors[0].nama_ruang : null));

        return {
          ...j,
          cbt_bank_soal: effBank || j.cbt_bank_soal,
          kelas_siswa_nama: resolvedKelasNama,
          ruang_id_siswa: studentRuangId,
          ruang_nama: finalRuangNama,
          nomor_meja: pr?.nomor_meja || null,
          pengampu_nama: pengampuNama,
          pengampu_rows: allPengampuRows,
          pengawas_nama: pengawasNama,
          pengawas_rows: rProctors,
        };
      });

      setJadwalList(filteredJadwalByGrade);
    } catch (error: any) {
      console.error('Error load jadwal CBT siswa:', error);
      Alert.alert('Gagal Memuat', error.message || 'Terjadi kesalahan saat memuat jadwal.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadSiswaAndJadwal();
  };

  const handleStartExam = async (jadwal: any, requestedMode: '' | 'remedial' | 'susulan' = '') => {
    const sesi = sesiMap[jadwal.id];
    const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(jadwal);
    const kkmMapel = kkmMap[String(jadwal.mapel_id)] ?? DEFAULT_CBT_KKM;
    const mode: '' | 'remedial' | 'susulan' =
      requestedMode ||
      (sesi?.status === 'mengerjakan'
        ? sesi?.is_remedial
          ? 'remedial'
          : sesi?.is_susulan
          ? 'susulan'
          : ''
        : '');

    if (sesi?.status === 'selesai' && mode !== 'remedial') {
      Alert.alert('Info', 'Kamu sudah menyelesaikan ujian ini.');
      return;
    }

    // Validasi Pelunasan Keuangan & Izin Kepala Sekolah WAJIB di awal (termasuk remedial, susulan, diblokir/dijeda)
    if (siswa?.id) {
      const elig = await checkSiswaCbtExamEligibility(siswa.id, {
        jadwalId: jadwal.id,
        namaUjian: jadwal.nama_ujian,
        jenisUjian: jadwal.jenis_ujian,
        tanggalUjian: jadwal.tanggal_ujian,
      });
      setKeuanganStatus(elig);
      if (!elig.isEligible) {
        if (elig.reason === 'CHECK_ERROR') {
          Alert.alert(
            'Gagal Memverifikasi Akses',
            elig.errorMessage || 'Tidak dapat memverifikasi status administrasi keuangan. Periksa koneksi internet dan coba lagi.'
          );
        } else {
          Alert.alert(
            'Akses Ujian Ditolak',
            `Administrasi keuangan kamu belum lunas (Sisa tunggakan: Rp ${(elig.sisaTunggakan || 0).toLocaleString('id-ID')}).\n\nAplikasi otomatis menolak hak akses ujian bagi siswa yang belum melunasi biaya, kecuali telah mendapat izin / dispensasi resmi dari Kepala Sekolah.`
          );
        }
        return;
      }
    }

    if (mode === 'remedial' && sesi?.status === 'selesai') {
      const nilaiSekarang =
        sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined ? Number(sesi.nilai_akhir) : null;
      if (!bukaRemedial || nilaiSekarang === null || Number.isNaN(nilaiSekarang) || nilaiSekarang >= kkmMapel) {
        Alert.alert('Remedial Tidak Tersedia', 'Sesi remedial belum dibuka oleh guru atau nilai kamu sudah mencapai KKM.');
        return;
      }
      const mapelLabel = jadwal.data_mapel?.nama_mapel || jadwal.nama_ujian || 'mata pelajaran ini';
      const showHasil = Boolean(settingsUjian?.tampilkan_hasil);
      Alert.alert(
        'Ikuti Ujian Remedial?',
        `Kamu akan mengerjakan ulang ${mapelLabel} dalam mode Remedial.${showHasil ? `\n\nNilai awal saat ini: ${nilaiSekarang.toFixed(1)}` : ''}\n\nKetentuan Nilai Remedial:\n• Nilai akhir remedial berada di atas KKM (${kkmMapel}) dan tidak melebihi nilai terkecil siswa yang lulus ujian reguler di kelasmu.\n• Nilai akhir tidak akan lebih rendah dari nilai awal kamu.\n• Jawaban sebelumnya akan digantikan oleh pengerjaan remedial ini.`,
        [
          { text: 'Batal', style: 'cancel' },
          {
            text: 'Ya, Mulai Remedial',
            onPress: () => {
              router.push({
                pathname: '/cbt-ujian' as any,
                params: { jadwalId: jadwal.id, mode: 'remedial' },
              });
            },
          },
        ]
      );
      return;
    }

    if (mode === 'susulan' && (!sesi || sesi.status === 'belum_mulai')) {
      if (!bukaSusulan) {
        Alert.alert('Susulan Belum Dibuka', 'Akses ujian susulan untuk jadwal ini belum diaktifkan oleh guru atau panitia.');
        return;
      }
      router.push({
        pathname: '/cbt-ujian' as any,
        params: { jadwalId: jadwal.id, mode: 'susulan' },
      });
      return;
    }

    if (sesi?.status === 'diblokir') {
      router.push({
        pathname: '/cbt-ujian' as any,
        params: { jadwalId: jadwal.id }
      });
      return;
    }

    if (!sesi) {
      const timeEval = evaluateExamScheduleWindow(jadwal, settingsUjian);
      if (!timeEval.isOperationalDayMatch) {
        Alert.alert(
          'Bukan Hari Ujian',
          `Ujian ini dijadwalkan pada tanggal ${jadwal.tanggal_ujian}. Hari operasional aktif saat ini adalah ${timeEval.operationalTodayStr} (pergantian hari pukul 18.00 WIB).`
        );
        return;
      }
      if (timeEval.isBeforeStart) {
        Alert.alert(
          'Belum Waktunya',
          `Ujian ini baru dapat diakses pada tanggal ${jadwal.tanggal_ujian} pukul ${timeEval.jamMulaiLabel} WIB.`
        );
        return;
      }
      if (timeEval.isAfterEnd) {
        Alert.alert(
          'Waktu Ujian Berakhir',
          `Akses masuk ujian ini telah ditutup pada pukul ${timeEval.jamSelesaiLabel} WIB.`
        );
        return;
      }
    }

    router.push({
      pathname: '/cbt-ujian' as any,
      params: mode ? { jadwalId: jadwal.id, mode } : { jadwalId: jadwal.id }
    });
  };

  const filteredJadwal = jadwalList.filter(item => {
    const sesi = sesiMap[item.id];
    const { bukaRemedial } = resolveJadwalRemedialSusulanFlags(item);
    const kkmMapel = kkmMap[String(item.mapel_id)] ?? DEFAULT_CBT_KKM;
    const rawNilai = sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined ? Number(sesi.nilai_akhir) : null;
    const eligibleRemedial =
      sesi?.status === 'selesai' && bukaRemedial && rawNilai !== null && !Number.isNaN(rawNilai) && rawNilai < kkmMapel;

    if (filterTab === 'selesai') {
      return sesi?.status === 'selesai';
    }
    if (filterTab === 'aktif') {
      return sesi?.status !== 'selesai' || eligibleRemedial;
    }
    return true;
  });

  const handleOpenReviewModal = async (jadwalItem: any, sesiItem: any) => {
    try {
      setSelectedReviewJadwal(jadwalItem);
      setSelectedReviewSesi(sesiItem);
      setIsReviewModalOpen(true);
      setReviewLoading(true);
      setReviewTabFilter(settingsUjian?.tampilkan_kesalahan && !settingsUjian?.tampilkan_hasil ? 'salah' : 'all');

      if (!settingsUjian?.tampilkan_kesalahan) {
        setReviewSoalList([]);
        setReviewLoading(false);
        return;
      }

      let targetBankId = jadwalItem.bank_soal_id;
      if (!targetBankId && jadwalItem.cbt_bank_soal?.id) {
        targetBankId = jadwalItem.cbt_bank_soal.id;
      }

      if (!targetBankId) {
        const { data: bData } = await supabase
          .from('cbt_bank_soal')
          .select('id')
          .eq('mapel_id', jadwalItem.mapel_id)
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (bData?.id) targetBankId = bData.id;
      }

      if (!targetBankId) {
        setReviewSoalList([]);
        setReviewLoading(false);
        return;
      }

      // 1. Ambil seluruh butir soal
      const { data: soals, error: sErr } = await supabase
        .from('cbt_soal')
        .select('*')
        .eq('bank_soal_id', targetBankId)
        .order('nomor_urut', { ascending: true });
      if (sErr) throw sErr;

      // 2. Ambil seluruh jawaban siswa untuk sesi ini
      const { data: answers, error: aErr } = await supabase
        .from('cbt_jawaban_siswa')
        .select('*')
        .eq('sesi_id', sesiItem.id);
      if (aErr) throw aErr;

      const answerMap = new Map();
      (answers || []).forEach((a: any) => answerMap.set(a.soal_id, a));

      // 3. Gabungkan butir soal dengan lembar koreksi
      const combined = (soals || []).map((s: any) => {
        const a = answerMap.get(s.id);
        const userAns = a?.jawaban_siswa ?? '';
        let isCorrect = a?.is_benar;
        let skorEarned = a?.skor_final_guru ?? a?.skor_ai ?? 0;

        if (s.jenis_soal === 'pg') {
          if (isCorrect === null || isCorrect === undefined) {
            isCorrect = String(userAns).trim().toUpperCase() === String(s.kunci_jawaban).trim().toUpperCase() && userAns !== '';
          }
          if (isCorrect && !skorEarned) {
            skorEarned = parseFloat(s.bobot_nilai || 1);
          }
        } else if (s.jenis_soal === 'isian') {
          if (isCorrect === null || isCorrect === undefined) {
            const keyAnsList = (s.kunci_jawaban || '').split(/[,;|]/).map((k: string) => k.trim().toLowerCase());
            isCorrect = userAns !== '' && (keyAnsList.includes(userAns.toLowerCase()) || userAns.toLowerCase() === (s.kunci_jawaban || '').trim().toLowerCase());
          }
          if (isCorrect && !skorEarned) {
            skorEarned = parseFloat(s.bobot_nilai || 1);
          }
        }

        let parsedOps = s.opsi_jawaban;
        if (typeof parsedOps === 'string') {
          try {
            parsedOps = JSON.parse(parsedOps);
          } catch (_e) {
            parsedOps = [];
          }
        }

        return {
          ...s,
          opsi_jawaban: parsedOps,
          jawaban_siswa: userAns,
          is_benar: isCorrect,
          skor_diperoleh: skorEarned,
          skor_ai: a?.skor_ai,
          feedback_ai: a?.feedback_ai,
          status_koreksi: a?.status_koreksi || 'selesai'
        };
      });

      setReviewSoalList(combined);
    } catch (err: any) {
      console.error('Error open review modal on mobile:', err);
      Alert.alert('Gagal Membuka Koreksi', err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setReviewLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Header Solid #1E257F (Standar SMP IT HM 4B) */}
      <View
        style={[
          styles.header,
          { backgroundColor: '#1E257F', paddingTop: Math.max(insets.top + 10, 44), borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
        ]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Jadwal Ujian CBT</Text>
        </View>
        <Text style={styles.headerSubtitle}>Computer-Based Test dengan Pengawasan AI</Text>

        {/* Siswa Card */}
        {siswa && (
          <View style={styles.studentCard}>
            <View style={styles.studentAvatar}>
              <Text style={styles.studentAvatarText}>
                {siswa.nama ? siswa.nama.charAt(0).toUpperCase() : 'S'}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.studentName} numberOfLines={1}>{siswa.nama || 'Siswa'}</Text>
              <Text style={styles.studentMeta}>
                Kelas {siswa.kelas || '-'} • NISN {siswa.nisn || siswa.nipd || '-'}
              </Text>
            </View>
          </View>
        )}
      </View>

      {/* Filter Tabs (Dapat digeser horizontal agar tidak tumpang tindih) */}
      <View style={styles.tabsContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsScrollContent}
        >
          <TouchableOpacity
            style={[styles.tabBtn, filterTab === 'semua' && styles.tabBtnActive]}
            onPress={() => setFilterTab('semua')}
          >
            <Text style={[styles.tabText, filterTab === 'semua' && styles.tabTextActive]}>
              Semua ({jadwalList.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, filterTab === 'aktif' && styles.tabBtnActive]}
            onPress={() => setFilterTab('aktif')}
          >
            <Text style={[styles.tabText, filterTab === 'aktif' && styles.tabTextActive]}>
              Belum / Sedang Ujian
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, filterTab === 'selesai' && styles.tabBtnActive]}
            onPress={() => setFilterTab('selesai')}
          >
            <Text style={[styles.tabText, filterTab === 'selesai' && styles.tabTextActive]}>
              Selesai
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.tabBtn,
              filterTab === 'kisi_kisi' ? styles.tabBtnActive : { backgroundColor: '#ECEEFF' },
            ]}
            onPress={() => setFilterTab('kisi_kisi')}
          >
            <Text
              style={[
                styles.tabText,
                filterTab === 'kisi_kisi' ? styles.tabTextActive : { color: '#1E257F' },
              ]}
            >
              Kisi-Kisi ({publishedKisiList.length})
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* Content */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#1E257F" />
          <Text style={styles.loadingText}>Memuat jadwal ujian...</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 24) + 36 },
          ]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#1E257F']} tintColor="#1E257F" />}
        >
          {/* Banner Status Kelayakan Keuangan & Dispensasi Kepsek */}
          {isStudentActive && keuanganStatus && !keuanganStatus.isEligible && (
            <View
              style={{
                backgroundColor: '#fef2f2',
                borderWidth: 1,
                borderColor: '#fecaca',
                borderRadius: 14,
                padding: 12,
                marginBottom: 12,
                gap: 4,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <ShieldAlert size={16} color="#dc2626" />
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#991b1b', flex: 1 }}>
                  Administrasi Keuangan Belum Lunas
                </Text>
              </View>
              <Text style={{ fontSize: 11.5, color: '#b91c1c', lineHeight: 16 }}>
                Sisa tunggakan syarat ujian: <Text style={{ fontWeight: '800' }}>Rp {(keuanganStatus.sisaTunggakan || 0).toLocaleString('id-ID')}</Text>. Kamu belum dapat mengikuti ujian CBT sebelum melunasi atau mendapat izin resmi dari Kepala Sekolah.
              </Text>
            </View>
          )}

          {isStudentActive && keuanganStatus?.hasDispensasiKepsek && (
            <View
              style={{
                backgroundColor: '#ecfdf5',
                borderWidth: 1,
                borderColor: '#a7f3d0',
                borderRadius: 14,
                padding: 10,
                marginBottom: 12,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <CheckCircle2 size={16} color="#059669" />
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#065f46', flex: 1 }}>
                Kamu memiliki Izin / Dispensasi Resmi dari Kepala Sekolah untuk mengikuti ujian CBT.
              </Text>
            </View>
          )}

          {statusCheckError ? (
            <View style={[styles.emptyCard, { backgroundColor: '#fffbeb', borderColor: '#fde68a', borderWidth: 1 }]}>
              <AlertCircle size={54} color="#d97706" />
              <Text style={[styles.emptyTitle, { color: '#92400e' }]}>Koneksi Tidak Stabil</Text>
              <Text style={[styles.emptySubtitle, { color: '#b45309' }]}>
                {statusCheckError}
              </Text>
              <TouchableOpacity
                onPress={() => loadSiswaAndJadwal()}
                style={{
                  marginTop: 14,
                  backgroundColor: '#d97706',
                  paddingHorizontal: 18,
                  paddingVertical: 10,
                  borderRadius: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <RefreshCw size={15} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Muat Ulang</Text>
              </TouchableOpacity>
            </View>
          ) : !isStudentActive ? (
            <View style={[styles.emptyCard, { backgroundColor: '#fff1f2', borderColor: '#fecdd3', borderWidth: 1 }]}>
              <XCircle size={54} color="#e11d48" />
              <Text style={[styles.emptyTitle, { color: '#9f1239' }]}>Akses Ujian Tidak Tersedia</Text>
              <Text style={[styles.emptySubtitle, { color: '#be123c' }]}>
                Status akun siswa kamu saat ini: {statusKeaktifan.toUpperCase()}. Sesuai ketentuan, hanya siswa berstatus "Aktif" yang dapat mengikuti ujian CBT.
              </Text>
              <Text style={[styles.emptySubtitle, { color: '#9f1239', fontSize: 11, marginTop: 8 }]}>
                Silakan hubungi pihak sekolah jika status ini tidak sesuai.
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <TouchableOpacity
                  onPress={() => loadSiswaAndJadwal()}
                  style={{
                    backgroundColor: '#e11d48',
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 12,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <RefreshCw size={14} color="#fff" />
                  <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12.5 }}>Muat Ulang</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    AsyncStorage.removeItem('user_siswa').then(() => router.replace('/login'));
                  }}
                  style={{
                    backgroundColor: '#fff',
                    borderColor: '#fda4af',
                    borderWidth: 1,
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 12,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <LogOut size={14} color="#be123c" />
                  <Text style={{ color: '#be123c', fontWeight: '700', fontSize: 12.5 }}>Login Ulang</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : filterTab === 'kisi_kisi' ? (
            publishedKisiList.length === 0 ? (
              <View style={styles.emptyCard}>
                <ClipboardList size={48} color="#94a3b8" />
                <Text style={styles.emptyTitle}>Belum Ada Kisi-Kisi Diterbitkan</Text>
                <Text style={styles.emptySubtitle}>
                  Kisi-kisi akan otomatis tampil di sini setelah guru mata pelajaran menerbitkannya.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {publishedKisiList.map((entry) => {
                  const komp = entry.kisiKisi?.komposisi || { pg: 0, isian: 0, esai: 0, total: entry.totalSoal };
                  return (
                    <View
                      key={entry.bankId}
                      style={{
                        backgroundColor: '#ffffff',
                        borderRadius: 16,
                        padding: 14,
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <View style={{ backgroundColor: '#1E257F', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 }}>
                          <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '800' }}>{entry.jenisUjian}</Text>
                        </View>
                        <View style={{ backgroundColor: '#ECEEFF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 }}>
                          <Text style={{ color: '#1E257F', fontSize: 10, fontWeight: '800' }}>
                            {komp.total} Soal • {entry.kisiKisi?.items?.length || 0} Materi
                          </Text>
                        </View>
                      </View>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>{entry.namaMapel}</Text>
                      {entry.kisiKisi?.ringkasan ? (
                        <Text style={{ fontSize: 12, color: '#475569', lineHeight: 17 }} numberOfLines={2}>
                          {entry.kisiKisi.ringkasan}
                        </Text>
                      ) : null}
                      <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
                        <TouchableOpacity
                          onPress={() => setSelectedKisiPreview(entry)}
                          style={{
                            flex: 1,
                            backgroundColor: '#1E257F',
                            borderRadius: 11,
                            paddingVertical: 10,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                          }}
                        >
                          <ClipboardList size={14} color="#ffffff" />
                          <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '800' }}>Lihat Kisi-Kisi</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => router.push({ pathname: '/kisi-kisi-ujian' as any, params: { bankId: String(entry.bankId) } })}
                          style={{
                            backgroundColor: '#ECEEFF',
                            borderRadius: 11,
                            paddingHorizontal: 12,
                            paddingVertical: 10,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Text style={{ color: '#1E257F', fontSize: 11, fontWeight: '800' }}>Semua</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            )
          ) : filteredJadwal.length === 0 ? (
            <View style={styles.emptyCard}>
              <FileQuestion size={54} color="#9ca3af" />
              <Text style={styles.emptyTitle}>Tidak Ada Jadwal Ujian</Text>
              <Text style={styles.emptySubtitle}>
                Saat ini belum ada jadwal ujian CBT yang sesuai dengan filter kamu.
              </Text>
            </View>
          ) : (
            filteredJadwal.map((jadwal) => {
              const sesi = sesiMap[jadwal.id];
              const isSelesai = sesi?.status === 'selesai';
              const isMengerjakan = sesi?.status === 'mengerjakan';
              const isDiblokir = sesi?.status === 'diblokir';
              const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(jadwal);
              const kkmMapelCard = kkmMap[String(jadwal.mapel_id)] ?? DEFAULT_CBT_KKM;
              const rawScoreCard =
                sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined ? Number(sesi.nilai_akhir) : null;
              const isSelesaiBelumTuntas =
                isSelesai && rawScoreCard !== null && !Number.isNaN(rawScoreCard) && rawScoreCard < kkmMapelCard;
              const canJoinRemedial = isSelesaiBelumTuntas && bukaRemedial;
              const canJoinSusulan =
                (!sesi || sesi.status === 'belum_mulai') && !isSelesai && !isMengerjakan && !isDiblokir && bukaSusulan;

              const timeEval = evaluateExamScheduleWindow(jadwal, settingsUjian);
              const jamMulaiStr = timeEval.jamMulaiLabel;
              const jamSelesaiStr = timeEval.jamSelesaiLabel;
              const isBelumMulai = !isMengerjakan && !isSelesai && !isDiblokir && !canJoinSusulan && timeEval.isBeforeStart;
              const isLewatWaktu = !isMengerjakan && !isSelesai && !isDiblokir && !canJoinSusulan && timeEval.isAfterEnd;
              const showHasil = Boolean(settingsUjian?.tampilkan_hasil);
              const showRanking = Boolean(settingsUjian?.tampilkan_ranking);
              const showKesalahan = Boolean(settingsUjian?.tampilkan_kesalahan);
              const rankInfo = rankingMap[jadwal.id];

              const mapelTitle = jadwal.data_mapel?.nama_mapel || jadwal.nama_ujian || '-';
              const pengampuRows: { kelas_id: number; nama_kelas: string; guru_nama: string }[] = jadwal.pengampu_rows || [];
              const pengawasRows: { ruang_id: any; nama_ruang: string; guru_id: any; guru_nama: string }[] = jadwal.pengawas_rows || [];
              const isPengampuOpen = Boolean(expandedPengampuMap[String(jadwal.id)]);
              const isPengawasOpen = Boolean(expandedPengawasMap[String(jadwal.id)]);

              const statusBadgeInfo = canJoinRemedial
                ? { label: 'REMEDIAL DIBUKA', bg: '#fef3c7', color: '#b45309' }
                : isSelesai
                ? { label: 'SELESAI', bg: '#dcfce7', color: '#16a34a' }
                : isMengerjakan
                ? {
                    label: sesi?.is_remedial ? 'REMEDIAL' : sesi?.is_susulan ? 'SUSULAN' : 'MENGERJAKAN',
                    bg: '#fef3c7',
                    color: '#d97706',
                  }
                : isDiblokir
                ? { label: 'DIBLOKIR', bg: '#fee2e2', color: '#dc2626' }
                : canJoinSusulan
                ? { label: 'SUSULAN DIBUKA', bg: '#ffe4e6', color: '#be123c' }
                : isLewatWaktu
                ? { label: 'BERAKHIR', bg: '#fee2e2', color: '#dc2626' }
                : isBelumMulai
                ? { label: 'TERJADWAL', bg: '#eff6ff', color: '#2563eb' }
                : { label: 'BERLANGSUNG', bg: '#dcfce7', color: '#16a34a' };

              const matchedKisi = publishedKisiList.find(
                (k) =>
                  (jadwal.bank_soal_id && Number(k.bankId) === Number(jadwal.bank_soal_id)) ||
                  (Number(k.mapelId) === Number(jadwal.mapel_id) &&
                    (!k.jenisUjian ||
                      !jadwal.jenis_ujian ||
                      String(k.jenisUjian).toLowerCase() === String(jadwal.jenis_ujian).toLowerCase()))
              );
              const showKisiShortcut = Boolean(matchedKisi && !isSelesai);
              const canStartOrContinue = !isSelesai && !isDiblokir && (canJoinSusulan || (!isLewatWaktu && !isBelumMulai));

              const hasBankSoal = Boolean(jadwal.cbt_bank_soal?.judul || jadwal.cbt_bank_soal?.total_soal);
              const soalSummaryText = jadwal.cbt_bank_soal?.judul
                ? `${jadwal.cbt_bank_soal.judul} (${jadwal.cbt_bank_soal.total_soal || 0} butir)`
                : jadwal.cbt_bank_soal?.total_soal
                ? `Paket Soal CBT (${jadwal.cbt_bank_soal.total_soal} butir)`
                : 'Belum ada paket soal';

              return (
                <View key={jadwal.id} style={styles.jadwalCard}>
                  {/* Header Card (Selaras Card Jadwal CBT Guru): [PSAS/CBT] — [Nama Mapel di tengah, marquee] — [● STATUS] */}
                  <View style={styles.jadwalHeaderRow}>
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

                    <View style={[styles.statusBadge, { backgroundColor: statusBadgeInfo.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: statusBadgeInfo.color }]}>
                        ● {statusBadgeInfo.label}
                      </Text>
                    </View>
                  </View>

                  {/* Informasi Tanggal & Waktu (Rapat & Ringkas, selaras Card Jadwal CBT Guru) */}
                  <View style={styles.cardDateTimeBox}>
                    <View style={[styles.dateTimeItem, { flex: 1, minWidth: 0 }]}>
                      <Calendar size={12} color="#2a2c87" />
                      <Text style={styles.dateTimeText} numberOfLines={1}>
                        {formatDateIndo(jadwal.tanggal_ujian)}
                      </Text>
                    </View>
                    <View style={styles.dateTimeDivider} />
                    <View style={styles.dateTimeItem}>
                      <Clock size={12} color="#0284c7" />
                      <Text style={styles.dateTimeText}>
                        {jamMulaiStr || '--:--'} - {jamSelesaiStr || '--:--'} ({jadwal.durasi_menit}m)
                      </Text>
                    </View>
                  </View>

                  {/* Kotak Guru Pengampu (Indigo, selaras Card Jadwal CBT Guru) */}
                  <View
                    style={[
                      styles.proctorListBox,
                      { backgroundColor: '#eef2ff', borderColor: '#c7d2fe' },
                    ]}
                  >
                    {jadwal.pengampu_nama || pengampuRows.length === 0 ? (
                      <>
                        <View style={styles.infoBoxHeader}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                            <Users size={12} color="#3730a3" />
                            <Text style={[styles.proctorListTitle, { color: '#1e1b4b' }]}>Guru Pengampu</Text>
                          </View>
                          {jadwal.kelas_siswa_nama ? (
                            <View style={{ backgroundColor: '#e0e7ff', paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 5 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#3730a3' }}>
                                Kelas {jadwal.kelas_siswa_nama}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <View style={[styles.infoBoxBody, { borderTopColor: '#c7d2fe' }]}>
                          <View style={styles.proctorPointItem}>
                            <Text style={[styles.proctorBullet, { color: '#4338ca' }]}>•</Text>
                            <Text style={[styles.proctorPointText, jadwal.pengampu_nama ? { fontWeight: '600', color: '#1e293b' } : { color: '#64748b' }]}>
                              {jadwal.pengampu_nama || 'Belum diatur'}
                            </Text>
                          </View>
                        </View>
                      </>
                    ) : (
                      <>
                        <TouchableOpacity
                          activeOpacity={0.75}
                          onPress={() => togglePengampuCard(jadwal.id)}
                          style={styles.infoBoxHeader}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                            <Users size={12} color="#3730a3" />
                            <Text style={[styles.proctorListTitle, { color: '#1e1b4b' }]}>Guru Pengampu</Text>
                            <View style={{ backgroundColor: '#e0e7ff', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#3730a3' }}>
                                {pengampuRows.length} Kelas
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
                          <View style={[styles.infoBoxBody, { borderTopColor: '#c7d2fe' }]}>
                            {pengampuRows.map((pg) => (
                              <View key={pg.kelas_id} style={styles.proctorPointItem}>
                                <Text style={[styles.proctorBullet, { color: '#4338ca' }]}>•</Text>
                                <Text style={styles.proctorPointText}>
                                  <Text style={{ fontWeight: '700', color: '#1e293b' }}>{pg.nama_kelas}: </Text>
                                  {pg.guru_nama}
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </>
                    )}
                  </View>

                  {/* Kotak Pengawas Ruangan & Info Ruang/Meja (Slate/Teal, selaras Card Jadwal CBT Guru) */}
                  <View style={styles.proctorListBox}>
                    {jadwal.pengawas_nama || pengawasRows.length === 0 ? (
                      <>
                        <View style={styles.infoBoxHeader}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                            <UserCheck size={12} color="#0f766e" />
                            <Text style={styles.proctorListTitle}>Pengawas Ruangan</Text>
                          </View>
                          {jadwal.ruang_nama ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#ccfbf1', paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 5 }}>
                              <Building size={10} color="#0f766e" />
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#0f766e' }}>
                                {jadwal.ruang_nama}
                                {jadwal.nomor_meja ? ` • Meja #${jadwal.nomor_meja}` : ''}
                              </Text>
                            </View>
                          ) : (
                            <View style={{ backgroundColor: '#e2e8f0', paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 5 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#475569' }}>Belum diatur</Text>
                            </View>
                          )}
                        </View>
                        <View style={[styles.infoBoxBody, { borderTopColor: '#e2e8f0' }]}>
                          <View style={styles.proctorPointItem}>
                            <Text style={styles.proctorBullet}>•</Text>
                            <Text style={[styles.proctorPointText, jadwal.pengawas_nama ? { fontWeight: '600', color: '#1e293b' } : { color: '#64748b' }]}>
                              {jadwal.pengawas_nama || 'Belum diatur'}
                            </Text>
                          </View>
                        </View>
                      </>
                    ) : (
                      <>
                        <TouchableOpacity
                          activeOpacity={0.75}
                          onPress={() => togglePengawasCard(jadwal.id)}
                          style={styles.infoBoxHeader}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                            <UserCheck size={12} color="#0f766e" />
                            <Text style={styles.proctorListTitle}>Pengawas Ruangan</Text>
                            <View style={{ backgroundColor: '#ccfbf1', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#0f766e' }}>
                                {jadwal.ruang_nama
                                  ? `${jadwal.ruang_nama}${jadwal.nomor_meja ? ` • Meja #${jadwal.nomor_meja}` : ''}`
                                  : `${pengawasRows.length} Ruang`}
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
                          <View style={[styles.infoBoxBody, { borderTopColor: '#e2e8f0' }]}>
                            {pengawasRows.map((rp, idx) => (
                              <View key={idx} style={styles.proctorPointItem}>
                                <Text style={styles.proctorBullet}>•</Text>
                                <Text style={styles.proctorPointText}>
                                  <Text style={{ fontWeight: '700', color: '#1e293b' }}>{rp.nama_ruang}: </Text>
                                  {rp.guru_nama}
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </>
                    )}
                  </View>

                  {/* Action or Result Box */}
                  {isSelesai ? (() => {
                    const kkmMapel = kkmMap[String(jadwal.mapel_id)] ?? DEFAULT_CBT_KKM;
                    const hasScore = showHasil && sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined;
                    const numericScore = hasScore ? Number(sesi.nilai_akhir) : null;
                    const isLulus = hasScore && numericScore !== null ? numericScore >= kkmMapel : null;
                    const isBelumTuntas = hasScore && numericScore !== null ? numericScore < kkmMapel : false;

                    return (
                    <View style={{ gap: 6, marginTop: 4 }}>
                      <View
                        style={[
                          styles.resultBox,
                          { marginTop: 0, flexWrap: 'wrap', gap: 6 },
                          isBelumTuntas
                            ? { backgroundColor: '#fff1f2', borderColor: '#fda4af' }
                            : { backgroundColor: '#ecfdf5', borderColor: '#86efac' },
                        ]}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {isBelumTuntas ? (
                            <AlertCircle size={16} color="#e11d48" />
                          ) : (
                            <Award size={16} color="#16a34a" />
                          )}
                          <Text
                            style={[
                              styles.resultLabel,
                              isBelumTuntas ? { color: '#9f1239' } : { color: '#065f46' },
                            ]}
                          >
                            Ujian Selesai Dikumpulkan
                          </Text>
                          {sesi?.is_remedial && (
                            <View style={{ backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#92400e' }}>REMEDIAL</Text>
                            </View>
                          )}
                          {sesi?.is_susulan && !sesi?.is_remedial && (
                            <View style={{ backgroundColor: '#ffe4e6', borderWidth: 1, borderColor: '#fda4af', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#9f1239' }}>SUSULAN</Text>
                            </View>
                          )}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5, justifyContent: 'flex-end' }}>
                          {hasScore && numericScore !== null && (
                            <>
                              <View
                                style={{
                                  backgroundColor: '#ffffff',
                                  borderWidth: 1,
                                  borderColor: isBelumTuntas ? '#fecdd3' : '#a7f3d0',
                                  paddingHorizontal: 8,
                                  paddingVertical: 2,
                                  borderRadius: 7,
                                }}
                              >
                                <Text
                                  style={[
                                    styles.resultScore,
                                    { fontSize: 12 },
                                    isBelumTuntas ? { color: '#9f1239' } : { color: '#065f46' },
                                  ]}
                                >
                                  Nilai: {numericScore.toFixed(1)}
                                </Text>
                              </View>
                              <View
                                style={{
                                  backgroundColor: '#ffffff',
                                  borderWidth: 1,
                                  borderColor: '#cbd5e1',
                                  paddingHorizontal: 7,
                                  paddingVertical: 2,
                                  borderRadius: 7,
                                }}
                              >
                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#334155' }}>
                                  KKM: {kkmMapel}
                                </Text>
                              </View>
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 3,
                                  backgroundColor: isLulus ? '#059669' : '#e11d48',
                                  paddingHorizontal: 7,
                                  paddingVertical: 2.5,
                                  borderRadius: 7,
                                }}
                              >
                                {isLulus ? (
                                  <CheckCircle2 size={10.5} color="#ffffff" />
                                ) : (
                                  <XCircle size={10.5} color="#ffffff" />
                                )}
                                <Text style={{ fontSize: 10, fontWeight: '900', color: '#ffffff', letterSpacing: 0.4 }}>
                                  {isLulus ? 'LULUS' : 'BELUM TUNTAS'}
                                </Text>
                              </View>
                            </>
                          )}
                          {showRanking && rankInfo && (
                            <>
                              <View style={{ backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7 }}>
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#92400e' }}>
                                  {rankInfo.angkatanRank !== null
                                    ? `Rombel #${rankInfo.rombelRank}/${rankInfo.rombelTotal}`
                                    : `Peringkat #${rankInfo.rombelRank}/${rankInfo.rombelTotal}`}
                                </Text>
                              </View>
                              {rankInfo.angkatanRank !== null && (
                                <View style={{ backgroundColor: '#e0e7ff', borderWidth: 1, borderColor: '#a5b4fc', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7 }}>
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#3730a3' }}>
                                    Angkatan #{rankInfo.angkatanRank}/{rankInfo.angkatanTotal}
                                  </Text>
                                </View>
                              )}
                            </>
                          )}
                        </View>
                      </View>

                      {canJoinRemedial && (
                        <TouchableOpacity
                          style={[
                            styles.actionBtn,
                            { backgroundColor: '#d97706', marginTop: 0 },
                          ]}
                          onPress={() => handleStartExam(jadwal, 'remedial')}
                        >
                          <RotateCcw size={14} color="#ffffff" />
                          <Text style={styles.actionBtnText}>
                            Ikuti Ujian Remedial
                          </Text>
                        </TouchableOpacity>
                      )}

                      {(showHasil || showKesalahan) ? (
                        <TouchableOpacity
                          style={styles.reviewBtn}
                          onPress={() => handleOpenReviewModal(jadwal, sesi)}
                        >
                          <FileText size={13} color="#3740A1" />
                          <Text style={styles.reviewBtnText}>
                            {showKesalahan && showHasil
                              ? 'Lihat Hasil & Koreksian Soal'
                              : showKesalahan
                              ? 'Lihat Daftar Kesalahan Soal'
                              : 'Lihat Ringkasan Nilai'}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={{ backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingVertical: 6, paddingHorizontal: 8 }}>
                          <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'center' }}>
                            Nilai dan koreksi soal disembunyikan sesuai pengaturan ujian.
                          </Text>
                        </View>
                      )}
                    </View>
                    );
                  })() : isLewatWaktu ? (
                    <View style={[styles.actionBtn, { backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0', marginTop: 4 }]}>
                      <Lock size={13} color="#94a3b8" />
                      <Text style={[styles.actionBtnText, { color: '#94a3b8' }]}>
                        Waktu Ujian Telah Berakhir ({jamSelesaiStr} WIB)
                      </Text>
                    </View>
                  ) : isBelumMulai ? (
                    <View style={[styles.actionBtn, { backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0', marginTop: 4 }]}>
                      <Lock size={13} color="#94a3b8" />
                      <Text style={[styles.actionBtnText, { color: '#94a3b8' }]}>
                        Ujian Dimulai Pukul {jamMulaiStr} WIB
                      </Text>
                    </View>
                  ) : showKisiShortcut && canStartOrContinue ? (
                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        style={[styles.actionBtnHalf, { backgroundColor: '#7c3aed' }]}
                        onPress={() => setSelectedKisiPreview(matchedKisi!)}
                      >
                        <ClipboardList size={13} color="#fff" />
                        <Text style={styles.actionBtnText}>
                          Kisi-Kisi ({matchedKisi!.kisiKisi?.items?.length || 0})
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.actionBtnHalf,
                          canJoinSusulan
                            ? { backgroundColor: '#e11d48' }
                            : isMengerjakan
                            ? styles.actionBtnResume
                            : styles.actionBtnStart,
                        ]}
                        onPress={() => handleStartExam(jadwal, canJoinSusulan ? 'susulan' : '')}
                      >
                        {canJoinSusulan ? (
                          <CalendarClock size={13} color="#fff" />
                        ) : (
                          <PlayCircle size={13} color="#fff" />
                        )}
                        <Text style={styles.actionBtnText}>
                          {canJoinSusulan
                            ? 'Ikuti Susulan'
                            : isMengerjakan
                            ? sesi?.is_remedial
                              ? 'Lanjutkan Remedial'
                              : sesi?.is_susulan
                              ? 'Lanjutkan Susulan'
                              : 'Lanjutkan Ujian'
                            : 'Mulai Ujian'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[
                        styles.actionBtn,
                        { marginTop: 4 },
                        isDiblokir
                          ? { backgroundColor: '#dc2626' }
                          : canJoinSusulan
                          ? { backgroundColor: '#e11d48' }
                          : isMengerjakan
                          ? styles.actionBtnResume
                          : styles.actionBtnStart
                      ]}
                      onPress={() => handleStartExam(jadwal, canJoinSusulan ? 'susulan' : '')}
                    >
                      {isDiblokir ? (
                        <>
                          <ShieldAlert size={14} color="#fff" />
                          <Text style={styles.actionBtnText}>Akses Terblokir • Lihat Status</Text>
                        </>
                      ) : canJoinSusulan ? (
                        <>
                          <CalendarClock size={14} color="#fff" />
                          <Text style={styles.actionBtnText}>Ikuti Ujian Susulan</Text>
                        </>
                      ) : (
                        <>
                          <PlayCircle size={14} color="#fff" />
                          <Text style={styles.actionBtnText}>
                            {isMengerjakan
                              ? sesi?.is_remedial
                                ? 'Lanjutkan Ujian Remedial'
                                : sesi?.is_susulan
                                ? 'Lanjutkan Ujian Susulan'
                                : 'Lanjutkan Pengerjaan'
                              : 'Mulai Kerjakan Ujian'}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}

                  {/* Pintasan Kisi-Kisi Ujian jika belum ditampilkan sejajar tombol Mulai */}
                  {showKisiShortcut && !canStartOrContinue && (
                    <TouchableOpacity
                      onPress={() => setSelectedKisiPreview(matchedKisi!)}
                      style={{
                        marginTop: 5,
                        backgroundColor: '#ECEEFF',
                        borderWidth: 1,
                        borderColor: '#c7d2fe',
                        borderRadius: 8,
                        paddingVertical: 7,
                        paddingHorizontal: 10,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                      }}
                    >
                      <ClipboardList size={13} color="#1E257F" />
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1E257F' }}>
                        Lihat Kisi-Kisi ({matchedKisi!.kisiKisi?.items?.length || 0} Materi)
                      </Text>
                    </TouchableOpacity>
                  )}

                  {/* Baris Paling Bawah (Selaras Card Jadwal CBT Guru): Keterangan Jumlah Soal */}
                  <View style={styles.cardFooterRow}>
                    <FileQuestion size={12} color="#7c3aed" />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <MobileMarqueeText
                        text={soalSummaryText}
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: hasBankSoal ? '#475569' : '#e11d48',
                        }}
                      />
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* MODAL PREVIEW KISI-KISI UJIAN SISWA */}
      <Modal
        visible={Boolean(selectedKisiPreview)}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedKisiPreview(null)}
      >
        {selectedKisiPreview && (
          <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.62)', justifyContent: 'flex-end' }}>
            <View style={{ height: '86%', backgroundColor: '#F8F9FA', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' }}>
              <LinearGradient
                colors={['#1E257F', '#2f38a8']}
                style={{ paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: '#84D43F', textTransform: 'uppercase' }}>
                    Kisi-Kisi {selectedKisiPreview.jenisUjian} • Kelas {selectedKisiPreview.tingkatKelas}
                  </Text>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#ffffff' }} numberOfLines={1}>
                    {selectedKisiPreview.namaMapel}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setSelectedKisiPreview(null)}
                  style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}
                >
                  <X size={18} color="#ffffff" />
                </TouchableOpacity>
              </LinearGradient>

              <ScrollView contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 28 }}>
                {selectedKisiPreview.kisiKisi?.ringkasan ? (
                  <View style={{ backgroundColor: '#ECEEFF', borderRadius: 12, padding: 11 }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#1E257F', marginBottom: 3 }}>Ringkasan Materi</Text>
                    <Text style={{ fontSize: 12, color: '#1e293b', lineHeight: 17 }}>{selectedKisiPreview.kisiKisi.ringkasan}</Text>
                  </View>
                ) : null}

                {(selectedKisiPreview.kisiKisi?.items || []).map((p, idx) => (
                  <View key={p.id || idx} style={{ backgroundColor: '#ffffff', borderRadius: 13, padding: 12, borderWidth: 1, borderColor: '#E2E8F0', gap: 5 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#1E257F' }}>
                      {idx + 1}. {p.materi}
                    </Text>
                    <Text style={{ fontSize: 12, color: '#334155', lineHeight: 18 }}>{p.indikator}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 2 }}>
                      <View style={{ backgroundColor: '#ECEEFF', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                        <Text style={{ fontSize: 10, fontWeight: '800', color: '#1E257F' }}>{p.bentuk_soal}</Text>
                      </View>
                      {(() => {
                        const diff = normalizeDifficultyLevel(p.level_kognitif);
                        return (
                          <View
                            style={{
                              backgroundColor: diff === 'Susah' ? '#ffe4e6' : diff === 'Mudah' ? '#dcfce7' : '#fef3c7',
                              paddingHorizontal: 7,
                              paddingVertical: 2,
                              borderRadius: 6,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 10,
                                fontWeight: '800',
                                color: diff === 'Susah' ? '#be123c' : diff === 'Mudah' ? '#15803d' : '#b45309',
                              }}
                            >
                              {diff}
                            </Text>
                          </View>
                        );
                      })()}
                      {p.jumlah_soal > 0 && (
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748b', marginLeft: 'auto' }}>± {p.jumlah_soal} soal</Text>
                      )}
                    </View>
                  </View>
                ))}

                {selectedKisiPreview.kisiKisi?.tips_belajar?.length > 0 && (
                  <View style={{ backgroundColor: '#fffbeb', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#fde68a', gap: 4 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Lightbulb size={14} color="#d97706" />
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400e' }}>Tips Belajar</Text>
                    </View>
                    {selectedKisiPreview.kisiKisi.tips_belajar.map((t, i) => (
                      <Text key={i} style={{ fontSize: 12, color: '#78350f', lineHeight: 17 }}>• {t}</Text>
                    ))}
                  </View>
                )}
              </ScrollView>

              <View
                style={{
                  backgroundColor: '#ffffff',
                  borderTopWidth: 1,
                  borderTopColor: '#E2E8F0',
                  paddingHorizontal: 12,
                  paddingTop: 12,
                  paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 24) + 12,
                  flexDirection: 'row',
                  gap: 8,
                }}
              >
                <TouchableOpacity
                  onPress={() => {
                    const id = String(selectedKisiPreview.bankId);
                    setSelectedKisiPreview(null);
                    router.push({ pathname: '/kisi-kisi-ujian' as any, params: { bankId: id } });
                  }}
                  style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: '#ECEEFF', alignItems: 'center' }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#1E257F' }}>Semua Kisi-Kisi</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setSelectedKisiPreview(null)}
                  style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: '#1E257F', alignItems: 'center' }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#ffffff' }}>Tutup</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </Modal>

      {/* ========================================================
          MODAL REVIEW HASIL KOREKSIAN UJIAN SISWA (READ-ONLY)
      ======================================================== */}
      <Modal
        visible={isReviewModalOpen}
        animationType="slide"
        onRequestClose={() => setIsReviewModalOpen(false)}
      >
        {(() => {
          const showModalHasil = Boolean(settingsUjian?.tampilkan_hasil);
          const showModalRanking = Boolean(settingsUjian?.tampilkan_ranking);
          const showModalKesalahan = Boolean(settingsUjian?.tampilkan_kesalahan);
          const modalRankInfo = selectedReviewJadwal ? rankingMap[selectedReviewJadwal.id] : null;
          const modalKkm = selectedReviewJadwal
            ? kkmMap[String(selectedReviewJadwal.mapel_id)] ?? DEFAULT_CBT_KKM
            : DEFAULT_CBT_KKM;
          const modalHasScore =
            showModalHasil &&
            selectedReviewSesi?.nilai_akhir !== null &&
            selectedReviewSesi?.nilai_akhir !== undefined;
          const modalNumericScore = modalHasScore ? Number(selectedReviewSesi.nilai_akhir) : null;
          const modalIsLulus =
            modalHasScore && modalNumericScore !== null ? modalNumericScore >= modalKkm : null;
          const isSoalSalah = (s: any) => {
            if (s.jenis_soal === 'pg' || s.jenis_soal === 'isian') return !s.is_benar;
            const bobot = Number(s.bobot_nilai || 1);
            return Number(s.skor_diperoleh || 0) < bobot * 0.6;
          };
          const wrongSoalList = reviewSoalList.filter(isSoalSalah);

          return (
        <View style={styles.modalContainer}>
          {/* Header Modal */}
          <LinearGradient colors={['#3740A1', '#1E257F']} style={styles.modalHeader}>
            <View style={styles.modalHeaderTop}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={styles.modalIconWrap}>
                  <FileText size={20} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>
                    {showModalKesalahan ? 'Lembar Hasil Koreksi' : 'Ringkasan Hasil Ujian'}
                  </Text>
                  <Text style={styles.modalSubtitle} numberOfLines={1}>
                    {selectedReviewJadwal?.data_mapel?.nama_mapel || selectedReviewJadwal?.nama_ujian}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setIsReviewModalOpen(false)}
              >
                <X size={20} color="#fff" />
              </TouchableOpacity>
            </View>

            {/* Score Overview Cards (Hanya jika tampilkan_hasil aktif) */}
            {showModalHasil && (
              <>
                <View style={styles.scoreCardsRow}>
                  <View
                    style={[
                      styles.scoreCard,
                      modalIsLulus === false
                        ? { backgroundColor: '#ffe4e6', borderColor: '#fda4af' }
                        : { backgroundColor: '#dcfce7', borderColor: '#86efac' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.scoreCardLabel,
                        { color: modalIsLulus === false ? '#9f1239' : '#166534' },
                      ]}
                    >
                      NILAI AKHIR
                    </Text>
                    <Text
                      style={[
                        styles.scoreCardValue,
                        { color: modalIsLulus === false ? '#881337' : '#14532d' },
                      ]}
                    >
                      {modalHasScore && modalNumericScore !== null ? modalNumericScore.toFixed(1) : '-'}
                    </Text>
                  </View>

                  <View style={styles.scoreCard}>
                    <Text style={styles.scoreCardLabel}>PG (/100)</Text>
                    <Text style={styles.scoreCardValue}>
                      {selectedReviewSesi?.skor_pg !== null && selectedReviewSesi?.skor_pg !== undefined
                        ? Number(selectedReviewSesi.skor_pg).toFixed(0)
                        : '0'}
                    </Text>
                  </View>

                  <View style={styles.scoreCard}>
                    <Text style={styles.scoreCardLabel}>ISIAN (/100)</Text>
                    <Text style={styles.scoreCardValue}>
                      {selectedReviewSesi?.skor_isian !== null && selectedReviewSesi?.skor_isian !== undefined
                        ? Number(selectedReviewSesi.skor_isian).toFixed(0)
                        : '0'}
                    </Text>
                  </View>

                  <View style={styles.scoreCard}>
                    <Text style={styles.scoreCardLabel}>ESAI (/100)</Text>
                    <Text style={styles.scoreCardValue}>
                      {selectedReviewSesi?.skor_esai !== null && selectedReviewSesi?.skor_esai !== undefined
                        ? Number(selectedReviewSesi.skor_esai).toFixed(0)
                        : '0'}
                    </Text>
                  </View>
                </View>

                {modalHasScore && (
                  <View
                    style={{
                      marginTop: 8,
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: modalIsLulus ? '#dcfce7' : '#ffe4e6',
                      borderWidth: 1,
                      borderColor: modalIsLulus ? '#86efac' : '#fda4af',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: '700',
                        color: modalIsLulus ? '#166534' : '#9f1239',
                      }}
                    >
                      KKM Mapel: {modalKkm}
                    </Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        backgroundColor: modalIsLulus ? '#059669' : '#e11d48',
                        paddingHorizontal: 8,
                        paddingVertical: 2.5,
                        borderRadius: 7,
                      }}
                    >
                      {modalIsLulus ? (
                        <CheckCircle2 size={11} color="#ffffff" />
                      ) : (
                        <XCircle size={11} color="#ffffff" />
                      )}
                      <Text style={{ fontSize: 10.5, fontWeight: '900', color: '#ffffff', letterSpacing: 0.4 }}>
                        {modalIsLulus ? 'LULUS' : 'BELUM TUNTAS'}
                      </Text>
                    </View>
                  </View>
                )}
              </>
            )}

            {/* Ranking Banner (Hanya jika tampilkan_ranking aktif: Rombel + Angkatan bila >1 rombel) */}
            {showModalRanking && modalRankInfo && (
              <View style={{ marginTop: 10, gap: 6 }}>
                <View
                  style={{
                    backgroundColor: 'rgba(254, 243, 199, 0.95)',
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <Award size={16} color="#b45309" />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#92400e' }}>
                      Peringkat Rombel ({modalRankInfo.rombelLabel})
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12.5, fontWeight: '900', color: '#78350f' }}>
                    #{modalRankInfo.rombelRank} / {modalRankInfo.rombelTotal}
                  </Text>
                </View>
                {modalRankInfo.angkatanRank !== null && (
                  <View
                    style={{
                      backgroundColor: 'rgba(224, 231, 255, 0.96)',
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Award size={16} color="#4338ca" />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#312e81' }}>
                        Peringkat {modalRankInfo.angkatanLabel}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12.5, fontWeight: '900', color: '#1e1b4b' }}>
                      #{modalRankInfo.angkatanRank} / {modalRankInfo.angkatanTotal}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* Filter Tabs in Modal (Hanya jika tampilkan_kesalahan aktif) */}
            {showModalKesalahan && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.modalTabsScroll} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                <TouchableOpacity
                  style={[styles.modalTabBtn, reviewTabFilter === 'all' && styles.modalTabBtnActive]}
                  onPress={() => setReviewTabFilter('all')}
                >
                  <Text style={[styles.modalTabText, reviewTabFilter === 'all' && styles.modalTabTextActive]}>
                    Semua ({reviewSoalList.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.modalTabBtn,
                    reviewTabFilter === 'salah' && { backgroundColor: '#dc2626' }
                  ]}
                  onPress={() => setReviewTabFilter('salah')}
                >
                  <Text style={[styles.modalTabText, reviewTabFilter === 'salah' && styles.modalTabTextActive]}>
                    Salah ({wrongSoalList.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalTabBtn, reviewTabFilter === 'pg' && styles.modalTabBtnActive]}
                  onPress={() => setReviewTabFilter('pg')}
                >
                  <Text style={[styles.modalTabText, reviewTabFilter === 'pg' && styles.modalTabTextActive]}>
                    PG ({reviewSoalList.filter((s: any) => s.jenis_soal === 'pg').length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalTabBtn, reviewTabFilter === 'isian' && styles.modalTabBtnActive]}
                  onPress={() => setReviewTabFilter('isian')}
                >
                  <Text style={[styles.modalTabText, reviewTabFilter === 'isian' && styles.modalTabTextActive]}>
                    Isian ({reviewSoalList.filter((s: any) => s.jenis_soal === 'isian').length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalTabBtn, reviewTabFilter === 'esai' && styles.modalTabBtnActive]}
                  onPress={() => setReviewTabFilter('esai')}
                >
                  <Text style={[styles.modalTabText, reviewTabFilter === 'esai' && styles.modalTabTextActive]}>
                    Esai ({reviewSoalList.filter((s: any) => s.jenis_soal === 'esai').length})
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </LinearGradient>

          {/* Modal Content - Question List */}
          {!showModalKesalahan ? (
            <View style={styles.centerBox}>
              <FileText size={42} color="#94a3b8" />
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#1e293b', marginTop: 12, textAlign: 'center' }}>
                Rincian Butir Soal &amp; Kunci Disembunyikan
              </Text>
              <Text style={{ fontSize: 12.5, color: '#64748b', marginTop: 6, textAlign: 'center', lineHeight: 18 }}>
                Pengaturan &quot;Tampilkan Kesalahan&quot; sedang nonaktif sehingga daftar butir soal salah dan kunci jawaban tidak ditampilkan.
              </Text>
              <TouchableOpacity
                style={[styles.closeBottomBtn, { marginTop: 18 }]}
                onPress={() => setIsReviewModalOpen(false)}
              >
                <Text style={styles.closeBottomBtnText}>Tutup</Text>
              </TouchableOpacity>
            </View>
          ) : reviewLoading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color="#3740A1" />
              <Text style={styles.loadingText}>Memuat lembar koreksi...</Text>
            </View>
          ) : (
            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent}>
              {/* Ringkasan Nomor Butir Salah */}
              <View
                style={{
                  backgroundColor: wrongSoalList.length > 0 ? '#fef2f2' : '#ecfdf5',
                  borderWidth: 1,
                  borderColor: wrongSoalList.length > 0 ? '#fecaca' : '#a7f3d0',
                  borderRadius: 12,
                  padding: 12,
                  marginBottom: 4,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: wrongSoalList.length > 0 ? '#991b1b' : '#065f46' }}>
                  {wrongSoalList.length > 0
                    ? `Butir Salah (${wrongSoalList.length}): No. ${wrongSoalList.map((w: any) => w.nomor_urut).join(', ')}`
                    : 'Tidak ada butir soal yang salah (Sempurna!).'}
                </Text>
              </View>

              {reviewSoalList
                .filter((s: any) =>
                  reviewTabFilter === 'all'
                    ? true
                    : reviewTabFilter === 'salah'
                    ? isSoalSalah(s)
                    : s.jenis_soal === reviewTabFilter
                )
                .map((soal: any) => {
                  const isPg = soal.jenis_soal === 'pg';
                  const isIsian = soal.jenis_soal === 'isian';
                  const isEsai = soal.jenis_soal === 'esai';

                  return (
                    <View key={soal.id} style={styles.reviewCard}>
                      {/* Header Soal */}
                      <View style={styles.reviewCardHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <View style={styles.soalNumBadge}>
                            <Text style={styles.soalNumBadgeText}>{soal.nomor_urut}</Text>
                          </View>
                          <View style={[styles.soalTypeBadge, isPg ? styles.typePg : isIsian ? styles.typeIsian : styles.typeEsai]}>
                            <Text style={styles.soalTypeBadgeText}>
                              {isPg ? 'Pilihan Ganda' : isIsian ? 'Isian Singkat' : 'Esai'}
                            </Text>
                          </View>
                          {showModalHasil && <Text style={styles.bobotText}>Bobot: {soal.bobot_nilai} Poin</Text>}
                        </View>

                        {/* Status Koreksi Badge */}
                        {isPg || isIsian ? (
                          soal.jawaban_siswa ? (
                            soal.is_benar ? (
                              <View style={[styles.statusPill, { backgroundColor: '#dcfce7' }]}>
                                <CheckCircle2 size={13} color="#16a34a" />
                                <Text style={[styles.statusPillText, { color: '#16a34a' }]}>
                                  {showModalHasil ? `Benar (+${Number(soal.bobot_nilai).toFixed(1)})` : 'Benar'}
                                </Text>
                              </View>
                            ) : (
                              <View style={[styles.statusPill, { backgroundColor: '#fee2e2' }]}>
                                <XCircle size={13} color="#dc2626" />
                                <Text style={[styles.statusPillText, { color: '#dc2626' }]}>
                                  {showModalHasil ? 'Salah (0)' : 'Salah'}
                                </Text>
                              </View>
                            )
                          ) : (
                            <View style={[styles.statusPill, { backgroundColor: '#f1f5f9' }]}>
                              <Text style={[styles.statusPillText, { color: '#64748b' }]}>
                                {showModalHasil ? 'Kosong (0)' : 'Kosong'}
                              </Text>
                            </View>
                          )
                        ) : showModalHasil ? (
                          <View style={[styles.statusPill, { backgroundColor: '#f3e8ff' }]}>
                            <Text style={[styles.statusPillText, { color: '#7e22ce' }]}>
                              Skor: {Number(soal.skor_diperoleh || 0).toFixed(1)}/{Number(soal.bobot_nilai).toFixed(1)}
                            </Text>
                          </View>
                        ) : (
                          <View style={[styles.statusPill, { backgroundColor: '#f3e8ff' }]}>
                            <Text style={[styles.statusPillText, { color: '#7e22ce' }]}>
                              {isSoalSalah(soal) ? 'Perlu Perbaikan' : 'Sudah Tepat'}
                            </Text>
                          </View>
                        )}
                      </View>

                      {/* Teks Pertanyaan */}
                      <Text style={styles.reviewPertanyaan}>{soal.pertanyaan}</Text>

                      {/* Gambar Soal jika ada (Lebar Penuh + Tap Zoom) */}
                      {soal.gambar_url && (
                        <CbtZoomableImage
                          uri={soal.gambar_url}
                          caption={`Gambar Soal No. ${soal.nomor_urut}`}
                          borderRadius={10}
                          style={{ marginVertical: 8 }}
                        />
                      )}

                      {/* Opsi Pilihan Ganda */}
                      {isPg && Array.isArray(soal.opsi_jawaban) && (
                        <View style={{ gap: 8, marginTop: 8 }}>
                          {soal.opsi_jawaban.map((op: any) => {
                            const isChosen = String(soal.jawaban_siswa || '').trim().toUpperCase() === String(op.id).toUpperCase();
                            const isKey = String(soal.kunci_jawaban || '').trim().toUpperCase() === String(op.id).toUpperCase();

                            let cardStyle = styles.opsiCardNeutral;
                            let textStyle = styles.opsiTextNeutral;
                            let badgeLabel = null;

                            if (isChosen && isKey) {
                              cardStyle = styles.opsiCardCorrect;
                              textStyle = styles.opsiTextCorrect;
                              badgeLabel = 'Jawaban Kamu (Benar) ✓';
                            } else if (isChosen && !isKey) {
                              cardStyle = styles.opsiCardWrong;
                              textStyle = styles.opsiTextWrong;
                              badgeLabel = 'Jawaban Kamu (Salah) ✗';
                            } else if (!isChosen && isKey) {
                              cardStyle = styles.opsiCardKey;
                              textStyle = styles.opsiTextKey;
                              badgeLabel = 'Kunci Jawaban';
                            }

                            return (
                              <View key={op.id} style={[styles.opsiCard, cardStyle]}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                                  <View style={[styles.opsiLetterCircle, isChosen && isKey ? { backgroundColor: '#16a34a' } : isChosen ? { backgroundColor: '#dc2626' } : isKey ? { backgroundColor: '#22c55e' } : { backgroundColor: '#cbd5e1' }]}>
                                    <Text style={styles.opsiLetterText}>{op.id}</Text>
                                  </View>
                                  <Text style={[styles.opsiText, textStyle]}>{op.text}</Text>
                                </View>
                                {badgeLabel && (
                                  <View style={[styles.opsiBadgePill, isChosen && isKey ? { backgroundColor: '#bbf7d0' } : isChosen ? { backgroundColor: '#fecaca' } : { backgroundColor: '#dcfce7' }]}>
                                    <Text style={[styles.opsiBadgePillText, isChosen && isKey ? { color: '#166534' } : isChosen ? { color: '#991b1b' } : { color: '#15803d' }]}>
                                      {badgeLabel}
                                    </Text>
                                  </View>
                                )}
                              </View>
                              {op.gambar_url && (
                                <CbtZoomableImage
                                  uri={op.gambar_url}
                                  caption={`Gambar Pilihan ${op.id} (Soal No. ${soal.nomor_urut})`}
                                  borderRadius={8}
                                  compact
                                  style={{ marginTop: 6 }}
                                />
                              )}
                            </View>
                            );
                          })}
                        </View>
                      )}

                      {/* Isian Singkat */}
                      {isIsian && (
                        <View style={{ gap: 8, marginTop: 8 }}>
                          <View style={[styles.isianBox, soal.is_benar ? { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' } : { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
                            <Text style={styles.isianBoxLabel}>Jawaban Kamu:</Text>
                            <Text style={[styles.isianBoxValue, soal.is_benar ? { color: '#166534' } : { color: '#991b1b' }]}>
                              {soal.jawaban_siswa || '(Tidak dijawab)'}
                            </Text>
                          </View>
                          <View style={[styles.isianBox, { backgroundColor: '#fffbeb', borderColor: '#fde68a' }]}>
                            <Text style={[styles.isianBoxLabel, { color: '#92400e' }]}>Kunci Jawaban Resmi:</Text>
                            <Text style={[styles.isianBoxValue, { color: '#78350f' }]}>
                              {soal.kunci_jawaban}
                            </Text>
                          </View>
                          {soal.feedback_ai ? (
                            <View style={[styles.isianBox, { backgroundColor: '#f3e8ff', borderColor: '#d8b4fe' }]}>
                              <Text style={[styles.isianBoxLabel, { color: '#581c87' }]}>Evaluasi Koreksi AI:</Text>
                              <Text style={[styles.esaiBoxValue, { color: '#6b21a8' }]}>
                                {soal.feedback_ai}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      )}

                      {/* Esai */}
                      {isEsai && (
                        <View style={{ gap: 8, marginTop: 8 }}>
                          <View style={styles.esaiBox}>
                            <Text style={styles.isianBoxLabel}>Jawaban Uraian Kamu:</Text>
                            <Text style={styles.esaiBoxValue}>
                              {soal.jawaban_siswa || '(Tidak ada jawaban uraian)'}
                            </Text>
                          </View>
                          {soal.rubrik_esai ? (
                            <View style={[styles.esaiBox, { backgroundColor: '#faf5ff', borderColor: '#e9d5ff' }]}>
                              <Text style={[styles.isianBoxLabel, { color: '#6b21a8' }]}>Rubrik Penilaian Guru:</Text>
                              <Text style={[styles.esaiBoxValue, { color: '#581c87' }]}>
                                {soal.rubrik_esai}
                              </Text>
                            </View>
                          ) : null}
                          <View style={[styles.esaiBox, { backgroundColor: '#f3e8ff', borderColor: '#d8b4fe' }]}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                              <Text style={[styles.isianBoxLabel, { color: '#581c87' }]}>Evaluasi Semantik Model AI:</Text>
                              {showModalHasil && soal.skor_ai !== null && soal.skor_ai !== undefined && (
                                <View style={{ backgroundColor: '#e9d5ff', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 }}>
                                  <Text style={{ fontSize: 10, fontWeight: '800', color: '#581c87' }}>
                                    Skor AI: {soal.skor_ai} Poin
                                  </Text>
                                </View>
                              )}
                            </View>
                            <Text style={[styles.esaiBoxValue, { color: '#6b21a8' }]}>
                              {soal.feedback_ai || (showModalHasil && soal.skor_ai !== null && soal.skor_ai !== undefined
                                ? `Model AI mengevaluasi kesesuaian uraian kamu dengan konsep kunci rubrik dan memberikan nilai ${soal.skor_ai} poin.`
                                : 'Model AI mencocokkan kemiripan semantik dengan rubrik penilaian.')}
                            </Text>
                          </View>
                        </View>
                      )}
                    </View>
                  );
                })}
              <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                <Text style={styles.readOnlyNote}>
                  Lembar koreksi ini hanya dapat dilihat (read-only) untuk evaluasi belajar peserta didik.
                </Text>
                <TouchableOpacity
                  style={styles.closeBottomBtn}
                  onPress={() => setIsReviewModalOpen(false)}
                >
                  <Text style={styles.closeBottomBtnText}>Tutup Lembar Koreksi</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}
        </View>
          );
        })()}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#daffcc',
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
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 4,
    marginLeft: 42,
  },
  studentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
    gap: 12,
  },
  studentAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#84D43F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studentAvatarText: {
    color: '#1E257F',
    fontWeight: '700',
    fontSize: 18,
  },
  studentName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
  },
  studentMeta: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 2,
  },
  tabsContainer: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  tabsScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    gap: 8,
  },
  tabBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
  },
  tabBtnActive: {
    backgroundColor: '#3740A1',
  },
  tabText: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '600',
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
    marginTop: 12,
    fontSize: 14,
    color: '#64748b',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 12,
    gap: 8,
    paddingBottom: 32,
  },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 40,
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
    marginTop: 6,
    lineHeight: 18,
  },
  jadwalCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
  },
  jadwalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 4,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 10,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  cardDateTimeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginBottom: 4,
    gap: 8,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  dateTimeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dateTimeDivider: {
    width: 1,
    height: 12,
    backgroundColor: '#cbd5e1',
  },
  dateTimeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  proctorListBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    marginBottom: 4,
    overflow: 'hidden',
  },
  infoBoxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 6,
  },
  infoBoxBody: {
    paddingHorizontal: 10,
    paddingBottom: 6,
    paddingTop: 4,
    borderTopWidth: 1,
  },
  proctorListTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f766e',
  },
  proctorPointItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 1,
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
  resultBox: {
    marginTop: 6,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resultLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#16a34a',
  },
  resultScore: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#15803d',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
  },
  actionBtnHalf: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 4,
  },
  actionBtnStart: {
    backgroundColor: '#2a2c87',
  },
  actionBtnResume: {
    backgroundColor: '#d97706',
  },
  actionBtnDisabled: {
    backgroundColor: '#94a3b8',
  },
  actionBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#fff',
  },
  reviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7.5,
    borderRadius: 8,
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  reviewBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#3740A1',
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },

  // Modal Styles
  modalContainer: {
    flex: 1,
    backgroundColor: '#f1f5f9',
  },
  modalHeader: {
    paddingTop: Platform.OS === 'ios' ? 52 : 44,
    paddingBottom: 16,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  modalHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#fff',
  },
  modalSubtitle: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 1,
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreCardsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  scoreCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  scoreCardLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#3740A1',
    textTransform: 'uppercase',
  },
  scoreCardValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 2,
  },
  modalTabsScroll: {
    marginTop: 2,
  },
  modalTabBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  modalTabBtnActive: {
    backgroundColor: '#fff',
  },
  modalTabText: {
    fontSize: 11,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.85)',
  },
  modalTabTextActive: {
    color: '#1E257F',
  },
  modalScroll: {
    flex: 1,
  },
  modalScrollContent: {
    padding: 16,
    gap: 12,
  },
  reviewCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },
  reviewCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  soalNumBadge: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#3740A1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  soalNumBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#fff',
  },
  soalTypeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  typePg: {
    backgroundColor: '#dbeafe',
  },
  typeIsian: {
    backgroundColor: '#fef3c7',
  },
  typeEsai: {
    backgroundColor: '#f3e8ff',
  },
  soalTypeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#1e3a8a',
    textTransform: 'uppercase',
  },
  bobotText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  reviewPertanyaan: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
    lineHeight: 20,
  },
  reviewImage: {
    width: '100%',
    height: 180,
    borderRadius: 8,
    marginVertical: 8,
    backgroundColor: '#f8fafc',
  },
  opsiCard: {
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
  },
  opsiCardNeutral: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  opsiCardCorrect: {
    backgroundColor: '#f0fdf4',
    borderColor: '#86efac',
  },
  opsiCardWrong: {
    backgroundColor: '#fef2f2',
    borderColor: '#fca5a5',
  },
  opsiCardKey: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  opsiLetterCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  opsiLetterText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#fff',
  },
  opsiText: {
    fontSize: 13,
    flex: 1,
  },
  opsiTextNeutral: {
    color: '#475569',
  },
  opsiTextCorrect: {
    color: '#14532d',
    fontWeight: '700',
  },
  opsiTextWrong: {
    color: '#7f1d1d',
    fontWeight: '700',
  },
  opsiTextKey: {
    color: '#166534',
    fontWeight: '600',
  },
  opsiBadgePill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  opsiBadgePillText: {
    fontSize: 9,
    fontWeight: '800',
  },
  opsiImage: {
    width: 120,
    height: 70,
    borderRadius: 6,
    marginTop: 6,
    marginLeft: 28,
  },
  isianBox: {
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
  },
  isianBoxLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    marginBottom: 2,
  },
  isianBoxValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  esaiBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  esaiBoxValue: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 18,
    marginTop: 2,
  },
  readOnlyNote: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 12,
    paddingHorizontal: 20,
  },
  closeBottomBtn: {
    backgroundColor: '#3740A1',
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 12,
  },
  closeBottomBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
});
