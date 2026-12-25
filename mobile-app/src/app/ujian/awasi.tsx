import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
  TextInput,
  Platform,
  Image,
  Dimensions,
  PanResponder,
  Animated,
  Easing,
} from 'react-native';

/**
 * Teks otomatis bergeser kanan-ke-kiri (marquee) di native UI thread HANYA jika melebihi lebar wadahnya.
 */
function MarqueeText({
  text,
  style,
  containerStyle,
}: {
  text: string;
  style?: any;
  containerStyle?: any;
}) {
  const [containerW, setContainerW] = useState(0);
  const [textW, setTextW] = useState(0);
  const translateX = useRef(new Animated.Value(0)).current;
  const isOverflow = containerW > 0 && textW > containerW + 1;

  useEffect(() => {
    translateX.stopAnimation();
    translateX.setValue(0);
    if (!isOverflow) return;
    const distance = textW + 24;
    const duration = Math.max(4000, Math.round(distance * 35));
    const anim = Animated.loop(
      Animated.timing(translateX, {
        toValue: -distance,
        duration,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    anim.start();
    return () => anim.stop();
  }, [isOverflow, textW, text, translateX]);

  return (
    <View
      style={[{ overflow: 'hidden', flexShrink: 1 }, containerStyle]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (Math.abs(w - containerW) > 1) setContainerW(w);
      }}
    >
      {/* Pengukur lebar asli teks tanpa batas baris */}
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} style={{ height: 0, opacity: 0, position: 'absolute' }}>
        <Text
          style={style}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (Math.abs(w - textW) > 1) setTextW(w);
          }}
        >
          {text}
        </Text>
      </ScrollView>

      {isOverflow ? (
        <Animated.View style={{ flexDirection: 'row', transform: [{ translateX }] }}>
          <Text style={[style, { paddingRight: 24 }]} numberOfLines={1}>
            {text}
          </Text>
          <Text style={[style, { paddingRight: 24 }]} numberOfLines={1}>
            {text}
          </Text>
        </Animated.View>
      ) : (
        <Text style={style} numberOfLines={1}>
          {text}
        </Text>
      )}
    </View>
  );
}
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Path } from 'react-native-svg';
import { useLocalSearchParams, router } from 'expo-router';
import {
  ChevronLeft,
  ChevronDown,
  RefreshCw,
  MessageSquare,
  PlusCircle,
  PauseCircle,
  PlayCircle,
  Ban,
  RotateCcw,
  Lock,
  Unlock,
  X,
  Send,
  Plus,
  Pause,
  Play,
  Users,
  Check,
  Building,
  Clock,
  Search,
  Printer,
  FileText,
  PenTool,
} from 'lucide-react-native';
import * as Print from 'expo-print';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../../services/supabaseClient';
import {
  calculateCbtFinalScore,
  resolveCbtSkemaKonversi,
  DEFAULT_CBT_KKM,
  fetchMapelKkm,
} from '../../services/cbt/scoringService';
import {
  evaluateShortAnswer,
  evaluateAnswersBatchWithAI,
  evaluateEssayLocalFallback,
  BatchGradingInputItem,
} from '../../services/cbt/aiGradingService';
import { getSapaanPegawai } from '../../utils/sapaanHelper';
import { autoFinalizeExpiredCbtSessions } from '../../services/cbt/cbtAutoFinalizeService';
import {
  resolveJadwalRemedialSusulanFlags,
  extractRemedialBaseScore,
  countAnsweredQuestions,
  fetchRegularPassingContextForJadwals,
  computeMinRegularPassingScoreFromRows,
  applyRemedialSusulanScoreRule,
} from '../../utils/cbtRemedialSusulanHelper';

function PengawasSignatureCanvas({
  onChange,
  height = 160,
}: {
  onChange: (svgStr: string) => void;
  height?: number;
}) {
  const [paths, setPaths] = useState<string[]>([]);
  const [currentPath, setCurrentPath] = useState('');
  const [canvasWidth, setCanvasWidth] = useState(300);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderGrant: (evt) => {
        const { locationX, locationY } = evt.nativeEvent;
        setCurrentPath(`M ${locationX.toFixed(1)} ${locationY.toFixed(1)}`);
      },
      onPanResponderMove: (evt) => {
        const { locationX, locationY } = evt.nativeEvent;
        setCurrentPath((prev) => `${prev} L ${locationX.toFixed(1)} ${locationY.toFixed(1)}`);
      },
      onPanResponderRelease: () => {
        setCurrentPath((latest) => {
          if (latest) {
            setPaths((prev) => {
              const updated = [...prev, latest];
              const w = canvasWidth > 0 ? canvasWidth : 300;
              const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${height}" width="${w}" height="${height}"><path d="${updated.join(' ')}" stroke="#1e3a8a" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
              onChange(svgStr);
              return updated;
            });
          }
          return '';
        });
      },
    })
  ).current;

  return (
    <View>
      <View
        style={{
          height,
          borderWidth: 1.5,
          borderStyle: 'dashed',
          borderColor: '#cbd5e1',
          borderRadius: 12,
          backgroundColor: '#f8fafc',
          overflow: 'hidden',
        }}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0) setCanvasWidth(w);
        }}
      >
        <View {...panResponder.panHandlers} style={StyleSheet.absoluteFill}>
          <Svg style={StyleSheet.absoluteFill}>
            {paths.map((d, i) => (
              <Path key={i} d={d} stroke="#1e3a8a" strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            ))}
            {currentPath ? (
              <Path d={currentPath} stroke="#1e3a8a" strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            ) : null}
          </Svg>
        </View>
        {paths.length === 0 && !currentPath && (
          <View pointerEvents="none" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 12, color: '#94a3b8' }}>Goreskan tanda tangan di sini</Text>
          </View>
        )}
      </View>
      <TouchableOpacity
        onPress={() => {
          setPaths([]);
          setCurrentPath('');
          onChange('');
        }}
        style={{ alignSelf: 'flex-end', marginTop: 6, paddingHorizontal: 10, paddingVertical: 4 }}
      >
        <Text style={{ fontSize: 11, fontWeight: '700', color: '#dc2626' }}>Hapus / Ulangi TTD</Text>
      </TouchableOpacity>
    </View>
  );
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_WIDTH = (SCREEN_WIDTH - 6) / 2;
const CARD_HEIGHT = Math.round(CARD_WIDTH * 1.42);

export default function UjianAwasi() {
  const insets = useSafeAreaInsets();
  const { jadwalId, ruangId } = useLocalSearchParams<{ jadwalId?: string; ruangId?: string }>();

  const [jadwalList, setJadwalList] = useState<any[]>([]);
  const [selectedJadwalId, setSelectedJadwalId] = useState<string>(jadwalId || '');
  const [selectedJadwal, setSelectedJadwal] = useState<any>(null);
  const [mapelKkm, setMapelKkm] = useState<number>(DEFAULT_CBT_KKM);

  // Ruangan yang aktif diawasi
  const [currentRuangId, setCurrentRuangId] = useState<string>(ruangId && ruangId !== 'semua' ? ruangId : '');
  const [ruangList, setRuangList] = useState<any[]>([]);
  const [availableRuangTabs, setAvailableRuangTabs] = useState<any[]>([]);
  const [isSwitchRuangModalOpen, setIsSwitchRuangModalOpen] = useState(false);

  // Filter Kelas & Mode Remedial/Susulan yang aktif diawasi
  const [selectedKelas, setSelectedKelas] = useState<string>('semua');
  const [modeFilter, setModeFilter] = useState<'semua' | 'remedial_susulan' | 'remedial' | 'susulan'>('semua');
  const [isSwitchKelasModalOpen, setIsSwitchKelasModalOpen] = useState(false);

  // Pencarian nama / NISN siswa
  const [searchQuery, setSearchQuery] = useState('');

  const [sesiList, setSesiList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const hasCompletedInitialLoadRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);

  // Live Video Feed Siswa (Realtime stream)
  const [liveVideoFeeds, setLiveVideoFeeds] = useState<Record<string, any>>({});
  const [studentPresence, setStudentPresence] = useState<Record<string, any>>({});
  const [nowTs, setNowTs] = useState<number>(Date.now());
  const [isGlobalTimerPaused, setIsGlobalTimerPaused] = useState<boolean>(false);

  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const loadTimerSetting = async () => {
      try {
        const { data } = await supabase
          .from('cbt_pengaturan_ujian')
          .select('hentikan_timer')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data) setIsGlobalTimerPaused(Boolean(data.hentikan_timer));
      } catch (_e) {}
    };
    loadTimerSetting();

    const settingChan = supabase
      .channel(`cbt_pengawas_setting_mob_${selectedJadwalId || 'all'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cbt_pengaturan_ujian' },
        (payload: any) => {
          if (payload?.new && payload.new.hentikan_timer !== undefined) {
            setIsGlobalTimerPaused(Boolean(payload.new.hentikan_timer));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(settingChan);
    };
  }, [selectedJadwalId]);

  // Modal Kirim Pesan
  const [isMsgModalOpen, setIsMsgModalOpen] = useState(false);
  const [msgTarget, setMsgTarget] = useState<any>(null); // null = Pesan Massal
  const [pesanTeks, setPesanTeks] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Modal Tambah Waktu Ujian Dinamis
  const [isTimeModalOpen, setIsTimeModalOpen] = useState(false);
  const [timeTargetStudent, setTimeTargetStudent] = useState<any>(null); // null = seluruh siswa aktif
  const [inputMinutes, setInputMinutes] = useState('10');
  const [printingDoc, setPrintingDoc] = useState<'hadir' | 'ba' | null>(null);

  // Tanda Tangan Pengawas Selesai Ujian (3b & 4b)
  const [currentGuru, setCurrentGuru] = useState<any>(null);
  const [isSignModalOpen, setIsSignModalOpen] = useState(false);
  const [signCatatan, setSignCatatan] = useState(
    'Pelaksanaan ujian CBT berlangsung tertib, aman, dan terkendali.'
  );
  const [signSvgData, setSignSvgData] = useState('');
  const [savingSign, setSavingSign] = useState(false);

  useEffect(() => {
    const loadGuruSession = async () => {
      try {
        const s = (await AsyncStorage.getItem('user_guru')) || (await AsyncStorage.getItem('user'));
        if (s) setCurrentGuru(JSON.parse(s));
      } catch {}
    };
    loadGuruSession();
  }, []);

  useEffect(() => {
    fetchJadwalList();
  }, []);

  useEffect(() => {
    if (selectedJadwalId) {
      fetchSesiData(selectedJadwalId, currentRuangId);
      const cleanup = setupRealtime(selectedJadwalId);
      return cleanup;
    }
  }, [selectedJadwalId, currentRuangId]);

  const fetchJadwalList = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('cbt_jadwal_ujian')
        .select(`
          *,
          data_mapel(nama_mapel),
          data_kelas(nama_kelas),
          data_ruang(id, nama_ruang),
          pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama)
        `)
        .order('tanggal_ujian', { ascending: false });

      if (error) throw error;
      setJadwalList(data || []);

      const chosen = selectedJadwalId || (data && data[0]?.id) || '';
      setSelectedJadwalId(String(chosen));
      if (data) {
        setSelectedJadwal(data.find((j: any) => String(j.id) === String(chosen)) || null);
      }
      if (!chosen) {
        hasCompletedInitialLoadRef.current = true;
        setInitialLoading(false);
        setLoading(false);
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal memuat jadwal ujian.');
      hasCompletedInitialLoadRef.current = true;
      setInitialLoading(false);
      setLoading(false);
    }
  };

  /**
   * Logika Penentuan Ruangan Siswa (Sesuai instruksi):
   * 1. Cek terlebih dahulu ke pengaturan ruang ujian pada halaman jadwal ujian (cbt_peserta_ruang).
   * 2. Untuk pengaturan ruangan default: mengecek kelas siswa (data_siswa.kelas),
   *    sesuaikan ruangannya dengan melihat data kelas pada database (data_kelas.ruang_id).
   * 3. Tampilkan siswanya pada ruangan pada halaman pengawasan tersebut.
   */
  const fetchSesiData = async (jId: string, targetRuangId?: string) => {
    try {
      const activeRId = targetRuangId !== undefined ? targetRuangId : currentRuangId;

      // Selesaikan otomatis sesi lama pada jadwal ini yang sudah melewati batas (18.00 WIB fleksibel / jam_selesai ketat)
      await autoFinalizeExpiredCbtSessions(supabase, { jadwalId: jId });

      const [jadwalRes, ruangRes, kelasRes, pRuangRes, siswaRes, sesiRes] = await Promise.all([
        supabase
          .from('cbt_jadwal_ujian')
          .select(`
            *,
            data_mapel(nama_mapel),
            data_kelas(id, nama_kelas),
            data_ruang(id, nama_ruang),
            pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama)
          `)
          .eq('id', jId)
          .single(),
        supabase.from('data_ruang').select('id, nama_ruang, kode_ruang').order('id'),
        supabase.from('data_kelas').select('id, nama_kelas, ruang_id, data_ruang(nama_ruang)').order('id'),
        supabase.from('cbt_peserta_ruang').select('siswa_id, ruang_id, nomor_meja, data_ruang(nama_ruang)').eq('jadwal_id', jId),
        supabase.from('data_siswa').select('id, nama, nipd, nisn, kelas, foto_url, status_keaktifan').eq('status_keaktifan', 'Aktif').neq('kelas', 'Calon Siswa').order('nama'),
        supabase.from('cbt_sesi_siswa').select('*').eq('jadwal_id', jId)
      ]);

      const currentJadwal = jadwalRes.data;
      setSelectedJadwal(currentJadwal);
      if (currentJadwal?.mapel_id) {
        const fetchedKkm = await fetchMapelKkm(supabase, currentJadwal.mapel_id, DEFAULT_CBT_KKM);
        setMapelKkm(fetchedKkm);
      } else {
        setMapelKkm(DEFAULT_CBT_KKM);
      }

      const rList = ruangRes.data || [];
      setRuangList(rList);
      const ruangMap: Record<string, string> = {};
      rList.forEach((r: any) => {
        ruangMap[String(r.id)] = r.nama_ruang;
      });

      const kList = kelasRes.data || [];
      const kelasMap: Record<string, { ruang_id: number; ruang_nama: string }> = {};
      kList.forEach((k: any) => {
        if (k.nama_kelas) {
          kelasMap[k.nama_kelas.trim().toLowerCase()] = {
            ruang_id: k.ruang_id,
            ruang_nama: k.data_ruang?.nama_ruang || ruangMap[String(k.ruang_id)] || `Ruang ${k.ruang_id}`
          };
        }
      });

      let pRuangData = pRuangRes.data || [];

      // Fallback: Jika jadwal ini belum memiliki entri cbt_peserta_ruang tersendiri,
      // gunakan alokasi ruang peserta terakhir yang sudah pernah disimpan di jadwal lain
      if (!pRuangData || pRuangData.length === 0) {
        const { data: latestPR } = await supabase
          .from('cbt_peserta_ruang')
          .select('jadwal_id')
          .order('id', { ascending: false })
          .limit(1);

        if (latestPR && latestPR.length > 0) {
          const fallbackJId = latestPR[0].jadwal_id;
          const { data: fbData } = await supabase
            .from('cbt_peserta_ruang')
            .select('siswa_id, ruang_id, nomor_meja, data_ruang(nama_ruang)')
            .eq('jadwal_id', fallbackJId);

          if (fbData && fbData.length > 0) {
            pRuangData = fbData;
          }
        }
      }

      const pRuangMap: Record<string, { ruang_id: number; nomor_meja?: number; ruang_nama: string }> = {};
      pRuangData.forEach((p: any) => {
        pRuangMap[String(p.siswa_id)] = {
          ruang_id: p.ruang_id,
          nomor_meja: p.nomor_meja,
          ruang_nama: p.data_ruang?.nama_ruang || ruangMap[String(p.ruang_id)] || `Ruang ${p.ruang_id}`
        };
      });

      const allActiveSiswa = siswaRes.data || [];

      // Helper Smart Ruang Matcher jika tidak ada di data_kelas langsung
      const getSmartRuang = (sKelas: string) => {
        const kLower = (sKelas || '').trim().toLowerCase();
        if (kLower.includes('vii') || kLower.startsWith('7')) {
          const r7 = rList.find((r: any) => r.nama_ruang.toLowerCase().includes('7') || r.nama_ruang.toLowerCase().includes('vii'));
          if (r7) return { id: r7.id, nama_ruang: r7.nama_ruang };
        }
        if (kLower.includes('viii') || kLower.startsWith('8')) {
          const r8 = rList.find((r: any) => r.nama_ruang.toLowerCase().includes('8') || r.nama_ruang.toLowerCase().includes('viii'));
          if (r8) return { id: r8.id, nama_ruang: r8.nama_ruang };
        }
        if (kLower.includes('ix') || kLower.startsWith('9')) {
          const r9 = rList.find((r: any) => r.nama_ruang.toLowerCase().includes('9') || r.nama_ruang.toLowerCase().includes('ix'));
          if (r9) return { id: r9.id, nama_ruang: r9.nama_ruang };
        }
        return { id: currentJadwal?.ruang_id || 1, nama_ruang: currentJadwal?.data_ruang?.nama_ruang || 'Ruang CBT' };
      };

      // Jika cbt_peserta_ruang memiliki data → jadikan source of truth mutlak (lepas dari kelas_id)
      // Hanya siswa yang terdaftar di pengaturan ruang yang ditampilkan.
      // Jika tidak ada → fallback ke logika kelas / heuristik.
      const hasPesertaRuang = pRuangData && pRuangData.length > 0;
      const targetSiswaList = hasPesertaRuang
        ? allActiveSiswa.filter((sw: any) => !!pRuangMap[String(sw.id)])
        : allActiveSiswa;

      // distinctRuangMap dipakai sebagai fallback saat tidak ada pengaturan ruang
      const distinctRuangMap = new Map<string, { id: string; nama: string; count: number }>();

      const mappedSiswa = targetSiswaList.map((sw: any) => {
        const pAlloc = pRuangMap[String(sw.id)];
        let finalRuangId: number | string = '';
        let finalRuangNama: string = '';

        // 1. Pengecekan terlebih dahulu ke pengaturan ruang ujian (cbt_peserta_ruang)
        if (pAlloc) {
          finalRuangId = pAlloc.ruang_id;
          finalRuangNama = pAlloc.ruang_nama;
        } else {
          // 2. Default: mengecek kelas siswa, sesuaikan ruangannya dengan melihat data_kelas pada database
          const sKelas = (sw.kelas || '').trim().toLowerCase();
          const kInfo = kelasMap[sKelas];
          if (kInfo && kInfo.ruang_id) {
            finalRuangId = kInfo.ruang_id;
            finalRuangNama = kInfo.ruang_nama;
          } else {
            const smart = getSmartRuang(sw.kelas);
            finalRuangId = smart.id;
            finalRuangNama = smart.nama_ruang;
          }
        }

        const rKey = String(finalRuangId);
        if (!distinctRuangMap.has(rKey)) {
          distinctRuangMap.set(rKey, { id: rKey, nama: finalRuangNama, count: 1 });
        } else {
          const item = distinctRuangMap.get(rKey)!;
          item.count += 1;
        }

        return {
          ...sw,
          ruang_id: finalRuangId,
          ruang_nama: finalRuangNama,
        };
      });

      // Kelompokkan siswa berdasarkan ruangan dan urutkan sesuai abjad nama siswa (A-Z)
      // Nomor meja dibedakan per ruangan, mulai dari 1 untuk setiap ruangan
      const siswaByRuang: Record<string, any[]> = {};
      mappedSiswa.forEach((sw: any) => {
        const rKey = String(sw.ruang_id);
        if (!siswaByRuang[rKey]) siswaByRuang[rKey] = [];
        siswaByRuang[rKey].push(sw);
      });

      const siswaWithNomorMeja: any[] = [];
      Object.keys(siswaByRuang).forEach((rKey) => {
        const listInRuang = siswaByRuang[rKey];
        listInRuang.sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
        listInRuang.forEach((sw, idx) => {
          sw.nomor_meja = idx + 1;
          siswaWithNomorMeja.push(sw);
        });
      });

      // Bangun daftar tab ruangan aktif
      // Jika ada pengaturan ruang → urutkan tab sesuai urutan ruang di cbt_peserta_ruang
      let orderedRuangEntries: { id: string; nama: string; count: number }[];
      if (hasPesertaRuang) {
        // Urutan sesuai kemunculan ruang di pRuangData (sesuai pengaturan ruang di jadwal)
        const orderedRuangMap = new Map<string, { id: string; nama: string; count: number }>();
        pRuangData.forEach((p: any) => {
          const key = String(p.ruang_id);
          if (!orderedRuangMap.has(key)) {
            const nama = p.data_ruang?.nama_ruang || ruangMap[String(p.ruang_id)] || `Ruang ${p.ruang_id}`;
            const count = siswaWithNomorMeja.filter((sw: any) => String(sw.ruang_id) === key).length;
            orderedRuangMap.set(key, { id: key, nama, count });
          }
        });
        orderedRuangEntries = Array.from(orderedRuangMap.values());
      } else {
        orderedRuangEntries = Array.from(distinctRuangMap.values());
      }

      const tabs = orderedRuangEntries;
      setAvailableRuangTabs(tabs);

      // Pastikan ruangan yang diawasi adalah ruangan spesifik (bukan 'semua' yang berat)
      let effectiveRId = activeRId;
      if ((!effectiveRId || effectiveRId === 'semua' || effectiveRId === 'all') && orderedRuangEntries.length > 0) {
        effectiveRId = orderedRuangEntries[0].id;
        setCurrentRuangId(effectiveRId);
      }

      // Sesi siswa
      const sesiData = sesiRes.data || [];
      const sesiMap: Record<string, any> = {};
      sesiData.forEach((s: any) => {
        sesiMap[s.siswa_id] = s;
      });

      // Filter siswa hanya untuk ruangan yang sedang diawasi (ringan & cepat)
      let filteredSiswa = siswaWithNomorMeja;
      if (effectiveRId && effectiveRId !== 'semua' && effectiveRId !== 'all') {
        filteredSiswa = siswaWithNomorMeja.filter((s: any) => String(s.ruang_id) === String(effectiveRId));
      }

      // Gabungkan dengan data sesi pengerjaan
      const combined = filteredSiswa.map((sw: any) => {
        const existingSesi = sesiMap[sw.id];
        return {
          siswa_id: sw.id,
          id: sw.id,
          nama: sw.nama,
          nipd: sw.nipd,
          nisn: sw.nisn,
          kelas: sw.kelas,
          foto_url: sw.foto_url,
          nomor_meja: sw.nomor_meja,
          ruang_id: sw.ruang_id,
          ruang_nama: sw.ruang_nama,
          sesi: existingSesi || null,
          status: existingSesi?.status || 'belum_mulai',
          sisa_detik: existingSesi?.sisa_detik ?? (currentJadwal?.durasi_menit || 90) * 60,
          total_pelanggaran: existingSesi?.total_pelanggaran || 0
        };
      });

      // Urutkan daftar sesi: jika satu ruangan urutkan nomor meja (1..N); jika semua ruangan urutkan nama ruangan lalu nomor meja
      combined.sort((a, b) => {
        if (String(a.ruang_id) !== String(b.ruang_id)) {
          return String(a.ruang_nama || '').localeCompare(String(b.ruang_nama || ''));
        }
        return (a.nomor_meja || 0) - (b.nomor_meja || 0);
      });

      setSesiList(combined);
    } catch (e: any) {
      console.error('Error fetchSesiData:', e);
      Alert.alert('Error', e.message || 'Gagal memuat data pengawasan.');
    } finally {
      setRefreshing(false);
      setLoading(false);
      if (!hasCompletedInitialLoadRef.current) {
        hasCompletedInitialLoadRef.current = true;
        setInitialLoading(false);
      }
    }
  };

  const setupRealtime = (jId: string) => {
    let debounceRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSessionsOnlyRefresh = () => {
      if (debounceRefreshTimer) clearTimeout(debounceRefreshTimer);
      debounceRefreshTimer = setTimeout(async () => {
        try {
          const { data: sesiData } = await supabase
            .from('cbt_sesi_siswa')
            .select('*')
            .eq('jadwal_id', jId);
          if (!sesiData) return;
          const sesiMap: Record<string, any> = {};
          sesiData.forEach((s: any) => {
            sesiMap[String(s.siswa_id)] = s;
          });
          setSesiList((prev) =>
            prev.map((item) => {
              const found = sesiMap[String(item.id)];
              if (!found) {
                return {
                  ...item,
                  sesi: null,
                  status: 'belum_mulai',
                  total_pelanggaran: 0,
                };
              }
              return {
                ...item,
                sesi: found,
                status: found.status || 'mengerjakan',
                sisa_detik: found.sisa_detik ?? item.sisa_detik,
                total_pelanggaran: found.total_pelanggaran || 0,
              };
            })
          );
        } catch (_err) {}
      }, 2500);
    };

    // Patch langsung di memori saat ada UPDATE/INSERT cbt_sesi_siswa (0 query DB tambahan!)
    const channel = supabase
      .channel(`proctor_room_${jId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'cbt_sesi_siswa',
          filter: `jadwal_id=eq.${jId}`
        },
        (payload: any) => {
          const row = payload?.new;
          if ((payload?.eventType === 'UPDATE' || payload?.eventType === 'INSERT') && row?.siswa_id) {
            let matched = false;
            setSesiList((prev) =>
              prev.map((item) => {
                if (String(item.id) === String(row.siswa_id)) {
                  matched = true;
                  return {
                    ...item,
                    sesi: { ...(item.sesi || {}), ...row },
                    status: row.status || item.status,
                    sisa_detik: row.sisa_detik ?? item.sisa_detik,
                    total_pelanggaran: row.total_pelanggaran ?? item.total_pelanggaran,
                  };
                }
                return item;
              })
            );
            if (!matched) scheduleSessionsOnlyRefresh();
          } else {
            scheduleSessionsOnlyRefresh();
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'cbt_jadwal_ujian',
          filter: `id=eq.${jId}`,
        },
        (payload: any) => {
          if (payload?.new) {
            setSelectedJadwal((prev: any) => (prev ? { ...prev, ...payload.new } : payload.new));
          }
        }
      )
      .subscribe();

    const examChannel = supabase
      .channel(`cbt_exam_${jId}`)
      .on('broadcast', { event: 'student_video_feed' }, ({ payload }: any) => {
        if (payload?.siswaId) {
          const now = Date.now();
          if (payload.cameraEnabled === false) {
            setLiveVideoFeeds((prev) => {
              if (!prev[payload.siswaId]) return prev;
              const next = { ...prev };
              delete next[payload.siswaId];
              return next;
            });
          } else if (payload.image) {
            setLiveVideoFeeds((prev) => ({
              ...prev,
              [payload.siswaId]: {
                image: payload.image,
                timestamp: payload.timestamp || now,
                receivedAt: now,
                faceStatus: payload.faceStatus || 'normal',
              },
            }));
          }
          setStudentPresence((prev) => ({
            ...prev,
            [payload.siswaId]: {
              timestamp: payload.timestamp || now,
              isOpen: payload.isOpen !== false,
              sisaDetik: payload.sisaDetik !== undefined ? payload.sisaDetik : prev[payload.siswaId]?.sisaDetik,
              isTimerPaused: payload.isTimerPaused !== undefined ? Boolean(payload.isTimerPaused) : prev[payload.siswaId]?.isTimerPaused,
              lastUpdatedTs: now,
            },
          }));
        }
      })
      .on('broadcast', { event: 'student_presence' }, ({ payload }: any) => {
        if (payload?.siswaId) {
          const now = Date.now();
          setStudentPresence((prev) => ({
            ...prev,
            [payload.siswaId]: {
              timestamp: payload.timestamp || now,
              isOpen: payload.isOpen !== false,
              sisaDetik: payload.sisaDetik !== undefined ? payload.sisaDetik : prev[payload.siswaId]?.sisaDetik,
              isTimerPaused: payload.isTimerPaused !== undefined ? Boolean(payload.isTimerPaused) : prev[payload.siswaId]?.isTimerPaused,
              lastUpdatedTs: now,
            },
          }));
        }
      })
      .subscribe();

    // Pre-subscribe channel command & kirim sinyal hemat `proctor_watching` (tiap 30 detik, anti-duplikasi antar pengawas)
    let lastPeerProctorPingAt = 0;
    let proctorWatchInterval: ReturnType<typeof setInterval> | null = null;
    const sendProctorWatchingPing = (force = false) => {
      const now = Date.now();
      if (!force && now - lastPeerProctorPingAt < 20000) return;
      try {
        cmdChannel
          .send({
            type: 'broadcast',
            event: 'proctor_watching',
            payload: { jadwalId: jId, ts: now },
          })
          .catch(() => {});
      } catch (_e) {}
    };

    const cmdChannel = supabase
      .channel(`cbt_exam_cmd_${jId}`)
      .on('broadcast', { event: 'proctor_watching' }, () => {
        lastPeerProctorPingAt = Date.now();
      })
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          sendProctorWatchingPing(true);
          if (proctorWatchInterval) clearInterval(proctorWatchInterval);
          proctorWatchInterval = setInterval(() => sendProctorWatchingPing(false), 30000);
        }
      });

    // Pemantau batas waktu penyelesaian otomatis tiap 60 detik saat ruang pengawas terbuka
    const autoFinalizeInterval = setInterval(async () => {
      const res = await autoFinalizeExpiredCbtSessions(supabase, { jadwalId: jId, force: true });
      if (res?.finalizedCount > 0) {
        fetchSesiData(jId);
      }
    }, 60000);

    return () => {
      if (debounceRefreshTimer) clearTimeout(debounceRefreshTimer);
      if (proctorWatchInterval) clearInterval(proctorWatchInterval);
      clearInterval(autoFinalizeInterval);
      supabase.removeChannel(channel);
      supabase.removeChannel(examChannel);
      supabase.removeChannel(cmdChannel);
    };
  };

  // Helper mengecek siswa sedang aktif membuka layar ujian (toleransi 45 detik, kebal beda jam perangkat)
  const isStudentPageOpen = (siswaId: any) => {
    const presence = studentPresence[String(siswaId)];
    if (!presence) return false;
    if (presence.isOpen === false) return false;
    return (nowTs - (presence.lastUpdatedTs || presence.timestamp || 0)) < 45000;
  };

  // Helper kirim broadcast command instan ke perangkat siswa melalui channel yang sudah aktif
  const sendExamCommand = (event: string, payload: Record<string, any>) => {
    if (!selectedJadwalId) return;
    try {
      const existingCmd = supabase
        .getChannels()
        .find((c) => c.topic === `realtime:cbt_exam_cmd_${selectedJadwalId}`);
      const cmdChan = existingCmd || supabase.channel(`cbt_exam_cmd_${selectedJadwalId}`);
      cmdChan
        .send({
          type: 'broadcast',
          event,
          payload,
        })
        .catch(() => {});
    } catch (_e) {}
  };

  const resolveStudentTingkat = (kelasStr?: string): string => {
    const upper = String(kelasStr || '').toUpperCase().trim();
    if (!upper) return '';
    if (upper.includes('VII') && !upper.includes('VIII')) return '7';
    if (upper.includes('VIII')) return '8';
    if (upper.includes('IX')) return '9';
    const m = upper.match(/\b([789])\b/);
    return m ? m[1] : '';
  };

  // Helper menyelesaikan sesi peserta dari sisi pengawas: hitung skor, simpan waktu_selesai & sisa_detik=0, serta broadcast instan
  const finishSessionsFromProctor = async (targetStudents: any[]) => {
    const validTargets = (targetStudents || []).filter((s) => s?.sesi?.id);
    if (validTargets.length === 0) return;

    const nowIso = new Date().toISOString();
    const sesiIds = validTargets.map((s) => s.sesi.id);

    let banks: any[] = [];
    const soalsByBank = new Map<string, any[]>();
    const answersBySesi = new Map<string, any[]>();
    let mapelKkm = DEFAULT_CBT_KKM;

    try {
      const bankQueries: any[] = [];
      if (selectedJadwal?.bank_soal_id) {
        bankQueries.push(
          supabase
            .from('cbt_bank_soal')
            .select('id, tingkat_kelas, skema_konversi')
            .eq('id', selectedJadwal.bank_soal_id)
        );
      }
      if (selectedJadwal?.mapel_id) {
        bankQueries.push(
          supabase
            .from('cbt_bank_soal')
            .select('id, tingkat_kelas, skema_konversi')
            .eq('mapel_id', selectedJadwal.mapel_id)
            .order('id', { ascending: false })
        );
      }
      const ansChunks: any[] = [];
      for (let i = 0; i < sesiIds.length; i += 20) {
        ansChunks.push(
          supabase.from('cbt_jawaban_siswa').select('*').in('sesi_id', sesiIds.slice(i, i + 20))
        );
      }
      const [ansResults, bankResults, fetchedKkm] = await Promise.all([
        Promise.all(ansChunks),
        Promise.all(bankQueries),
        fetchMapelKkm(supabase, selectedJadwal?.mapel_id, DEFAULT_CBT_KKM),
      ]);
      mapelKkm = fetchedKkm;

      ansResults.forEach((ansRes: any) => {
        (ansRes.data || []).forEach((a: any) => {
          const key = String(a.sesi_id);
          if (!answersBySesi.has(key)) answersBySesi.set(key, []);
          answersBySesi.get(key)!.push(a);
        });
      });

      const seenBankIds = new Set<any>();
      bankResults.forEach((r: any) => {
        (r.data || []).forEach((b: any) => {
          if (!seenBankIds.has(b.id)) {
            seenBankIds.add(b.id);
            banks.push(b);
          }
        });
      });

      if (banks.length > 0) {
        const { data: allSoals } = await supabase
          .from('cbt_soal')
          .select('id, bank_soal_id, jenis_soal, pertanyaan, kunci_jawaban, rubrik_esai, bobot_nilai')
          .in('bank_soal_id', banks.map((b) => b.id));
        (allSoals || []).forEach((sl: any) => {
          const bKey = String(sl.bank_soal_id);
          if (!soalsByBank.has(bKey)) soalsByBank.set(bKey, []);
          soalsByBank.get(bKey)!.push(sl);
        });
      }
    } catch (_e) {}

    // Pre-koreksi AI Semantik ter-deduplikasi untuk seluruh Jawaban Singkat & Esai siswa target
    const proctorAiItems: BatchGradingInputItem[] = [];
    validTargets.forEach((student) => {
      const sesiId = student.sesi.id;
      const tingkat = resolveStudentTingkat(student.kelas);
      const matchedBank =
        banks.find((b) => selectedJadwal?.bank_soal_id && b.id === selectedJadwal.bank_soal_id && (!b.tingkat_kelas || b.tingkat_kelas === 'Semua' || String(b.tingkat_kelas) === tingkat)) ||
        banks.find((b) => tingkat && String(b.tingkat_kelas) === tingkat) ||
        banks.find((b) => b.tingkat_kelas === 'Semua') ||
        banks[0];
      const bankSoals = matchedBank ? soalsByBank.get(String(matchedBank.id)) || [] : [];
      const studentAnswers = answersBySesi.get(String(sesiId)) || [];
      const ansMap = new Map<string, any>();
      studentAnswers.forEach((a: any) => ansMap.set(String(a.soal_id), a));

      bankSoals.forEach((soal: any) => {
        if (soal.jenis_soal !== 'isian' && soal.jenis_soal !== 'esai') return;
        const ansRow = ansMap.get(String(soal.id));
        if (ansRow?.status_koreksi === 'manual_guru') return;
        const userAns = String(ansRow?.jawaban_siswa || '').trim();
        if (!userAns) return;
        proctorAiItems.push({
          itemId: `${sesiId}_${soal.id}`,
          soalId: soal.id,
          jenisSoal: soal.jenis_soal,
          questionText: soal.pertanyaan || '',
          keyAnswer: soal.kunci_jawaban || '',
          rubricText: soal.rubrik_esai || '',
          studentAnswer: userAns,
          maxScore: Number(soal.bobot_nilai) || 1,
        });
      });
    });

    const proctorAiRes =
      proctorAiItems.length > 0
        ? await evaluateAnswersBatchWithAI(proctorAiItems, {
            timeoutMs: 9000,
            subjectName: selectedJadwal?.data_mapel?.nama_mapel || selectedJadwal?.nama_ujian || '',
          })
        : null;

    const hasSpecialMakeupTarget = validTargets.some((s) =>
      Boolean(s?.sesi?.is_remedial || s?.sesi?.is_susulan)
    );
    const activeJadwalIdForPass = selectedJadwal?.id || (Array.isArray(jadwalId) ? jadwalId[0] : jadwalId);
    const regularPassingCtx = hasSpecialMakeupTarget
      ? await fetchRegularPassingContextForJadwals(supabase, [activeJadwalIdForPass])
      : null;

    await Promise.all(
      validTargets.map(async (student) => {
        const sesiId = student.sesi.id;
        const tingkat = resolveStudentTingkat(student.kelas);
        const matchedBank =
          banks.find((b) => selectedJadwal?.bank_soal_id && b.id === selectedJadwal.bank_soal_id && (!b.tingkat_kelas || b.tingkat_kelas === 'Semua' || String(b.tingkat_kelas) === tingkat)) ||
          banks.find((b) => tingkat && String(b.tingkat_kelas) === tingkat) ||
          banks.find((b) => b.tingkat_kelas === 'Semua') ||
          banks[0];

        const bankSoals = matchedBank ? soalsByBank.get(String(matchedBank.id)) || [] : [];
        const studentAnswers = answersBySesi.get(String(sesiId)) || [];
        const ansMap = new Map<string, any>();
        studentAnswers.forEach((a: any) => ansMap.set(String(a.soal_id), a));

        let updatePayload: Record<string, any> = {
          status: 'selesai',
          waktu_selesai: nowIso,
          sisa_detik: 0,
        };

        if (bankSoals.length > 0) {
          let totalSkorPg = 0;
          let maxBobotPg = 0;
          let countPg = 0;
          let totalSkorIsian = 0;
          let maxBobotIsian = 0;
          let countIsian = 0;
          let totalSkorEsai = 0;
          let maxBobotEsai = 0;
          let countEsai = 0;
          const gradedAnswerUpserts: any[] = [];

          for (const soal of bankSoals) {
            const ansRow = ansMap.get(String(soal.id));
            const userAns = ansRow?.jawaban_siswa || '';
            const bobot = Number(soal.bobot_nilai) || 1;

            if (soal.jenis_soal === 'pg') {
              countPg++;
              maxBobotPg += bobot;
              const isBenar =
                String(userAns).trim() !== '' &&
                String(userAns).trim().toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
              const skor = isBenar ? bobot : 0;
              totalSkorPg += skor;
              if (ansRow) {
                gradedAnswerUpserts.push({
                  sesi_id: sesiId,
                  soal_id: soal.id,
                  jawaban_siswa: userAns,
                  is_benar: isBenar,
                  skor_final_guru: skor,
                  status_koreksi: 'otomatis_ai',
                  updated_at: nowIso,
                });
              }
            } else if (soal.jenis_soal === 'isian') {
              countIsian++;
              maxBobotIsian += bobot;
              if (ansRow?.status_koreksi === 'manual_guru') {
                totalSkorIsian += Number(ansRow?.skor_final_guru ?? ansRow?.skor_ai ?? 0);
              } else {
                const evalRes =
                  proctorAiRes?.resultsMap?.get(`${sesiId}_${soal.id}`) ||
                  evaluateShortAnswer(userAns, soal.kunci_jawaban || '', bobot);
                totalSkorIsian += evalRes.score;
                if (ansRow) {
                  gradedAnswerUpserts.push({
                    sesi_id: sesiId,
                    soal_id: soal.id,
                    jawaban_siswa: userAns,
                    is_benar: evalRes.isCorrect,
                    skor_ai: evalRes.score,
                    feedback_ai: evalRes.feedback || null,
                    skor_final_guru: evalRes.score,
                    status_koreksi: 'otomatis_ai',
                    updated_at: nowIso,
                  });
                }
              }
            } else if (soal.jenis_soal === 'esai') {
              countEsai++;
              maxBobotEsai += bobot;
              if (ansRow?.status_koreksi === 'manual_guru') {
                totalSkorEsai += Number(ansRow?.skor_final_guru ?? ansRow?.skor_ai ?? 0);
              } else if (String(userAns).trim() !== '') {
                const evalRes =
                  proctorAiRes?.resultsMap?.get(`${sesiId}_${soal.id}`) ||
                  evaluateEssayLocalFallback({
                    rubricText: soal.rubrik_esai || '',
                    studentAnswer: userAns,
                    maxScore: bobot,
                  });
                totalSkorEsai += evalRes.score;
                if (ansRow) {
                  gradedAnswerUpserts.push({
                    sesi_id: sesiId,
                    soal_id: soal.id,
                    jawaban_siswa: userAns,
                    is_benar: evalRes.isCorrect,
                    skor_ai: evalRes.score,
                    feedback_ai: evalRes.feedback || null,
                    skor_final_guru: evalRes.score,
                    status_koreksi: 'otomatis_ai',
                    updated_at: nowIso,
                  });
                }
              } else {
                const existingEsaiScore = Number(ansRow?.skor_final_guru ?? ansRow?.skor_ai ?? 0);
                totalSkorEsai += existingEsaiScore;
              }
            }
          }

          if (gradedAnswerUpserts.length > 0) {
            try {
              await supabase
                .from('cbt_jawaban_siswa')
                .upsert(gradedAnswerUpserts, { onConflict: 'sesi_id,soal_id' });
            } catch (_e) {}
          }

          const skema = resolveCbtSkemaKonversi({
            bankSkema: matchedBank?.skema_konversi,
            jadwalBankSkema: selectedJadwal?.cbt_bank_soal?.skema_konversi,
            jadwalSkema: selectedJadwal?.skema_konversi,
          });
          const scoreRes = calculateCbtFinalScore({
            skorPg: totalSkorPg,
            maxBobotPg: maxBobotPg,
            countPg: countPg,
            skorIsian: totalSkorIsian,
            maxBobotIsian: maxBobotIsian,
            countIsian: countIsian,
            skorEsai: totalSkorEsai,
            maxBobotEsai: maxBobotEsai,
            countEsai: countEsai,
            skemaKonversi: skema,
            kkm: mapelKkm,
          });

          const isRemedialProctor = Boolean(student?.sesi?.is_remedial);
          const isSusulanProctor = Boolean(student?.sesi?.is_susulan);
          let finalNilaiProctor = scoreRes.finalScore;
          if (isRemedialProctor || isSusulanProctor) {
            const minPassInfo = computeMinRegularPassingScoreFromRows({
              sesiRows: regularPassingCtx?.sesiRowsByJadwal?.get(String(activeJadwalIdForPass)) || [],
              studentMetaById: regularPassingCtx?.studentMetaById || null,
              kelasTingkatByName: regularPassingCtx?.kelasTingkatByName || null,
              targetKelas: student.kelas || '',
              kkm: mapelKkm,
            });
            finalNilaiProctor = applyRemedialSusulanScoreRule({
              rawAverage: scoreRes.rawAverage,
              fallbackScore: scoreRes.finalScore,
              answeredCount: countAnsweredQuestions(studentAnswers),
              kkm: mapelKkm,
              minPassingScore: minPassInfo.minPassingScore,
              minPassingScope: minPassInfo.scope,
              isRemedial: isRemedialProctor,
              isSusulan: isSusulanProctor,
              baseScore: extractRemedialBaseScore(student?.sesi?.catatan_pengawas),
            }).finalScore;
          }

          updatePayload = {
            ...updatePayload,
            skor_pg: totalSkorPg,
            skor_isian: totalSkorIsian,
            skor_esai: totalSkorEsai,
            nilai_akhir: finalNilaiProctor,
          };
        }

        const { error } = await supabase
          .from('cbt_sesi_siswa')
          .update(updatePayload)
          .eq('id', sesiId);
        if (error) throw error;

        sendExamCommand('student_block_status', {
          sesiId,
          siswaId: student.id,
          status: 'selesai',
          finishedByProctor: true,
        });
      })
    );
  };

  // Helper sisa waktu berjalan dengan detik realtime yang sinkron dengan status jeda
  const getLiveSisaDetik = (item: any) => {
    if (!item?.sesi?.id) return 0;
    if (item.status === 'selesai') return 0;
    const presence = studentPresence[String(item.id)];
    const timerPaused = isGlobalTimerPaused || Boolean(presence?.isTimerPaused);

    if (presence?.sisaDetik !== undefined && presence.lastUpdatedTs) {
      if (item.status === 'mengerjakan' && !timerPaused) {
        const elapsed = Math.max(0, Math.floor((nowTs - presence.lastUpdatedTs) / 1000));
        return Math.max(0, presence.sisaDetik - elapsed);
      }
      return Math.max(0, presence.sisaDetik);
    }
    return Math.max(0, item.sisa_detik || 0);
  };

  // Helper format detik ke MM:SS atau HH:MM:SS
  const formatTimeWithSeconds = (totalSeconds: number) => {
    if (totalSeconds === undefined || totalSeconds === null || totalSeconds < 0) return '00:00';
    const total = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mStr = String(m).padStart(2, '0');
    const sStr = String(s).padStart(2, '0');
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${mStr}:${sStr}`;
    }
    return `${mStr}:${sStr}`;
  };

  // Buka Modal Tambah Waktu
  const handleOpenAddTimeModal = (student: any = null) => {
    setTimeTargetStudent(student);
    setInputMinutes('10');
    setIsTimeModalOpen(true);
  };

  const handleTimeSubmit = async () => {
    const mins = parseInt(inputMinutes, 10);
    if (isNaN(mins) || mins <= 0) {
      Alert.alert('Peringatan', 'Masukkan jumlah menit yang valid (minimal 1 menit).');
      return;
    }
    setIsTimeModalOpen(false);
    if (timeTargetStudent) {
      await handleAddTimeSingle(timeTargetStudent, mins);
    } else {
      await handleAddTimeGlobal(mins);
    }
  };

  // ==========================================
  // TINDAKAN PER SISWA (5 MINI BUTTONS)
  // ==========================================

  // 1. Pesan ke siswa
  const handleOpenDirectMsg = (student: any) => {
    setMsgTarget(student);
    setPesanTeks('');
    setIsMsgModalOpen(true);
  };

  // 2. Tambah waktu siswa (+10 Menit)
  const handleAddTimeSingle = async (student: any, menit = 10) => {
    if (!student?.sesi?.id) {
      Alert.alert('Info', 'Siswa belum memulai sesi ujian.');
      return;
    }
    try {
      const addedSeconds = menit * 60;
      const baseSisa = getLiveSisaDetik(student) || student.sisa_detik || 0;
      const newSisa = baseSisa + addedSeconds;

      const { error } = await supabase
        .from('cbt_sesi_siswa')
        .update({ sisa_detik: newSisa })
        .eq('id', student.sesi.id);

      if (error) throw error;
      sendExamCommand('add_extra_time', {
        sesiId: student.sesi.id,
        siswaId: student.id,
        newSisa,
      });
      Alert.alert('Berhasil', `+${menit} menit telah ditambahkan untuk ${student.nama}.`);
      fetchSesiData(selectedJadwalId, currentRuangId);
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    }
  };

  // 3. Jeda siswa
  const handlePauseSingle = async (student: any) => {
    if (!student?.sesi?.id) {
      Alert.alert('Info', 'Siswa belum memulai sesi ujian.');
      return;
    }
    try {
      const { error } = await supabase
        .from('cbt_sesi_siswa')
        .update({ status: 'dijeda' })
        .eq('id', student.sesi.id);

      if (error) throw error;
      sendExamCommand('student_block_status', {
        sesiId: student.sesi.id,
        siswaId: student.id,
        status: 'dijeda',
      });
      Alert.alert('Berhasil', `Ujian ${student.nama} berhasil dijeda.`);
      fetchSesiData(selectedJadwalId, currentRuangId);
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    }
  };

  // 4. Lanjutkan siswa
  const handleResumeSingle = async (student: any) => {
    if (!student?.sesi?.id) {
      Alert.alert('Info', 'Siswa belum memulai sesi ujian.');
      return;
    }
    try {
      const { error } = await supabase
        .from('cbt_sesi_siswa')
        .update({ status: 'mengerjakan' })
        .eq('id', student.sesi.id);

      if (error) throw error;
      sendExamCommand('student_block_status', {
        sesiId: student.sesi.id,
        siswaId: student.id,
        status: 'mengerjakan',
      });
      Alert.alert('Berhasil', `Ujian ${student.nama} berhasil dilanjutkan.`);
      fetchSesiData(selectedJadwalId, currentRuangId);
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    }
  };

  // 5. Force Selesai Single
  const handleForceStopSingle = (student: any) => {
    if (!student?.sesi?.id) {
      Alert.alert('Info', 'Siswa belum memulai sesi ujian.');
      return;
    }
    Alert.alert(
      'Selesaikan Ujian Siswa?',
      `Apakah ${getSapaanPegawai()} yakin ingin menyelesaikan ujian untuk ${student.nama}? Nilai akan dihitung dan siswa langsung diarahkan ke halaman Jadwal Ujian.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Selesaikan',
          style: 'destructive',
          onPress: async () => {
            try {
              await finishSessionsFromProctor([student]);
              Alert.alert('Sukses', `Ujian ${student.nama} telah diselesaikan.`);
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          }
        }
      ]
    );
  };

  // 5a. Mulai Lagi Ujian Single (untuk yang sudah selesai)
  const handleRestartSingle = (student: any) => {
    if (!student?.sesi?.id) {
      Alert.alert('Info', 'Siswa belum memiliki sesi ujian.');
      return;
    }
    Alert.alert(
      'Mulai Lagi Ujian dari Awal?',
      `Apakah ${getSapaanPegawai()} yakin ingin mengulang ujian ${student.nama} dari awal?\n\nSeluruh jawaban sebelumnya akan dikosongkan dan nilai di-reset ke 0.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Ulang dari Awal',
          onPress: async () => {
            try {
              const durationSecs = (selectedJadwal?.durasi_menit || 90) * 60;
              await supabase.from('cbt_jawaban_siswa').delete().eq('sesi_id', student.sesi.id);
              await supabase.from('cbt_log_pelanggaran').delete().eq('sesi_id', student.sesi.id);

              const { error } = await supabase
                .from('cbt_sesi_siswa')
                .update({
                  status: 'mengerjakan',
                  waktu_mulai: new Date().toISOString(),
                  waktu_selesai: null,
                  sisa_detik: durationSecs,
                  skor_pg: 0,
                  skor_isian: 0,
                  skor_esai: 0,
                  nilai_akhir: 0,
                  total_pelanggaran: 0,
                })
                .eq('id', student.sesi.id);

              if (error) throw error;
              Alert.alert('Sukses', `Ujian ${student.nama} telah di-reset dari awal (jawaban kosong & nilai 0).`);
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          },
        },
      ]
    );
  };

  // 5b. Blokir / Buka Blokir Single
  const handleToggleBlockSingle = (student: any) => {
    if (!student?.sesi?.id) {
      Alert.alert('Info', 'Siswa belum memulai sesi ujian.');
      return;
    }

    const isBlocked = student.sesi.status === 'diblokir' || student.status === 'diblokir';

    Alert.alert(
      isBlocked ? 'Buka Blokir Siswa?' : 'Blokir Sesi Siswa?',
      isBlocked
        ? `Izinkan ${student.nama} untuk melanjutkan ujian kembali?`
        : `Siswa ${student.nama} akan diblokir dari lembar ujian.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: isBlocked ? 'Ya, Buka Blokir' : 'Ya, Blokir Siswa',
          style: isBlocked ? 'default' : 'destructive',
          onPress: async () => {
            try {
              const nextStatus = isBlocked ? 'mengerjakan' : 'diblokir';
              const { error } = await supabase
                .from('cbt_sesi_siswa')
                .update({ status: nextStatus })
                .eq('id', student.sesi.id);
              if (error) throw error;
              sendExamCommand('student_block_status', {
                sesiId: student.sesi.id,
                siswaId: student.id,
                status: nextStatus,
              });
              Alert.alert(
                'Sukses',
                isBlocked
                  ? `Blokir ${student.nama} telah dibuka.`
                  : `Siswa ${student.nama} berhasil diblokir.`
              );
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          },
        },
      ]
    );
  };

  // Daftar kelas unik dari sesi
  const availableKelasList = React.useMemo(() => {
    const classes = Array.from(new Set(sesiList.map((s) => s.kelas).filter(Boolean))).sort();
    return ['semua', ...classes];
  }, [sesiList]);

  // Reset filter kelas jika kelas terpilih tidak ada di ruangan yang baru dipilih
  React.useEffect(() => {
    if (selectedKelas !== 'semua' && !availableKelasList.includes(selectedKelas)) {
      setSelectedKelas('semua');
    }
  }, [availableKelasList, selectedKelas]);

  const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(selectedJadwal);

  const getStudentMakeupMeta = React.useCallback(
    (sesi: any, fallbackStatus?: string) => {
      const status = sesi?.status || fallbackStatus || 'belum_mulai';
      const hasRealSesi = Boolean(sesi?.id);
      const nilaiAkhir =
        sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined && sesi?.nilai_akhir !== ''
          ? Number(sesi.nilai_akhir)
          : null;
      const isSelesai = status === 'selesai';
      const isBelumTuntas =
        isSelesai && nilaiAkhir !== null && !Number.isNaN(nilaiAkhir) && nilaiAkhir < mapelKkm;
      const isWaitingRemedial = Boolean(bukaRemedial && isBelumTuntas);
      const isWaitingSusulan = Boolean(bukaSusulan && (!hasRealSesi || status === 'belum_mulai'));
      const isSessionRemedial = Boolean(sesi?.is_remedial);
      const isSessionSusulan = Boolean(sesi?.is_susulan);
      const isRemedialParticipant = isWaitingRemedial || isSessionRemedial;
      const isSusulanParticipant = isWaitingSusulan || isSessionSusulan;
      return {
        isBelumTuntas,
        isWaitingRemedial,
        isWaitingSusulan,
        isSessionRemedial,
        isSessionSusulan,
        isRemedialParticipant,
        isSusulanParticipant,
        isMakeupParticipant: isRemedialParticipant || isSusulanParticipant,
      };
    },
    [bukaRemedial, bukaSusulan, mapelKkm]
  );

  // Filter siswa pengerjaan sesuai ruangan, kelas aktif, dan pencarian nama/NISN (sebelum filter mode)
  const baseFilteredSesiList = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sesiList.filter((s) => {
      if (selectedKelas && selectedKelas !== 'semua' && s.kelas !== selectedKelas) {
        return false;
      }
      if (q) {
        const nama = (s.nama || s.nama_lengkap || '').toLowerCase();
        const nisn = (s.nisn || '').toLowerCase();
        const nipd = (s.nipd || '').toLowerCase();
        const meja = String(s.nomor_meja || '');
        if (!nama.includes(q) && !nisn.includes(q) && !nipd.includes(q) && meja !== q) {
          return false;
        }
      }
      return true;
    });
  }, [sesiList, selectedKelas, searchQuery]);

  const makeupCounts = React.useMemo(() => {
    let remedial = 0;
    let susulan = 0;
    let combined = 0;
    baseFilteredSesiList.forEach((s) => {
      const m = getStudentMakeupMeta(s.sesi, s.status);
      if (m.isRemedialParticipant) remedial += 1;
      if (m.isSusulanParticipant) susulan += 1;
      if (m.isMakeupParticipant) combined += 1;
    });
    return { remedial, susulan, combined };
  }, [baseFilteredSesiList, getStudentMakeupMeta]);

  const showMakeupFilterBar = bukaRemedial || bukaSusulan || makeupCounts.combined > 0;

  useEffect(() => {
    if (!showMakeupFilterBar && modeFilter !== 'semua') {
      setModeFilter('semua');
    }
  }, [showMakeupFilterBar, modeFilter]);

  const filteredSesiList = React.useMemo(() => {
    if (modeFilter === 'semua') return baseFilteredSesiList;
    return baseFilteredSesiList.filter((s) => {
      const m = getStudentMakeupMeta(s.sesi, s.status);
      if (modeFilter === 'remedial') return m.isRemedialParticipant;
      if (modeFilter === 'susulan') return m.isSusulanParticipant;
      if (modeFilter === 'remedial_susulan') return m.isMakeupParticipant;
      return true;
    });
  }, [baseFilteredSesiList, modeFilter, getStudentMakeupMeta]);

  // Penentuan nama ruangan yang tampil pada header
  const getSelectedRuangNama = () => {
    if (currentRuangId === 'semua' || currentRuangId === 'all') return 'Semua Ruangan';
    const foundR = ruangList.find(r => String(r.id) === String(currentRuangId));
    if (foundR) return foundR.nama_ruang;
    const foundTab = availableRuangTabs.find(t => String(t.id) === String(currentRuangId));
    if (foundTab) return foundTab.nama;
    return selectedJadwal?.data_ruang?.nama_ruang || 'Kelas 7';
  };

  const currentRuangNama = getSelectedRuangNama();
  const getActiveFilterLabel = () => {
    let label = currentRuangNama;
    if (selectedKelas !== 'semua') {
      label = `${selectedKelas} (${currentRuangNama})`;
    }
    if (searchQuery.trim()) {
      label += ` • Cari: "${searchQuery.trim()}"`;
    }
    return label;
  };

  // ==========================================
  // TINDAKAN SERENTAK / MASSAL (BOTTOM BAR)
  // Berlaku khusus untuk siswa yang ada dalam filter aktif
  // ==========================================

  // 1. Pesan Massal
  const handleOpenBroadcastMsg = () => {
    setMsgTarget(null);
    setPesanTeks('');
    setIsMsgModalOpen(true);
  };

  // 2. Tambah Waktu Semua (+10 Menit)
  const handleAddTimeGlobal = async (menit = 10) => {
    const activeSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'mengerjakan');
    if (activeSessions.length === 0) {
      Alert.alert('Info', `Tidak ada siswa yang sedang aktif ujian pada filter "${getActiveFilterLabel()}".`);
      return;
    }

    Alert.alert(
      `Tambah Waktu +${menit} Menit?`,
      `Waktu untuk ${activeSessions.length} siswa aktif pada filter "${getActiveFilterLabel()}" akan ditambah ${menit} menit.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Tambahkan',
          onPress: async () => {
            try {
              const promises = activeSessions.map(async (s) => {
                const baseSisa = getLiveSisaDetik(s) || s.sisa_detik || 0;
                const newSisa = baseSisa + menit * 60;
                await supabase.from('cbt_sesi_siswa').update({ sisa_detik: newSisa }).eq('id', s.sesi.id);
                sendExamCommand('add_extra_time', {
                  sesiId: s.sesi.id,
                  siswaId: s.id,
                  newSisa,
                });
              });
              await Promise.all(promises);
              Alert.alert('Sukses', `+${menit} menit berhasil ditambahkan ke ${activeSessions.length} siswa (${getActiveFilterLabel()}).`);
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          }
        }
      ]
    );
  };

  // 3. Jeda Semua
  const handlePauseAllGlobal = async () => {
    const activeSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'mengerjakan');
    if (activeSessions.length === 0) {
      Alert.alert('Info', `Tidak ada siswa yang sedang aktif ujian pada filter "${getActiveFilterLabel()}" untuk dijeda.`);
      return;
    }

    Alert.alert(
      'Jeda Seluruh Ujian di Filter?',
      `${activeSessions.length} siswa pada filter "${getActiveFilterLabel()}" akan dijeda pengerjaannya serentak.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Jeda Semua',
          onPress: async () => {
            try {
              const promises = activeSessions.map(async (s) => {
                await supabase.from('cbt_sesi_siswa').update({ status: 'dijeda' }).eq('id', s.sesi.id);
                sendExamCommand('student_block_status', {
                  sesiId: s.sesi.id,
                  siswaId: s.id,
                  status: 'dijeda',
                });
              });
              await Promise.all(promises);
              Alert.alert('Sukses', `Ujian untuk ${activeSessions.length} siswa (${getActiveFilterLabel()}) berhasil dijeda.`);
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          }
        }
      ]
    );
  };

  // 4. Lanjutkan Semua
  const handleResumeAllGlobal = async () => {
    const pausedSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'dijeda');
    if (pausedSessions.length === 0) {
      Alert.alert('Info', `Tidak ada siswa dalam status dijeda pada filter "${getActiveFilterLabel()}".`);
      return;
    }

    Alert.alert(
      'Lanjutkan Seluruh Ujian di Filter?',
      `${pausedSessions.length} siswa pada filter "${getActiveFilterLabel()}" akan dilanjutkan kembali ujiannya.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Lanjutkan',
          onPress: async () => {
            try {
              const promises = pausedSessions.map(async (s) => {
                await supabase.from('cbt_sesi_siswa').update({ status: 'mengerjakan' }).eq('id', s.sesi.id);
                sendExamCommand('student_block_status', {
                  sesiId: s.sesi.id,
                  siswaId: s.id,
                  status: 'mengerjakan',
                });
              });
              await Promise.all(promises);
              Alert.alert('Sukses', `Ujian untuk ${pausedSessions.length} siswa (${getActiveFilterLabel()}) berhasil dilanjutkan kembali.`);
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          }
        }
      ]
    );
  };

  // 5. Selesai Semua / Hentikan Semua (termasuk siswa mengerjakan, dijeda, maupun diblokir)
  const handleStopAllGlobal = async () => {
    const activeSessions = filteredSesiList.filter(
      (s) => s.sesi?.id && ['mengerjakan', 'dijeda', 'diblokir'].includes(s.sesi?.status)
    );
    if (activeSessions.length === 0) {
      Alert.alert('Info', `Tidak ada siswa yang sedang aktif ujian pada filter "${getActiveFilterLabel()}".`);
      return;
    }

    Alert.alert(
      'Selesaikan Seluruh Ujian di Filter?',
      `Sesi ujian untuk ${activeSessions.length} siswa pada filter "${getActiveFilterLabel()}" akan diselesaikan, nilai dihitung, dan siswa langsung kembali ke halaman Jadwal Ujian.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Selesaikan Semua',
          style: 'destructive',
          onPress: async () => {
            try {
              await finishSessionsFromProctor(activeSessions);
              Alert.alert(
                'Ujian Selesai',
                `Ujian telah diselesaikan untuk ${activeSessions.length} peserta (${getActiveFilterLabel()}). Apakah ${getSapaanPegawai()} ingin menandatangani Berita Acara & Daftar Hadir sekarang?`,
                [
                  { text: 'Nanti Saja', style: 'cancel' },
                  { text: 'Ya, Tanda Tangani', onPress: () => handleOpenSignModal() },
                ]
              );
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          }
        }
      ]
    );
  };

  // 6. Blokir Semua Siswa
  const handleBlockAllGlobal = async () => {
    const activeSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'mengerjakan');
    if (activeSessions.length === 0) {
      Alert.alert('Info', `Tidak ada siswa yang sedang aktif ujian pada filter "${getActiveFilterLabel()}" untuk diblokir.`);
      return;
    }

    Alert.alert(
      'Blokir Seluruh Siswa Aktif di Filter?',
      `${activeSessions.length} siswa aktif pada filter "${getActiveFilterLabel()}" akan diblokir dari lembar pengerjaan soal.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Blokir Semua',
          style: 'destructive',
          onPress: async () => {
            try {
              const promises = activeSessions.map(async (s) => {
                await supabase.from('cbt_sesi_siswa').update({ status: 'diblokir' }).eq('id', s.sesi.id);
                sendExamCommand('student_block_status', {
                  sesiId: s.sesi.id,
                  siswaId: s.id,
                  status: 'diblokir',
                });
              });
              await Promise.all(promises);
              Alert.alert('Sukses', `${activeSessions.length} siswa aktif (${getActiveFilterLabel()}) telah diblokir.`);
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          }
        }
      ]
    );
  };

  // 6b. Buka Blokir Semua Siswa
  const handleUnblockAllGlobal = async () => {
    const blockedSessions = filteredSesiList.filter(s => s.sesi?.id && (s.sesi?.status === 'diblokir' || s.status === 'diblokir'));
    if (blockedSessions.length === 0) {
      Alert.alert('Info', `Tidak ada siswa berstatus diblokir pada filter "${getActiveFilterLabel()}".`);
      return;
    }

    Alert.alert(
      'Buka Blokir Seluruh Siswa?',
      `${blockedSessions.length} siswa pada filter "${getActiveFilterLabel()}" akan dibuka blokirnya dan dapat melanjutkan ujian.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Buka Blokir Semua',
          onPress: async () => {
            try {
              const promises = blockedSessions.map(async (s) => {
                await supabase.from('cbt_sesi_siswa').update({ status: 'mengerjakan' }).eq('id', s.sesi.id);
                sendExamCommand('student_block_status', {
                  sesiId: s.sesi.id,
                  siswaId: s.id,
                  status: 'mengerjakan',
                });
              });
              await Promise.all(promises);
              Alert.alert('Sukses', `Blokir untuk ${blockedSessions.length} siswa (${getActiveFilterLabel()}) telah dibuka.`);
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          }
        }
      ]
    );
  };

  // 7. Mulai Lagi Ujian Seluruh Siswa Selesai
  const handleRestartAllGlobal = async () => {
    const finishedSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'selesai');
    if (finishedSessions.length === 0) {
      Alert.alert('Info', `Tidak ada siswa yang berstatus 'selesai' pada filter "${getActiveFilterLabel()}".`);
      return;
    }

    Alert.alert(
      'Mulai Lagi Ujian Seluruh Siswa dari Awal?',
      `${finishedSessions.length} siswa yang telah selesai pada filter "${getActiveFilterLabel()}" akan diulang dari awal (jawaban dikosongkan & nilai di-reset ke 0).`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Ulang Semua',
          onPress: async () => {
            try {
              const durationSecs = (selectedJadwal?.durasi_menit || 90) * 60;
              const sesiIds = finishedSessions.map((s) => s.sesi.id);
              await supabase.from('cbt_jawaban_siswa').delete().in('sesi_id', sesiIds);
              await supabase.from('cbt_log_pelanggaran').delete().in('sesi_id', sesiIds);

              const { error } = await supabase
                .from('cbt_sesi_siswa')
                .update({
                  status: 'mengerjakan',
                  waktu_mulai: new Date().toISOString(),
                  waktu_selesai: null,
                  sisa_detik: durationSecs,
                  skor_pg: 0,
                  skor_isian: 0,
                  skor_esai: 0,
                  nilai_akhir: 0,
                  total_pelanggaran: 0,
                })
                .in('id', sesiIds);
              if (error) throw error;

              Alert.alert('Sukses', `Ujian untuk ${finishedSessions.length} peserta telah di-reset dari awal (jawaban kosong & nilai 0).`);
              fetchSesiData(selectedJadwalId, currentRuangId);
            } catch (err: any) {
              Alert.alert('Gagal', err.message);
            }
          }
        }
      ]
    );
  };

  // Composite Tombol Utama #3: Toggle Jeda / Lanjutkan Semua
  const handleTogglePauseAllGlobal = () => {
    const pausedSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'dijeda');
    const runningSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'mengerjakan');

    if (pausedSessions.length > 0 && runningSessions.length === 0) {
      handleResumeAllGlobal();
    } else if (runningSessions.length > 0 && pausedSessions.length === 0) {
      handlePauseAllGlobal();
    } else if (pausedSessions.length > 0 && runningSessions.length > 0) {
      Alert.alert(
        'Kontrol Jeda / Lanjutkan',
        `Terdapat ${runningSessions.length} siswa mengerjakan dan ${pausedSessions.length} siswa dijeda.`,
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Jeda Semua Aktif', onPress: handlePauseAllGlobal },
          { text: 'Lanjutkan Semua Dijeda', onPress: handleResumeAllGlobal },
        ]
      );
    } else {
      Alert.alert('Info', `Tidak ada siswa yang sedang aktif atau dijeda pada filter "${getActiveFilterLabel()}".`);
    }
  };

  // Composite Tombol Utama #4: Toggle Blokir / Buka Blokir Semua
  const handleToggleBlockAllGlobal = () => {
    const blockedSessions = filteredSesiList.filter(s => s.sesi?.id && (s.sesi?.status === 'diblokir' || s.status === 'diblokir'));
    const activeSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'mengerjakan');

    if (blockedSessions.length > 0 && activeSessions.length === 0) {
      handleUnblockAllGlobal();
    } else if (activeSessions.length > 0 && blockedSessions.length === 0) {
      handleBlockAllGlobal();
    } else if (blockedSessions.length > 0 && activeSessions.length > 0) {
      Alert.alert(
        'Kontrol Blokir / Buka Blokir',
        `Terdapat ${activeSessions.length} siswa aktif dan ${blockedSessions.length} siswa diblokir.`,
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Buka Blokir Semua', onPress: handleUnblockAllGlobal },
          { text: 'Blokir Semua Aktif', style: 'destructive', onPress: handleBlockAllGlobal },
        ]
      );
    } else {
      Alert.alert('Info', `Tidak ada siswa yang aktif atau diblokir pada filter "${getActiveFilterLabel()}".`);
    }
  };

  // Composite Tombol Utama #5: Selesai Semua / Mulai Lagi Semua
  const handleStopOrRestartAllGlobal = () => {
    const finishedSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'selesai');
    const runningSessions = filteredSesiList.filter(
      (s) => s.sesi?.id && ['mengerjakan', 'dijeda', 'diblokir'].includes(s.sesi?.status)
    );

    if (finishedSessions.length > 0 && runningSessions.length === 0) {
      handleRestartAllGlobal();
    } else if (runningSessions.length > 0 && finishedSessions.length === 0) {
      handleStopAllGlobal();
    } else if (runningSessions.length > 0 && finishedSessions.length > 0) {
      Alert.alert(
        'Kontrol Selesai / Mulai Lagi',
        `Terdapat ${runningSessions.length} siswa belum selesai dan ${finishedSessions.length} siswa selesai.`,
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Selesaikan Semua Aktif', style: 'destructive', onPress: handleStopAllGlobal },
          { text: 'Mulai Lagi yang Selesai', onPress: handleRestartAllGlobal },
        ]
      );
    } else {
      Alert.alert('Info', `Tidak ada siswa yang aktif atau selesai pada filter "${getActiveFilterLabel()}".`);
    }
  };

  // Kirim Pesan Modal Submit
  const handleSendMessageSubmit = async () => {
    if (!pesanTeks.trim()) {
      Alert.alert('Peringatan', 'Silakan masukkan teks pesan.');
      return;
    }
    try {
      setSendingMsg(true);
      const msgText = pesanTeks.trim();
      const existingCmd = selectedJadwalId
        ? supabase.getChannels().find((c) => c.topic === `realtime:cbt_exam_cmd_${selectedJadwalId}`)
        : null;
      const cmdChan = existingCmd || (selectedJadwalId ? supabase.channel(`cbt_exam_cmd_${selectedJadwalId}`) : null);

      const targets = msgTarget?.sesi?.id
        ? [{ sesiId: msgTarget.sesi.id, siswaId: msgTarget.id }]
        : filteredSesiList
            .filter((s) => s.sesi?.id)
            .map((s) => ({ sesiId: s.sesi.id, siswaId: s.id }));

      if (targets.length > 0) {
        // 1. Simpan pesan ke cbt_log_pelanggaran (tanpa kolom timestamp yang tidak ada di skema Web!)
        const { error: logErr } = await supabase.from('cbt_log_pelanggaran').insert(
          targets.map((t) => ({
            sesi_id: t.sesiId,
            jenis_pelanggaran: 'pesan_pengawas',
            durasi_detik: 0,
            keterangan: msgText,
          }))
        );
        if (logErr) {
          console.warn('Error insert pesan_pengawas:', logErr);
        }

        // 2. Broadcast instan ke channel cbt_exam_cmd_${selectedJadwalId}
        if (cmdChan) {
          const sendAll = () => {
            targets.forEach((t) => {
              cmdChan
                .send({
                  type: 'broadcast',
                  event: 'proctor_message',
                  payload: {
                    sesiId: t.sesiId,
                    siswaId: t.siswaId,
                    message: msgText,
                    timestamp: Date.now(),
                  },
                })
                .catch(() => {});
            });
          };
          if (existingCmd) {
            sendAll();
          } else {
            cmdChan.subscribe((st: string) => {
              if (st === 'SUBSCRIBED') sendAll();
            });
          }
        }
      }

      if (msgTarget?.sesi?.id) {
        Alert.alert('Terkirim', `Pesan berhasil dikirim ke ${msgTarget.nama}.`);
      } else {
        Alert.alert('Terkirim', `Pesan masal telah disiarkan ke ${targets.length} peserta (${getActiveFilterLabel()}).`);
      }
      setIsMsgModalOpen(false);
      setPesanTeks('');
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    } finally {
      setSendingMsg(false);
    }
  };

  const formatDateIndo = (dateStr?: string) => {
    if (!dateStr) return '-';
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const parts = dateStr.split('T')[0].split('-');
    if (parts.length !== 3) return dateStr;
    return `${parseInt(parts[2], 10)} ${months[parseInt(parts[1], 10) - 1] || ''} ${parts[0]}`;
  };

  const calculateHari = (dateStr?: string) => {
    if (!dateStr) return '-';
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? '-' : days[d.getDay()];
  };

  const handleOpenSignModal = () => {
    setSignSvgData('');
    setIsSignModalOpen(true);
  };

  const handleSavePengawasSign = async () => {
    if (!selectedJadwal) return;
    if (!signSvgData) {
      Alert.alert('Peringatan', 'Silakan bubuhkan tanda tangan pengawas terlebih dahulu.');
      return;
    }
    setSavingSign(true);
    try {
      const targetRuangId =
        currentRuangId && currentRuangId !== 'semua'
          ? Number(currentRuangId)
          : selectedJadwal?.ruang_id || null;

      const totalTerdaftar = filteredSesiList.length;
      const totalHadir = filteredSesiList.filter(
        (s: any) => s.status === 'selesai' || s.status === 'mengerjakan' || s.status === 'dijeda'
      ).length;
      const totalTidakHadir = Math.max(0, totalTerdaftar - totalHadir);

      const { data: lembagaData } = await supabase
        .from('data_lembaga')
        .select('kecamatan')
        .limit(1)
        .maybeSingle();

      const titimangsa = `${lembagaData?.kecamatan || 'Compreng'}, ${formatDateIndo(
        new Date().toISOString().split('T')[0]
      )}`;

      const payload = {
        jadwal_id: Number(selectedJadwal.id),
        ruang_id: targetRuangId,
        pengawas_guru_id: currentGuru?.id ? Number(currentGuru.id) : selectedJadwal?.pengawas_guru_id || null,
        jumlah_terdaftar: totalTerdaftar,
        jumlah_hadir: totalHadir,
        jumlah_tidak_hadir: totalTidakHadir,
        catatan_pelaksanaan: signCatatan,
        tanda_tangan_pengawas: signSvgData,
        titimangsa,
      };

      let existingQuery = supabase
        .from('cbt_berita_acara')
        .select('id')
        .eq('jadwal_id', Number(selectedJadwal.id));
      if (targetRuangId) {
        existingQuery = existingQuery.eq('ruang_id', targetRuangId);
      } else {
        existingQuery = existingQuery.is('ruang_id', null);
      }
      const { data: existingRow } = await existingQuery.maybeSingle();

      if (existingRow?.id) {
        const { error } = await supabase
          .from('cbt_berita_acara')
          .update(payload)
          .eq('id', existingRow.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('cbt_berita_acara').insert([payload]);
        if (error) throw error;
      }

      setIsSignModalOpen(false);
      Alert.alert(
        'Tanda Tangan Tersimpan',
        `Pengesahan pengawas (${currentGuru?.nama || 'Pengawas'}) berhasil disimpan dan otomatis muncul di Berita Acara & Daftar Hadir.`
      );
    } catch (e: any) {
      Alert.alert('Gagal Menyimpan', e?.message || 'Gagal menyimpan tanda tangan pengawas.');
    } finally {
      setSavingSign(false);
    }
  };

  const fetchSignedPengawasForPrint = async () => {
    const targetRuangId =
      currentRuangId && currentRuangId !== 'semua'
        ? Number(currentRuangId)
        : selectedJadwal?.ruang_id || null;
    let q = supabase
      .from('cbt_berita_acara')
      .select('id, catatan_pelaksanaan, tanda_tangan_pengawas, pengawas:pengawas_guru_id(id, nama, nip)')
      .eq('jadwal_id', Number(selectedJadwal.id));
    if (targetRuangId) {
      q = q.eq('ruang_id', targetRuangId);
    }
    const { data: rows } = await q.order('id', { ascending: false }).limit(1);
    const ba = rows?.[0] || null;
    const pObj: any = Array.isArray(ba?.pengawas) ? ba?.pengawas[0] : ba?.pengawas;
    const nama = pObj?.nama || selectedJadwal?.pengawas?.nama || '( ........................................... )';
    const nip = pObj?.nip || selectedJadwal?.pengawas?.nip || '-';
    const ttdRaw = ba?.tanda_tangan_pengawas || '';
    let ttdHtml = '<div style="height:65px;"></div>';
    if (ttdRaw) {
      if (String(ttdRaw).trim().startsWith('<svg')) {
        ttdHtml = `<div class="ttd-svg-box" style="height:65px; display:flex; align-items:center; justify-content:center;">${ttdRaw}</div>`;
      } else {
        ttdHtml = `<img src="${ttdRaw}" style="max-height:65px; max-width:160px; object-fit:contain;" />`;
      }
    }
    return {
      nama,
      nip,
      ttdHtml,
      catatan: ba?.catatan_pelaksanaan || '',
    };
  };

  // Helper mengambil SOP bertanda tangan Ketua Panitia + Identitas Ketua (prioritas cbt_sop_persetujuan berttd, fallback cbt_persetujuan_guru & jabatan_guru)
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
    const latestSopRow = sopList[0] || {};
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

  const handlePrintHadirPeserta = async () => {
    if (!selectedJadwal) return;
    try {
      setPrintingDoc('hadir');
      const [lembagaRes, ketuaSop, signedPengawas] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        fetchKetuaAndSopForPrint(),
        fetchSignedPengawasForPrint(),
      ]);

      const lembaga = lembagaRes.data || {};
      const { sop, ketuaNama, ketuaNip, ttdKetuaHtml } = ketuaSop;

      // Ambil Tanda Tangan Daftar Hadir Siswa untuk jadwal ini
      const studentSigMap: Record<string, string> = {};
      try {
        const { data: sesiRows } = await supabase
          .from('cbt_sesi_siswa')
          .select('id, siswa_id')
          .eq('jadwal_id', selectedJadwal.id);
        if (sesiRows && sesiRows.length > 0) {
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

      const rowsHtml = filteredSesiList.map((s: any, idx: number) => `
        <tr style="height:34px;">
          <td style="border:1px solid #000; text-align:center; font-weight:bold;">${idx + 1}</td>
          <td style="border:1px solid #000; text-align:center; font-family:monospace;">${s.nipd || '-'}</td>
          <td style="border:1px solid #000; text-align:center; font-family:monospace;">${s.nisn || '-'}</td>
          <td style="border:1px solid #000; padding:0 8px; font-weight:600;">${s.nama || '-'}</td>
          <td style="border:1px solid #000; text-align:center;">${s.kelas || '-'}</td>
          <td style="border:1px solid #000; text-align:center;">${s.ruang_nama || currentRuangNama}</td>
          <td style="border:1px solid #000; padding:2px 4px; width:74px; font-size:10px; color:#555; vertical-align:middle;">${idx % 2 === 0 ? renderStudentSigHtml(s.id, idx + 1) : ''}</td>
          <td style="border:1px solid #000; padding:2px 4px; width:74px; font-size:10px; color:#555; vertical-align:middle;">${idx % 2 !== 0 ? renderStudentSigHtml(s.id, idx + 1) : ''}</td>
        </tr>
      `).join('');

      const htmlContent = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Daftar Hadir Peserta - ${selectedJadwal.nama_ujian}</title>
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

          <div class="doc-title">DAFTAR HADIR PESERTA ${selectedJadwal.jenis_ujian || 'CBT'}</div>
          <div style="text-align: center; font-size: 10pt; font-weight: bold; margin-bottom: 12px;">TAHUN AJARAN ${sop.tahun_ajaran || '2025/2026'}</div>

          <table class="meta-table">
            <tr>
              <td style="width: 18%;">Mata Pelajaran</td>
              <td style="width: 32%;">: <strong>${selectedJadwal.data_mapel?.nama_mapel || selectedJadwal.nama_ujian}</strong></td>
              <td style="width: 18%;">Hari / Tanggal</td>
              <td style="width: 32%;">: ${formatDateIndo(selectedJadwal.tanggal_ujian)}</td>
            </tr>
            <tr>
              <td>Ruang Ujian</td>
              <td>: <strong>${currentRuangNama}</strong></td>
              <td>Waktu Ujian</td>
              <td>: ${selectedJadwal.jam_mulai?.substring(0, 5)} - ${selectedJadwal.jam_selesai?.substring(0, 5)} WIB (${selectedJadwal.durasi_menit} Menit)</td>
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
              ${signedPengawas.ttdHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${signedPengawas.nama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${signedPengawas.nip}</p>
            </div>
            <div class="ttd-box">
              <p style="margin: 0;">${sop.titimangsa_tempat || 'Compreng'}, ${formatDateIndo(sop.titimangsa_tanggal || selectedJadwal.tanggal_ujian)}</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Ketua Panitia ${selectedJadwal.jenis_ujian || 'CBT'},</p>
              ${ttdKetuaHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${ketuaNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${ketuaNip}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      await Print.printAsync({ html: htmlContent });
    } catch (e: any) {
      Alert.alert('Gagal Mencetak', e.message || 'Terjadi kesalahan cetak daftar hadir.');
    } finally {
      setPrintingDoc(null);
    }
  };

  const handlePrintBeritaAcara = async () => {
    if (!selectedJadwal) return;
    try {
      setPrintingDoc('ba');
      const [lembagaRes, ketuaSop, signedPengawas] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        fetchKetuaAndSopForPrint(),
        fetchSignedPengawasForPrint(),
      ]);

      const lembaga = lembagaRes.data || {};
      const { sop, ketuaNama, ketuaNip, ttdKetuaHtml } = ketuaSop;
      const totalHadir = filteredSesiList.filter((s: any) => s.status === 'selesai' || s.status === 'mengerjakan' || s.status === 'dijeda').length;

      const htmlContent = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Berita Acara - ${selectedJadwal.nama_ujian}</title>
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

          <div class="doc-title">BERITA ACARA PELAKSANAAN UJIAN ${selectedJadwal.jenis_ujian || 'CBT'}</div>
          <div style="text-align: center; font-size: 10.5pt; font-weight: bold; margin-bottom: 16px;">TAHUN AJARAN ${sop.tahun_ajaran || '2025/2026'}</div>

          <p style="text-align: justify; text-indent: 28px;">
            Pada hari ini <strong>${calculateHari(selectedJadwal.tanggal_ujian)}</strong> tanggal <strong>${formatDateIndo(selectedJadwal.tanggal_ujian)}</strong>,
            telah diselenggarakan Ujian Berbasis Komputer (CBT) untuk mata pelajaran <strong>${selectedJadwal.data_mapel?.nama_mapel || selectedJadwal.nama_ujian}</strong>
            pada satuan pendidikan <strong>${lembaga.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien'}</strong> dengan rincian sebagai berikut:
          </p>

          <div class="meta-list">
            <div class="meta-row"><div class="meta-label">1. Sesi Ujian / Jenis</div><div class="meta-val">: ${selectedJadwal.nama_ujian} (${selectedJadwal.jenis_ujian || 'CBT'})</div></div>
            <div class="meta-row"><div class="meta-label">2. Ruang / Filter</div><div class="meta-val">: ${getActiveFilterLabel()}</div></div>
            <div class="meta-row"><div class="meta-label">3. Waktu Pelaksanaan</div><div class="meta-val">: Pukul ${selectedJadwal.jam_mulai?.substring(0, 5)} s.d. ${selectedJadwal.jam_selesai?.substring(0, 5)} WIB (${selectedJadwal.durasi_menit} Menit)</div></div>
            <div class="meta-row"><div class="meta-label">4. Jumlah Peserta</div><div class="meta-val">: Terdaftar ${filteredSesiList.length} Siswa | Hadir ${totalHadir} Siswa | Tidak Hadir ${Math.max(0, filteredSesiList.length - totalHadir)} Siswa</div></div>
          </div>

          <p style="font-weight: bold; margin-bottom: 4px;">Catatan Selama Ujian Berlangsung:</p>
          <div class="catatan-box">
            ${signedPengawas.catatan || 'Pelaksanaan ujian CBT berlangsung tertib, aman, dan terkendali. Tidak ditemukan kendala teknis ataupun kecurangan pada sistem proctoring ruang ujian.'}
          </div>

          <p style="text-align: justify;">
            Demikian berita acara pelaksanaan ujian ini dibuat dengan sesungguhnya dan penuh tanggung jawab untuk dipergunakan sebagaimana mestinya.
          </p>

          <div class="ttd-container">
            <div class="ttd-box">
              <p style="margin: 0; font-weight: bold;">Pengawas Ruang Ujian,</p>
              ${signedPengawas.ttdHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${signedPengawas.nama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9.5pt; color: #444;">NIP. ${signedPengawas.nip}</p>
            </div>
            <div class="ttd-box">
              <p style="margin: 0;">${sop.titimangsa_tempat || 'Compreng'}, ${formatDateIndo(sop.titimangsa_tanggal || selectedJadwal.tanggal_ujian)}</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Ketua Panitia ${selectedJadwal.jenis_ujian || 'CBT'},</p>
              ${ttdKetuaHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${ketuaNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9.5pt; color: #444;">NIP. ${ketuaNip}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      await Print.printAsync({ html: htmlContent });
    } catch (e: any) {
      Alert.alert('Gagal Mencetak', e.message || 'Terjadi kesalahan cetak berita acara.');
    } finally {
      setPrintingDoc(null);
    }
  };

  // Statistik Ringkasan (KPIs) berdasarkan filter aktif
  const totalSiswa = filteredSesiList.length;
  const mengerjakanCount = filteredSesiList.filter(s => s.status === 'mengerjakan' && isStudentPageOpen(s.id)).length;
  const selesaiCount = filteredSesiList.filter((s) => {
    if (s.status !== 'selesai') return false;
    return !getStudentMakeupMeta(s.sesi, s.status).isWaitingRemedial;
  }).length;
  const diblokirCount = filteredSesiList.filter(s => s.status === 'diblokir').length;

  // White Screen Loader saat pertama kali membuka halaman pengawasan sebelum card siap muncul
  if (initialLoading) {
    return (
      <View style={styles.whiteScreenLoader}>
        <ActivityIndicator size="large" color="#1E257F" />
        <Text style={styles.whiteLoaderTitle}>Memuat Ruang Pengawasan...</Text>
        <Text style={styles.whiteLoaderSub}>Menyiapkan data peserta dan koneksi realtime</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* =========================================================================
          1. HEADER DARK INDIGO (PERSIS GAMBAR REFERENSI)
      ========================================================================= */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerTopRow}>
          {/* Tombol Back Kotak Rounded Transparan */}
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtnSquare} activeOpacity={0.8}>
            <ChevronLeft color="#ffffff" size={26} />
          </TouchableOpacity>

          {/* Info Judul & Meta Pengawasan */}
          <View style={styles.headerTextCol}>
            <MarqueeText
              text={selectedJadwal?.nama_ujian || 'PSTS IPA Ganjil'}
              style={styles.headerTitleText}
            />

            {/* Nama Ruang - Otomatis terupdate dari filter yang aktif di halaman */}
            <MarqueeText
              text={`Ruang: ${currentRuangNama}`}
              style={styles.headerSubText}
            />

            <MarqueeText
              text={`Mata Ujian: ${selectedJadwal?.data_mapel?.nama_mapel || 'Ilmu Pengetahuan Alam'}`}
              style={styles.headerSubText}
            />
            <MarqueeText
              text={`Pengawas: ${selectedJadwal?.pengawas?.nama || 'Muhamad Nadiri'}`}
              style={styles.headerSubText}
            />
            {(bukaRemedial || bukaSusulan) && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                {bukaRemedial && (
                  <View style={{ backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d', paddingHorizontal: 7, paddingVertical: 1.5, borderRadius: 999 }}>
                    <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#92400e' }}>● REMEDIAL AKTIF</Text>
                  </View>
                )}
                {bukaSusulan && (
                  <View style={{ backgroundColor: '#ffe4e6', borderWidth: 1, borderColor: '#fda4af', paddingHorizontal: 7, paddingVertical: 1.5, borderRadius: 999 }}>
                    <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#9f1239' }}>● SUSULAN AKTIF</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </View>
      </View>

      {/* =========================================================================
          2. KPI CARDS BAR (4 Kartu Putih Seragam — Standar SMP IT HM 4C + Golden Ratio)
      ========================================================================= */}
      <View style={[styles.kpiRow, { gap: 8, paddingHorizontal: 16, paddingTop: 14 }]}>
        {/* TOTAL */}
        <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', paddingVertical: 10, paddingHorizontal: 8 }}>
          <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.3 }} numberOfLines={1}>TOTAL</Text>
          <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: '800', color: '#1E257F', marginTop: 4, fontVariant: ['tabular-nums'] }}>{totalSiswa}</Text>
        </View>

        {/* AKTIF */}
        <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', paddingVertical: 10, paddingHorizontal: 8 }}>
          <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.3 }} numberOfLines={1}>AKTIF</Text>
          <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: '800', color: '#047857', marginTop: 4, fontVariant: ['tabular-nums'] }}>{mengerjakanCount}</Text>
        </View>

        {/* SELESAI */}
        <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', paddingVertical: 10, paddingHorizontal: 8 }}>
          <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.3 }} numberOfLines={1}>SELESAI</Text>
          <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: '800', color: '#1E257F', marginTop: 4, fontVariant: ['tabular-nums'] }}>{selesaiCount}</Text>
        </View>

        {/* TERBLOKIR */}
        <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', paddingVertical: 10, paddingHorizontal: 8 }}>
          <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.3 }} numberOfLines={1}>TERBLOKIR</Text>
          <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: '800', color: '#B91C1C', marginTop: 4, fontVariant: ['tabular-nums'] }}>{diblokirCount}</Text>
        </View>
      </View>

      {/* FILTER RUANG, KELAS & PENCARIAN NAMA (PERSIS VERSI WEB APP) */}
      <View style={styles.filtersWrapper}>
        <View style={styles.dropdownRow}>
          {/* Dropdown Ruang */}
          <TouchableOpacity
            style={styles.filterDropdownBtn}
            onPress={() => setIsSwitchRuangModalOpen(true)}
            activeOpacity={0.7}
          >
            <View style={styles.filterBtnContent}>
              <Building size={14} color="#059669" />
              <MarqueeText text={currentRuangNama} style={styles.filterDropdownText} containerStyle={{ flex: 1 }} />
            </View>
            <ChevronDown size={14} color="#64748b" />
          </TouchableOpacity>

          {/* Dropdown Kelas */}
          <TouchableOpacity
            style={styles.filterDropdownBtn}
            onPress={() => setIsSwitchKelasModalOpen(true)}
            activeOpacity={0.7}
          >
            <View style={styles.filterBtnContent}>
              <Users size={14} color="#059669" />
              <MarqueeText
                text={selectedKelas === 'semua' ? 'Semua Kelas' : `Kelas ${selectedKelas}`}
                style={styles.filterDropdownText}
                containerStyle={{ flex: 1 }}
              />
            </View>
            <ChevronDown size={14} color="#64748b" />
          </TouchableOpacity>
        </View>

        {/* Pencarian Nama Siswa / NISN */}
        <View style={styles.searchRow}>
          <View style={styles.searchContainer}>
            <Search size={15} color="#94a3b8" style={{ marginRight: 6 }} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Cari nama siswa / NISN..."
              placeholderTextColor="#94a3b8"
              style={styles.searchInput}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                style={styles.searchClearBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={14} color="#64748b" />
              </TouchableOpacity>
            )}
          </View>
          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchQuery('')}
              style={styles.searchResetBtn}
              activeOpacity={0.7}
            >
              <Text style={styles.searchResetBtnText}>Reset</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Dokumen Cetak: Daftar Hadir Peserta & Berita Acara */}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <TouchableOpacity
            onPress={handlePrintHadirPeserta}
            disabled={printingDoc !== null}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              backgroundColor: '#ffffff',
              borderWidth: 1,
              borderColor: '#e2e8f0',
              borderRadius: 10,
              paddingVertical: 8,
              paddingHorizontal: 10,
            }}
            activeOpacity={0.7}
          >
            {printingDoc === 'hadir' ? (
              <ActivityIndicator size="small" color="#334155" />
            ) : (
              <Printer size={14} color="#64748b" />
            )}
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>Hadir Peserta</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleOpenSignModal}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              backgroundColor: '#1E257F',
              borderRadius: 10,
              paddingVertical: 8,
              paddingHorizontal: 8,
            }}
            activeOpacity={0.7}
          >
            <PenTool size={13} color="#fff" />
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>TTD Selesai</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handlePrintBeritaAcara}
            disabled={printingDoc !== null}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              backgroundColor: '#ffffff',
              borderWidth: 1,
              borderColor: '#e2e8f0',
              borderRadius: 10,
              paddingVertical: 8,
              paddingHorizontal: 10,
            }}
            activeOpacity={0.7}
          >
            {printingDoc === 'ba' ? (
              <ActivityIndicator size="small" color="#334155" />
            ) : (
              <FileText size={14} color="#64748b" />
            )}
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>Berita Acara</Text>
          </TouchableOpacity>
        </View>

        {showMakeupFilterBar && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginTop: 8 }}
            contentContainerStyle={{ gap: 6, paddingRight: 6 }}
          >
            {([
              { key: 'semua', label: `Semua (${baseFilteredSesiList.length})`, activeBg: '#1E257F' },
              { key: 'remedial_susulan', label: `Remedial & Susulan (${makeupCounts.combined})`, activeBg: '#4f46e5' },
              { key: 'remedial', label: `Remedial (${makeupCounts.remedial})`, activeBg: '#d97706' },
              { key: 'susulan', label: `Susulan (${makeupCounts.susulan})`, activeBg: '#e11d48' },
            ] as const).map((tab) => {
              const active = modeFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  onPress={() => setModeFilter(tab.key)}
                  activeOpacity={0.75}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 999,
                    backgroundColor: active ? tab.activeBg : '#f1f5f9',
                    borderWidth: 1,
                    borderColor: active ? tab.activeBg : '#e2e8f0',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '800',
                      color: active ? '#ffffff' : '#475569',
                    }}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </View>

      {isGlobalTimerPaused && (
        <View
          style={{
            marginHorizontal: 10,
            marginBottom: 8,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 12,
            backgroundColor: '#fef3c7',
            borderWidth: 1,
            borderColor: '#fcd34d',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <PauseCircle size={15} color="#b45309" />
          <Text style={{ flex: 1, fontSize: 11, fontWeight: '700', color: '#92400e' }}>
            Timer Ujian sedang DIJEDA (Pengaturan "Hentikan Timer Ujian" aktif). Matikan di Pengaturan Ujian agar countdown berjalan.
          </Text>
        </View>
      )}

      {/* =========================================================================
          3. GRID MULTI-CARD PENGAWASAN 2 KOLOM (PERSIS GAMBAR REFERENSI)
             - Foto profil atau live video streaming menjalar sebagai latar penuh (Layer 0)
             - Overlay Kelas & No. Meja (Kiri Atas)
             - Overlay Status Ujian & Waktu (Kanan Atas)
             - Overlay Nama Siswa & NISN/NIPD (Bawah)
             - 5 Tombol Aksi Mini (Bawah Card)
      ========================================================================= */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#231853" />
          <Text style={styles.loadingText}>Memuat ruang monitor pengawas...</Text>
        </View>
      ) : filteredSesiList.length === 0 ? (
        <View style={styles.centerBox}>
          <Text style={{ color: '#64748b', fontSize: 14, textAlign: 'center', marginHorizontal: 20 }}>
            {searchQuery.trim()
              ? `Tidak ada siswa yang cocok dengan pencarian "${searchQuery}".`
              : `Tidak ada siswa pada filter ini (${getActiveFilterLabel()}).`}
          </Text>
          <TouchableOpacity
            style={styles.switchRoomPromptBtn}
            onPress={() => {
              setSelectedKelas('semua');
              setSearchQuery('');
              setIsSwitchRuangModalOpen(true);
            }}
          >
            <Text style={{ color: '#ffffff', fontWeight: 'bold', fontSize: 13 }}>Reset Filter / Pilih Ruangan</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={styles.contentScroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 130 + Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20) }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                fetchSesiData(selectedJadwalId, currentRuangId);
              }}
              colors={['#231853']}
            />
          }
        >
          <View style={styles.studentGrid}>
            {filteredSesiList.map((item) => {
              const isMengerjakan = item.status === 'mengerjakan';
              const isSelesai = item.status === 'selesai';
              const isDijeda = item.status === 'dijeda';
              const isDiblokir = item.status === 'diblokir';
              const isPageOpen = isStudentPageOpen(item.id);
              const isAktif = isMengerjakan && isPageOpen;
              const makeup = getStudentMakeupMeta(item.sesi, item.status);

              const statusLabel = isAktif
                ? 'Mengerjakan'
                : makeup.isWaitingRemedial
                ? 'Remedial'
                : isSelesai
                ? 'Selesai'
                : isDijeda
                ? 'Dijeda'
                : isDiblokir
                ? 'Diblokir'
                : isMengerjakan
                ? 'Tidak Aktif'
                : makeup.isWaitingSusulan
                ? 'Susulan'
                : 'Belum Mulai';

              const makeupModeBadge =
                !makeup.isWaitingRemedial && !makeup.isWaitingSusulan
                  ? makeup.isSessionRemedial
                    ? { label: 'REMEDIAL', bg: 'rgba(217, 119, 6, 0.95)' }
                    : makeup.isSessionSusulan
                    ? { label: 'SUSULAN', bg: 'rgba(225, 29, 72, 0.95)' }
                    : null
                  : null;

              const liveSisa = getLiveSisaDetik(item);
              const waktuLabel = item.sesi?.id ? formatTimeWithSeconds(liveSisa) : 'Waktu';

              const liveFeed = liveVideoFeeds[item.id];
              const isFeedRecent = (liveFeed?.receivedAt || liveFeed?.timestamp) && (nowTs - (liveFeed.receivedAt || liveFeed.timestamp) < 45000);
              const hasLiveVideo = Boolean(liveFeed?.image && isFeedRecent);

              return (
                <View
                  key={item.id}
                  style={[
                    styles.cardContainer,
                    makeup.isWaitingRemedial
                      ? { borderWidth: 2, borderColor: '#f59e0b' }
                      : makeup.isWaitingSusulan
                      ? { borderWidth: 2, borderColor: '#f43f5e' }
                      : null,
                  ]}
                >
                  {/* ── LAYER 0: Background Penuh (Live Video atau Foto Profil Siswa) ── */}
                  {hasLiveVideo ? (
                    <Image
                      source={{ uri: liveFeed.image }}
                      style={styles.cardFullBg}
                      resizeMode="cover"
                      fadeDuration={0}
                    />
                  ) : item.foto_url ? (
                    <Image
                      source={{ uri: item.foto_url }}
                      style={styles.cardFullBg}
                      resizeMode="cover"
                      fadeDuration={0}
                    />
                  ) : (
                    <View style={styles.cardFullPlaceholder}>
                      <Users size={52} color="#64748b" />
                    </View>
                  )}

                  {/* Efek Vignette / Gradient Gelap Atas & Bawah agar overlay terbaca jernih */}
                  <View style={styles.cardVignetteTop} />
                  <View style={styles.cardVignetteBottom} />

                  {/* Indikator Live Dot jika ada streaming kamera */}
                  {hasLiveVideo && <View style={styles.liveIndicatorDot} />}

                  {/* Peringatan Anomali */}
                  {hasLiveVideo && liveFeed?.faceStatus !== 'normal' && (
                    <View style={styles.anomalyBanner}>
                      <Text style={styles.anomalyText}>⚠ ANOMALI</Text>
                    </View>
                  )}

                  {/* ── LAYER 1: Overlay Kiri Atas (Kelas & No. Meja) ── */}
                  <View style={styles.cardTopLeftOverlay}>
                    {/* Pill 1: Kelas */}
                    <View style={styles.overlayPill}>
                      <MarqueeText text={item.kelas || 'Kelas'} style={styles.overlayPillText} />
                    </View>

                    {/* Pill 2: No. Meja */}
                    <View style={styles.overlayPill}>
                      <MarqueeText
                        text={item.nomor_meja ? `No. Meja ${String(item.nomor_meja).padStart(2, '0')}` : 'No. Meja'}
                        style={styles.overlayPillText}
                      />
                    </View>
                  </View>

                  {/* ── LAYER 1: Overlay Kanan Atas (Status Ujian & Waktu Berdetik) ── */}
                  <View style={styles.cardTopRightOverlay}>
                    {/* Pill 1: Status Ujian */}
                    <View
                      style={[
                        styles.overlayPill,
                        isAktif
                          ? styles.pillMengerjakan
                          : makeup.isWaitingRemedial
                          ? { backgroundColor: 'rgba(217, 119, 6, 0.95)' }
                          : isSelesai
                          ? styles.pillSelesai
                          : isDijeda
                          ? styles.pillDijeda
                          : isDiblokir
                          ? styles.pillDiblokir
                          : isMengerjakan
                          ? { backgroundColor: 'rgba(71, 85, 105, 0.85)' }
                          : makeup.isWaitingSusulan
                          ? { backgroundColor: 'rgba(225, 29, 72, 0.95)' }
                          : null,
                      ]}
                    >
                      <MarqueeText text={statusLabel} style={styles.overlayPillText} />
                    </View>

                    {makeupModeBadge && (
                      <View style={[styles.overlayPill, { backgroundColor: makeupModeBadge.bg }]}>
                        <MarqueeText
                          text={makeupModeBadge.label}
                          style={[styles.overlayPillText, { fontSize: 8.5, fontWeight: '900' }]}
                        />
                      </View>
                    )}

                    {/* Pill 2: Waktu Berdetik */}
                    <View style={styles.overlayPill}>
                      <MarqueeText
                        text={waktuLabel}
                        style={[styles.overlayPillText, { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace' }]}
                      />
                    </View>
                  </View>

                  {/* ── LAYER 2 & 3: Overlay Bawah (Nama Siswa, NISN/NIPD 2 Baris, 5 Tombol Aksi Mini) ── */}
                  <View style={styles.cardBottomOverlay}>
                    {/* Pita Nama Siswa */}
                    <View style={styles.overlayNameBand}>
                      <MarqueeText text={item.nama || 'Nama Siswa'} style={styles.overlayNameText} />
                    </View>

                    {/* Pita NISN & NIPD (2 Baris Terpisah agar nomor terlihat semua) */}
                    <View style={styles.overlayNipdBand}>
                      <MarqueeText text={`NISN: ${item.nisn || '-'}`} style={styles.overlayNipdText} />
                      <MarqueeText text={`NIPD: ${item.nipd || '-'}`} style={styles.overlayNipdText} />
                    </View>

                    {/* Baris 5 Tombol Aksi Mini di Kartu Siswa (Persis Web-App) */}
                    <View style={styles.cardActionRow}>
                      {/* 1. Chat (Biru Muda) */}
                      <TouchableOpacity
                        style={[styles.cardBtnCircle, styles.btnChat]}
                        onPress={() => handleOpenDirectMsg(item)}
                        activeOpacity={0.7}
                      >
                        <MessageSquare size={13} color="#0284c7" />
                      </TouchableOpacity>

                      {/* 2. Tambah Waktu (Hijau Emerald) */}
                      <TouchableOpacity
                        style={[styles.cardBtnCircle, styles.btnPlus]}
                        onPress={() => handleOpenAddTimeModal(item)}
                        activeOpacity={0.7}
                      >
                        <Plus size={14} color="#ffffff" strokeWidth={3} />
                      </TouchableOpacity>

                      {/* 3. Jeda / Lanjutkan (Toggle) */}
                      {isDijeda ? (
                        <TouchableOpacity
                          style={[styles.cardBtnCircle, styles.btnPlay]}
                          onPress={() => handleResumeSingle(item)}
                          activeOpacity={0.7}
                        >
                          <Play size={13} color="#ffffff" fill="#ffffff" />
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[styles.cardBtnCircle, styles.btnPause]}
                          onPress={() => handlePauseSingle(item)}
                          activeOpacity={0.7}
                        >
                          <Pause size={13} color="#ffffff" />
                        </TouchableOpacity>
                      )}

                      {/* 4. Blokir / Buka Blokir (Gembok Terbuka Hijau / Gembok Tertutup Merah) */}
                      <TouchableOpacity
                        style={[
                          styles.cardBtnCircle,
                          { backgroundColor: isDiblokir ? '#dc2626' : '#16a34a' }
                        ]}
                        onPress={() => handleToggleBlockSingle(item)}
                        activeOpacity={0.7}
                      >
                        {isDiblokir ? (
                          <Lock size={13} color="#ffffff" />
                        ) : (
                          <Unlock size={13} color="#ffffff" />
                        )}
                      </TouchableOpacity>

                      {/* 5. Force Stop / Mulai Lagi (Panah Melingkar untuk Selesai) */}
                      {isSelesai ? (
                        <TouchableOpacity
                          style={[styles.cardBtnCircle, { backgroundColor: '#2563eb' }]}
                          onPress={() => handleRestartSingle(item)}
                          activeOpacity={0.7}
                        >
                          <RotateCcw size={13} color="#ffffff" />
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[styles.cardBtnCircle, styles.btnStop]}
                          onPress={() => handleForceStopSingle(item)}
                          activeOpacity={0.7}
                        >
                          <Ban size={13} color="#ffffff" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}

      {/* =========================================================================
      {/* =========================================================================
          4. FIXED BOTTOM DOCKED ACTION BAR (5 TOMBOL UTAMA PERSIS KONSEP CARD SISWA)
      ========================================================================= */}
      {(() => {
        const isAnyPaused = filteredSesiList.some(s => s.sesi?.status === 'dijeda');
        const isAnyRunning = filteredSesiList.some(s => s.sesi?.status === 'mengerjakan');
        const isAnyBlocked = filteredSesiList.some(s => s.sesi?.status === 'diblokir' || s.status === 'diblokir');
        const startedSessions = filteredSesiList.filter(s => s.sesi?.id && s.sesi?.status !== 'belum_mulai');
        const hasUnfinishedActive = filteredSesiList.some(s => s.sesi?.id && ['mengerjakan', 'dijeda', 'diblokir'].includes(s.sesi?.status));
        const hasWaitingMakeup = filteredSesiList.some((s) => {
          const m = getStudentMakeupMeta(s.sesi, s.status);
          return m.isWaitingRemedial || m.isWaitingSusulan;
        });
        const isAllFinished =
          startedSessions.length > 0 &&
          !hasUnfinishedActive &&
          !hasWaitingMakeup &&
          startedSessions.every(s => s.sesi?.status === 'selesai');

        return (
          <View
            style={[
              styles.bottomMassBar,
              { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20) + 14 }
            ]}
          >
            {/* 1. Chat / Pesan Massal (Biru Muda) */}
            <TouchableOpacity
              style={[styles.massBtn, styles.massChatBtn]}
              onPress={handleOpenBroadcastMsg}
              activeOpacity={0.8}
            >
              <MessageSquare size={22} color="#0284c7" />
            </TouchableOpacity>

            {/* 2. Tambah Waktu Semua (Hijau Emerald) */}
            <TouchableOpacity
              style={[styles.massBtn, styles.massPlusBtn]}
              onPress={() => handleOpenAddTimeModal(null)}
              activeOpacity={0.8}
            >
              <PlusCircle size={22} color="#ffffff" />
            </TouchableOpacity>

            {/* 3. Jeda / Lanjutkan Semua (Orange / Hijau) */}
            <TouchableOpacity
              style={[styles.massBtn, isAnyPaused && !isAnyRunning ? styles.massPlayBtn : styles.massPauseBtn]}
              onPress={handleTogglePauseAllGlobal}
              activeOpacity={0.8}
            >
              {isAnyPaused && !isAnyRunning ? (
                <PlayCircle size={22} color="#ffffff" />
              ) : (
                <PauseCircle size={22} color="#ffffff" />
              )}
            </TouchableOpacity>

            {/* 4. Blokir / Buka Blokir Semua (Merah / Hijau) */}
            <TouchableOpacity
              style={[styles.massBtn, isAnyBlocked && !isAnyRunning ? styles.massUnlockBtn : styles.massLockBtn]}
              onPress={handleToggleBlockAllGlobal}
              activeOpacity={0.8}
            >
              {isAnyBlocked && !isAnyRunning ? (
                <Unlock size={22} color="#ffffff" />
              ) : (
                <Lock size={22} color="#ffffff" />
              )}
            </TouchableOpacity>

            {/* 5. Force Selesai / Mulai Lagi Semua (Merah / Biru) */}
            <TouchableOpacity
              style={[styles.massBtn, isAllFinished ? styles.massRestartBtn : styles.massStopBtn]}
              onPress={handleStopOrRestartAllGlobal}
              activeOpacity={0.8}
            >
              {isAllFinished ? (
                <RotateCcw size={22} color="#ffffff" />
              ) : (
                <Ban size={22} color="#ffffff" />
              )}
            </TouchableOpacity>
          </View>
        );
      })()}

      {/* =========================================================================
          5. MODAL PILIH / BERALIH RUANGAN PENGAWASAN
      ========================================================================= */}
      <Modal
        visible={isSwitchRuangModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsSwitchRuangModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Building size={18} color="#231853" />
                <Text style={styles.modalTitleText}>Pilih Ruangan Pengawasan</Text>
              </View>
              <TouchableOpacity onPress={() => setIsSwitchRuangModalOpen(false)}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubText}>
              Pilih ruangan untuk memfilter tampilan monitor siswa ujian:
            </Text>

            <ScrollView style={{ maxHeight: 260 }}>
              {availableRuangTabs.map((tab) => {
                const isSelected = String(tab.id) === String(currentRuangId);
                return (
                  <TouchableOpacity
                    key={tab.id}
                    style={[
                      styles.roomSelectOption,
                      isSelected && styles.roomSelectOptionActive,
                    ]}
                    onPress={() => {
                      setCurrentRuangId(String(tab.id));
                      setIsSwitchRuangModalOpen(false);
                      fetchSesiData(selectedJadwalId, String(tab.id));
                    }}
                  >
                    <Text
                      style={[
                        styles.roomSelectOptionText,
                        isSelected && styles.roomSelectOptionTextActive,
                      ]}
                    >
                      {tab.nama} ({tab.count} siswa)
                    </Text>
                    {isSelected && <Check size={18} color="#231853" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* =========================================================================
          MODAL PILIH KELAS (DROPDOWN MODAL SEPERTI WEB APP)
      ========================================================================= */}
      <Modal
        visible={isSwitchKelasModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsSwitchKelasModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Users size={18} color="#231853" />
                <Text style={styles.modalTitleText}>Pilih Kelas Pengawasan</Text>
              </View>
              <TouchableOpacity onPress={() => setIsSwitchKelasModalOpen(false)}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubText}>
              Pilih kelas untuk memfilter tampilan monitor siswa ujian:
            </Text>

            <ScrollView style={{ maxHeight: 260 }}>
              {availableKelasList.map((k) => {
                const isSelected = selectedKelas === k;
                const count = k === 'semua' ? sesiList.length : sesiList.filter((s) => s.kelas === k).length;
                return (
                  <TouchableOpacity
                    key={k}
                    style={[
                      styles.roomSelectOption,
                      isSelected && styles.roomSelectOptionActive,
                    ]}
                    onPress={() => {
                      setSelectedKelas(k);
                      setIsSwitchKelasModalOpen(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.roomSelectOptionText,
                        isSelected && styles.roomSelectOptionTextActive,
                      ]}
                    >
                      {k === 'semua' ? 'Semua Kelas' : `Kelas ${k}`} ({count} siswa)
                    </Text>
                    {isSelected && <Check size={18} color="#231853" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* =========================================================================
          6. MODAL KIRIM PESAN (DIRECT / BROADCAST)
      ========================================================================= */}
      <Modal
        visible={isMsgModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsMsgModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MessageSquare size={18} color="#231853" />
                <Text style={styles.modalTitleText}>
                  {msgTarget ? `Kirim Pesan ke ${msgTarget.nama}` : 'Kirim Pesan Masal Seluruh Ruangan'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsMsgModalOpen(false)}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubText}>
              {msgTarget
                ? 'Pesan peringatan akan tampil langsung di layar ujian siswa bersangkutan.'
                : 'Peringatan akan disiarkan ke seluruh perangkat peserta di ruangan ini.'}
            </Text>

            <TextInput
              style={styles.modalTextInput}
              multiline
              numberOfLines={4}
              placeholder="Contoh: Harap tertib, jangan berbicara atau menoleh selama ujian!"
              value={pesanTeks}
              onChangeText={setPesanTeks}
              textAlignVertical="top"
            />

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsMsgModalOpen(false)}
                disabled={sendingMsg}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalSendBtn}
                onPress={handleSendMessageSubmit}
                disabled={sendingMsg}
              >
                {sendingMsg ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Send size={15} color="#fff" />
                    <Text style={styles.modalSendBtnText}>Kirim Pesan</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* =========================================================================
          7. MODAL TAMBAH WAKTU UJIAN DINAMIS
      ========================================================================= */}
      <Modal
        visible={isTimeModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsTimeModalOpen(false)}
      >
        <View style={styles.modalOverlayCenter}>
          <View style={styles.modalCardCenter}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <PlusCircle size={20} color="#16a34a" />
                <Text style={styles.modalTitleText}>Tambah Waktu Ujian</Text>
              </View>
              <TouchableOpacity onPress={() => setIsTimeModalOpen(false)}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubText}>
              {timeTargetStudent
                ? `Tambahkan durasi pengerjaan untuk ${timeTargetStudent.nama}:`
                : 'Tambahkan durasi pengerjaan untuk seluruh siswa aktif di ruangan:'}
            </Text>

            {/* Tombol Pilihan Cepat Menit */}
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              {['5', '10', '15', '30'].map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setInputMinutes(m)}
                  style={{
                    flex: 1,
                    paddingVertical: 9,
                    borderRadius: 10,
                    backgroundColor: inputMinutes === m ? '#16a34a' : '#f1f5f9',
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: inputMinutes === m ? '#15803d' : '#e2e8f0',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: 'bold',
                      color: inputMinutes === m ? '#ffffff' : '#334155',
                    }}
                  >
                    +{m}m
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 6 }}>
              Atau ketik jumlah menit manual:
            </Text>

            <TextInput
              style={{
                backgroundColor: '#f8fafc',
                borderWidth: 1,
                borderColor: '#cbd5e1',
                borderRadius: 12,
                padding: 12,
                fontSize: 16,
                fontWeight: 'bold',
                color: '#0f172a',
                textAlign: 'center',
                marginBottom: 16,
              }}
              keyboardType="number-pad"
              value={inputMinutes}
              onChangeText={setInputMinutes}
              placeholder="Contoh: 15"
              placeholderTextColor="#94a3b8"
            />

            <View style={styles.modalFooter}>
              <TouchableOpacity
                onPress={() => setIsTimeModalOpen(false)}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleTimeSubmit}
                style={[styles.modalSendBtn, { backgroundColor: '#16a34a' }]}
              >
                <PlusCircle size={16} color="#ffffff" />
                <Text style={styles.modalSendBtnText}>Tambahkan Waktu</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Tanda Tangan Pengawas Selesai Ujian (3b & 4b) */}
      <Modal visible={isSignModalOpen} transparent animationType="slide" onRequestClose={() => setIsSignModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#1E257F' }}>
                  Tanda Tangan Pengawas Selesai Ujian
                </Text>
                <Text style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  Nama & TTD {getSapaanPegawai()} otomatis tercantum di Berita Acara & Daftar Hadir
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsSignModalOpen(false)} style={{ padding: 4 }}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <View
              style={{
                backgroundColor: '#EEF2FF',
                borderRadius: 10,
                padding: 10,
                marginBottom: 12,
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 11, color: '#334155' }}>
                Pengawas: <Text style={{ fontWeight: '800', color: '#1E257F' }}>{currentGuru?.nama || 'Pengawas Login'}</Text>
              </Text>
              <Text style={{ fontSize: 11, color: '#334155' }}>
                Filter Aktif: <Text style={{ fontWeight: '700' }}>{getActiveFilterLabel()}</Text>
              </Text>
              <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700' }}>
                Hadir: {filteredSesiList.filter((s: any) => ['selesai', 'mengerjakan', 'dijeda'].includes(s.status)).length} / {filteredSesiList.length} Siswa Terdaftar
              </Text>
            </View>

            <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 4 }}>
              Catatan Pelaksanaan
            </Text>
            <TextInput
              value={signCatatan}
              onChangeText={setSignCatatan}
              multiline
              numberOfLines={2}
              style={{
                borderWidth: 1,
                borderColor: '#cbd5e1',
                borderRadius: 10,
                padding: 10,
                fontSize: 12,
                color: '#1e293b',
                marginBottom: 12,
                minHeight: 54,
                textAlignVertical: 'top',
              }}
            />

            <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 }}>
              Goresan Tanda Tangan
            </Text>
            <PengawasSignatureCanvas onChange={setSignSvgData} height={150} />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <TouchableOpacity
                onPress={() => setIsSignModalOpen(false)}
                style={styles.modalCancelBtn}
                disabled={savingSign}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSavePengawasSign}
                style={[styles.modalSendBtn, { backgroundColor: '#1E257F', flex: 1 }, savingSign && { opacity: 0.7 }]}
                disabled={savingSign}
              >
                {savingSign ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Check size={16} color="#ffffff" />
                )}
                <Text style={styles.modalSendBtnText}>
                  {savingSign ? 'Menyimpan...' : 'Simpan Pengesahan'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  whiteScreenLoader: {
    flex: 1,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  whiteLoaderTitle: {
    marginTop: 14,
    fontSize: 15,
    fontWeight: '800',
    color: '#1E257F',
  },
  whiteLoaderSub: {
    marginTop: 4,
    fontSize: 12,
    color: '#94a3b8',
    textAlign: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },

  // 1. Header Dark Indigo
  header: {
    backgroundColor: '#1E257F',
    paddingTop: Platform.OS === 'ios' ? 48 : 44,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtnSquare: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitleText: {
    fontSize: 22,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: -0.3,
  },
  ruangHeaderButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  headerSubText: {
    fontSize: 12.5,
    color: '#e2e8f0',
    marginTop: 1.5,
    fontWeight: '500',
  },

  // 2. KPI Cards Bar
  kpiRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    marginTop: 10,
    marginBottom: 6,
  },
  kpiBox: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiBoxTotal: {
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
  },
  kpiBoxAktif: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  kpiBoxSelesai: {
    backgroundColor: '#faf5ff',
    borderColor: '#e9d5ff',
  },
  kpiBoxAnomali: {
    backgroundColor: '#fff1f2',
    borderColor: '#fecdd3',
  },
  kpiLabelText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  kpiValueText: {
    fontSize: 19,
    fontWeight: '900',
    marginTop: 1,
  },

  // 3. Student Grid (2 Kolom)
  contentScroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 1,
    paddingTop: 2,
    paddingBottom: 20,
  },
  studentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },

  // Card Container (2 Kolom) - Lengkungan Sudut Modern & Elegan
  cardContainer: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    backgroundColor: '#1e293b',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#ffffff',
    marginBottom: 4,
    overflow: 'hidden',
    position: 'relative',
  },

  // Layer 0: Background Penuh
  cardFullBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  cardFullPlaceholder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Vignette Gradient Gelap
  cardVignetteTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 70,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  cardVignetteBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 90,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },

  // Indikator Live & Anomali
  liveIndicatorDot: {
    position: 'absolute',
    top: 6,
    left: '50%',
    marginLeft: -4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22c55e',
    borderWidth: 1,
    borderColor: '#ffffff',
  },
  anomalyBanner: {
    position: 'absolute',
    top: '38%',
    left: 10,
    right: 10,
    backgroundColor: 'rgba(220, 38, 38, 0.9)',
    borderRadius: 6,
    paddingVertical: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  anomalyText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },

  // Layer 1: Overlay Kiri Atas
  cardTopLeftOverlay: {
    position: 'absolute',
    top: 5,
    left: 5,
    flexDirection: 'column',
    gap: 3,
    alignItems: 'flex-start',
  },

  // Layer 1: Overlay Kanan Atas
  cardTopRightOverlay: {
    position: 'absolute',
    top: 5,
    right: 5,
    flexDirection: 'column',
    gap: 3,
    alignItems: 'flex-end',
  },

  // Overlay Pills
  overlayPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 9,
  },
  overlayPillText: {
    color: '#ffffff',
    fontSize: 9.5,
    fontWeight: 'bold',
  },
  pillMengerjakan: {
    backgroundColor: 'rgba(22, 163, 74, 0.85)',
  },
  pillSelesai: {
    backgroundColor: 'rgba(147, 51, 234, 0.85)',
  },
  pillDijeda: {
    backgroundColor: 'rgba(217, 119, 6, 0.85)',
  },
  pillDiblokir: {
    backgroundColor: 'rgba(220, 38, 38, 0.85)',
  },

  // Layer 2 & 3: Overlay Bawah
  cardBottomOverlay: {
    position: 'absolute',
    bottom: 5,
    left: 5,
    right: 5,
    flexDirection: 'column',
  },
  overlayNameBand: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 7,
    marginBottom: 2,
  },
  overlayNameText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontWeight: 'bold',
  },
  overlayNipdBand: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 7,
    marginBottom: 4,
  },
  overlayNipdText: {
    color: '#cbd5e1',
    fontSize: 9.5,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },

  // Baris 5 Tombol Aksi Mini di Kartu
  cardActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 1,
    marginTop: 1,
  },
  cardBtnCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnChat: {
    backgroundColor: '#e0f2fe',
  },
  btnPlus: {
    backgroundColor: '#22c55e',
  },
  btnPause: {
    backgroundColor: '#f59e0b',
  },
  btnPlay: {
    backgroundColor: '#16a34a',
  },
  btnStop: {
    backgroundColor: '#ef4444',
  },

  // 4. Fixed Bottom Docked Action Bar (5 Tombol Serentak)
  bottomMassBar: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 44 : 26,
    gap: 10,
  },
  massBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  massChatBtn: {
    backgroundColor: '#e0f2fe',
  },
  massPlusBtn: {
    backgroundColor: '#00e676',
  },
  massPauseBtn: {
    backgroundColor: '#ff9100',
  },
  massPlayBtn: {
    backgroundColor: '#16a34a',
  },
  massLockBtn: {
    backgroundColor: '#dc2626',
  },
  massUnlockBtn: {
    backgroundColor: '#16a34a',
  },
  massStopBtn: {
    backgroundColor: '#be123c',
  },
  massRestartBtn: {
    backgroundColor: '#2563eb',
  },

  // Modal Styling di Tengah Layar (Pop Up Waktu Ditengah Layar)
  modalOverlayCenter: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCardCenter: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 22,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
  },

  // Center Box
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
    fontWeight: '500',
  },
  switchRoomPromptBtn: {
    marginTop: 14,
    backgroundColor: '#231853',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
  },

  // Modal Styling
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  modalTitleText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
  },
  modalSubText: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 12,
    lineHeight: 16,
  },
  modalTextInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    color: '#0f172a',
    minHeight: 90,
    marginBottom: 16,
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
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
  modalSendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#231853',
  },
  modalSendBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },

  // Room Select Option
  roomSelectOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  roomSelectOptionActive: {
    backgroundColor: '#e0e7ff',
    borderColor: '#6366f1',
  },
  roomSelectOptionText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  roomSelectOptionTextActive: {
    color: '#231853',
    fontWeight: '800',
  },

  // Filter Wrapper & Dropdown Selectors
  filtersWrapper: {
    backgroundColor: '#ffffff',
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 6,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  dropdownRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterDropdownBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  filterBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 4,
  },
  filterDropdownText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginLeft: 6,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'ios' ? 8 : 4,
  },
  searchInput: {
    flex: 1,
    fontSize: 12,
    color: '#1e293b',
    padding: 0,
  },
  searchClearBtn: {
    padding: 2,
  },
  searchResetBtn: {
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 8 : 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  searchResetBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },

  // Kelas Filter Bar
  kelasFilterContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 8,
  },
  kelasFilterLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    marginLeft: 4,
  },
  kelasFilterScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 16,
  },
  kelasFilterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  kelasFilterChipActive: {
    backgroundColor: '#231853',
    borderColor: '#231853',
  },
  kelasFilterText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  kelasFilterTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
});
