import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  BackHandler,
  AppState,
  ToastAndroid,
  RefreshControl,
  StatusBar,
  Image,
  PanResponder,
  Keyboard,
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CryptoJS from 'crypto-js';
import CbtMobileMathText from '../components/CbtMobileMathText';
import CbtZoomableImage, { CbtImageLightboxOverlay } from '../components/CbtZoomableImage';
import CbtSecureKeyboard, { type SecureKeyboardLanguage } from '../components/CbtSecureKeyboard';
import { isPredominantlyArabicText } from '../utils/arabicTextHelper';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutGrid,
  Check,
  CheckCircle,
  AlertCircle,
  Camera,
  Eye,
  CheckSquare,
  Square,
  Send,
  HelpCircle,
  ShieldCheck,
  ShieldAlert,
  Minimize2,
  Maximize2,
  User,
  BookOpen,
  Play,
  QrCode,
  FileQuestion,
  RefreshCw,
  Lock
} from 'lucide-react-native';
import { supabase } from '../../services/supabaseClient';
import { resolveFreshSiswaSession } from '../utils/resolveFreshSiswaSession';
import { checkSiswaCbtExamEligibility, clearSiswaEligibilityCache } from '../utils/cbtKeuanganHelper';
import { parseBankDeskripsiMeta } from '../utils/cbtKisiKisiHelper';
import {
  computeStudentExamRanks,
  isActiveStudentRow,
  type ParticipantRankMeta,
} from '../utils/cbtRankingHelper';
import {
  evaluateTextInputBurst,
  applySecureKeyAction,
  type SecureKeyAction,
  type TextSelectionRange,
} from '../utils/cbtAntiTranslateHelper';
import {
  DEFAULT_CBT_SOAL_POLICY,
  resolveSoalPolicySettings,
  countPlainWords,
  enforceMaxWordsInput,
  filterExamQuestionsByPolicy,
  normalizeJenisSoal,
  annotateExamQuestionsBySection,
  buildExamSectionGroups,
} from '../utils/cbtSoalGroupingHelper';
import {
  DEFAULT_CBT_TIME_SETTINGS,
  resolveExamTimeFlags,
  mergeExamTimeSettings,
  buildExamDateTimeMs,
  evaluateExamScheduleWindow,
  resolveSessionFinishDeadline,
} from '../utils/cbtExamTimeHelper';
import { autoFinalizeExpiredCbtSessions } from '../services/cbt/cbtAutoFinalizeService';
import {
  resolveJadwalRemedialSusulanFlags,
  extractRemedialBaseScore,
  upsertRemedialBaseScoreTag,
  countAnsweredQuestions,
  fetchMinRegularPassingScore,
  applyRemedialSusulanScoreRule,
} from '../utils/cbtRemedialSusulanHelper';
import Svg, { Path, SvgXml } from 'react-native-svg';
import { sanitizeSvgXmlForMobile } from '../utils/cbtSvgSanitizer';

const DEFAULT_PENGATURAN_UJIAN = {
  ...DEFAULT_CBT_TIME_SETTINGS,
  ...DEFAULT_CBT_SOAL_POLICY,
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
  gunakan_keyboard_aman: false,
};

// Helper retry otomatis dengan backoff + jitter untuk operasi tulis Supabase saat 113+ siswa submit serentak
async function runSupabaseMutationWithRetry<T extends { error?: any }>(
  executor: () => PromiseLike<T>,
  maxAttempts = 3
): Promise<T> {
  let lastError: any = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await executor();
      if (!res?.error) return res;
      lastError = res.error;
    } catch (err) {
      lastError = err;
    }
    if (attempt < maxAttempts) {
      const baseDelay = attempt === 1 ? 700 : attempt === 2 ? 1600 : 3000;
      const jitter = Math.floor(Math.random() * 450);
      await new Promise((r) => setTimeout(r, baseDelay + jitter));
    }
  }
  throw lastError || new Error('Gagal menyimpan data ke server setelah beberapa percobaan.');
}

// Kanvas Tanda Tangan Digital Siswa (Item 3 — Bukti Daftar Hadir Ujian)
function StudentSignatureCanvas({
  onChange,
  height = 135,
}: {
  onChange: (svgStr: string) => void;
  height?: number;
}) {
  const [paths, setPaths] = useState<string[]>([]);
  const [currentPath, setCurrentPath] = useState('');
  const [canvasWidth, setCanvasWidth] = useState(280);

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
              const w = canvasWidth > 0 ? canvasWidth : 280;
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
    <View style={{ width: '100%' }}>
      <View
        style={{
          height,
          borderWidth: 1.5,
          borderStyle: 'dashed',
          borderColor: '#94a3b8',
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
            <Text style={{ fontSize: 12, color: '#94a3b8' }}>Goreskan tanda tangan kamu di sini</Text>
          </View>
        )}
      </View>
      <TouchableOpacity
        onPress={() => {
          setPaths([]);
          setCurrentPath('');
          onChange('');
        }}
        style={{ alignSelf: 'flex-end', marginTop: 4, paddingVertical: 3, paddingHorizontal: 6 }}
      >
        <Text style={{ fontSize: 11, fontWeight: '700', color: '#dc2626' }}>Hapus & Ulangi</Text>
      </TouchableOpacity>
    </View>
  );
}

// Helper Render Gambar Soal & Opsi PG (M2: Mendukung data:image/svg+xml dari Generator AI + URL gambar normal)
function CbtExamImage({
  uri,
  height = 200,
  width = '100%',
  borderRadius = 10,
}: {
  uri?: string | null;
  height?: number;
  width?: number | `${number}%`;
  borderRadius?: number;
}) {
  const [imgLoading, setImgLoading] = useState(true);
  const [imgError, setImgError] = useState(false);

  if (!uri) return null;
  const trimmed = String(uri).trim();

  if (trimmed.startsWith('data:image/svg+xml')) {
    let xml = '';
    try {
      if (trimmed.includes(';base64,')) {
        const b64 = trimmed.split(';base64,')[1] || '';
        const parsed = CryptoJS.enc.Base64.parse(b64);
        xml = CryptoJS.enc.Utf8.stringify(parsed);
      } else if (trimmed.includes(',')) {
        xml = decodeURIComponent(trimmed.substring(trimmed.indexOf(',') + 1));
      }
    } catch (_e) {
      xml = '';
    }
    xml = sanitizeSvgXmlForMobile(xml);
    if (xml && xml.includes('<svg')) {
      return (
        <View
          style={{
            width,
            height,
            borderRadius,
            overflow: 'hidden',
            backgroundColor: '#ffffff',
            borderWidth: 1,
            borderColor: '#e2e8f0',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 4,
          }}
        >
          <SvgXml key={xml} xml={xml} width="100%" height="100%" />
        </View>
      );
    }
  }

  return (
    <View
      style={{
        width,
        height,
        borderRadius,
        overflow: 'hidden',
        backgroundColor: '#ffffff',
        borderWidth: 1,
        borderColor: '#e2e8f0',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {imgLoading && !imgError && (
        <ActivityIndicator
          size="small"
          color="#1E257F"
          style={{ position: 'absolute', zIndex: 2 }}
        />
      )}
      {imgError ? (
        <Text style={{ fontSize: 11, color: '#94a3b8' }}>Gambar tidak dapat dimuat</Text>
      ) : (
        <Image
          source={{ uri: trimmed }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="contain"
          onLoadEnd={() => setImgLoading(false)}
          onError={() => {
            setImgLoading(false);
            setImgError(true);
          }}
        />
      )}
    </View>
  );
}
import {
  calculateCbtFinalScore,
  resolveCbtSkemaKonversi,
  DEFAULT_CBT_KKM,
  fetchMapelKkm,
} from '../services/cbt/scoringService';
import {
  analyzeMobileFrame,
  createFaceBaseline,
  FaceCalibrationBaseline,
} from '../services/cbt/mobileFaceDetector';
import MediaPipeProctorEngine, {
  MediaPipeEngineStatus,
  MediaPipeFaceStatus,
  MediaPipeProctorHandle,
} from '../components/MediaPipeProctorEngine';
import {
  evaluateShortAnswer,
  evaluateAnswersBatchWithAI,
  evaluateEssayLocalFallback,
  BatchGradingInputItem,
} from '../services/cbt/aiGradingService';

const SECRET_KEY = process.env.EXPO_PUBLIC_KARTU_SISWA_SECRET || "KARTU_SISWA_SECRET";

// Helper robust parsing opsi jawaban pilihan ganda
const parseOpsiJawaban = (rawOpsi: any): Array<{ id: string; text: string; gambar_url?: string }> => {
  if (!rawOpsi) return [];
  let parsed = rawOpsi;
  if (typeof rawOpsi === 'string') {
    try {
      parsed = JSON.parse(rawOpsi);
    } catch {
      return [];
    }
  }
  if (Array.isArray(parsed)) {
    return parsed.map((item: any, idx: number) => {
      const defaultId = String.fromCharCode(65 + idx);
      if (typeof item === 'string') {
        return { id: defaultId, text: item };
      }
      return {
        id: String(item?.id || defaultId).toUpperCase(),
        text: String(item?.text ?? item?.teks ?? item?.label ?? item?.opsi ?? item?.value ?? ''),
        gambar_url: item?.gambar_url,
      };
    });
  }
  if (typeof parsed === 'object' && parsed !== null) {
    return Object.entries(parsed).map(([key, val]) => {
      if (typeof val === 'object' && val !== null) {
        return {
          id: key.toUpperCase(),
          text: String((val as any)?.text ?? (val as any)?.teks ?? ''),
          gambar_url: (val as any)?.gambar_url,
        };
      }
      return {
        id: key.toUpperCase(),
        text: String(val ?? ''),
      };
    });
  }
  return [];
};

// Helper proses pengacakan soal per kelompok jenis dan acak opsi jawaban
const processExamQuestions = (
  rawSoals: any[],
  isAcakSoal: boolean,
  isAcakOpsi: boolean,
  siswaId: string | number,
  seedKey: string | number
) => {
  if (!rawSoals || rawSoals.length === 0) return [];

  // Deterministic LCG-based Fisher-Yates shuffle
  const deterministicShuffle = <T,>(array: T[], seed: number): T[] => {
    const result = [...array];
    let m = result.length;
    let s = Math.abs(Number(seed)) || 1;
    while (m) {
      s = (s * 9301 + 49297) % 233280;
      const i = Math.floor((s / 233280) * m--);
      const t = result[m];
      result[m] = result[i];
      result[i] = t;
    }
    return result;
  };

  const baseSeed = (Math.abs(Number(siswaId) || 1) * 10007 + Math.abs(Number(seedKey) || 1) * 37) % 2147483647;

  const sortByOrder = (a: any, b: any) => {
    const na = Number(a?.nomor_urut) || 0;
    const nb = Number(b?.nomor_urut) || 0;
    if (na !== nb) return na - nb;
    return (Number(a?.id) || 0) - (Number(b?.id) || 0);
  };

  // 1. Pisahkan & urutkan soal berdasarkan jenis soal (PG -> Jawaban Singkat -> Esai)
  const pgList = rawSoals.filter((s: any) => normalizeJenisSoal(s?.jenis_soal) === 'pg').sort(sortByOrder);
  const isianList = rawSoals.filter((s: any) => normalizeJenisSoal(s?.jenis_soal) === 'isian').sort(sortByOrder);
  const esaiList = rawSoals.filter((s: any) => normalizeJenisSoal(s?.jenis_soal) === 'esai').sort(sortByOrder);

  // 2. Acak soal per jenis soal secara mandiri jika isAcakSoal bernilai true
  const shuffledPg = isAcakSoal ? deterministicShuffle(pgList, baseSeed + 101) : pgList;
  const shuffledIsian = isAcakSoal ? deterministicShuffle(isianList, baseSeed + 202) : isianList;
  const shuffledEsai = isAcakSoal ? deterministicShuffle(esaiList, baseSeed + 303) : esaiList;

  // 3. Gabungkan dalam urutan baku: Pilihan Ganda -> Jawaban Singkat -> Esai
  const orderedSoals = [...shuffledPg, ...shuffledIsian, ...shuffledEsai];

  // 4. Acak opsi jawaban untuk Pilihan Ganda jika isAcakOpsi bernilai true
  const mappedSoals = orderedSoals.map((soal: any) => {
    const jenis = normalizeJenisSoal(soal?.jenis_soal);
    if (jenis !== 'pg') return { ...soal, jenis_soal: jenis };

    const options = parseOpsiJawaban(soal.opsi_jawaban);
    if (!options || options.length <= 1) return { ...soal, jenis_soal: jenis };

    if (isAcakOpsi) {
      const optionSeed = (baseSeed * 13 + Math.abs(Number(soal.id) || 1) * 41) % 2147483647;
      const shuffledOptions = deterministicShuffle(options, optionSeed);
      return {
        ...soal,
        jenis_soal: jenis,
        opsi_jawaban: shuffledOptions,
      };
    }

    return {
      ...soal,
      jenis_soal: jenis,
      opsi_jawaban: options,
    };
  });

  // 5. Beri anotasi kelompok & nomor urut mandiri mulai dari 1 untuk setiap jenis soal
  return annotateExamQuestionsBySection(mappedSoals);
};

export default function CbtUjian() {
  const insets = useSafeAreaInsets();
  const { jadwalId, mode: rawModeParam } = useLocalSearchParams<{ jadwalId: string; mode?: string }>();
  const normalizedModeStr = String(Array.isArray(rawModeParam) ? rawModeParam[0] : rawModeParam || '').trim().toLowerCase();
  const examMode: '' | 'remedial' | 'susulan' =
    normalizedModeStr === 'remedial' ? 'remedial' : normalizedModeStr === 'susulan' ? 'susulan' : '';
  const pendingRemedialSesiRef = useRef<any>(null);

  // Permissions & Cam
  const [permission, requestPermission] = useCameraPermissions();
  const [isCameraMinimized, setIsCameraMinimized] = useState(false);
  const [proctorCameraReady, setProctorCameraReady] = useState(false);
  const [isCameraNativeReady, setIsCameraNativeReady] = useState(false);
  const isCameraNativeReadyRef = useRef(false);
  const [settingsUjian, setSettingsUjian] = useState<any>(null);
  const settingsUjianRef = useRef<any>(null);
  settingsUjianRef.current = settingsUjian;

  // Akumulator Anomali Kamera (Ketat: Akumulatif tidak direset jika kembali normal)
  const accumulatedAnomalyMsRef = useRef<number>(0);
  const nextViolationThresholdRef = useRef<number>(2500);
  const faceStatusRef = useRef<'normal' | 'look_left_right' | 'tilt_up_down' | 'no_face' | 'multiple_faces'>('normal');
  const [currentFaceStatus, setCurrentFaceStatus] = useState<string>('normal');

  // States
  const [currentStep, setCurrentStep] = useState<'scan' | 'beranda' | 'soal'>('scan');
  const [scanFacing, setScanFacing] = useState<'back' | 'front'>('back');
  const isVerifyingCardRef = useRef(false);
  const handleBarcodeScannedRef = useRef<(data: string) => void>(() => {});
  const [isVerifyingCard, setIsVerifyingCard] = useState(false);
  const [isCardVerified, setIsCardVerified] = useState(false);
  const isResumingRef = useRef(false);
  const [showCameraGuide, setShowCameraGuide] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const isBlockedRef = useRef(false);
  isBlockedRef.current = isBlocked;

  const [loading, setLoading] = useState(true);
  const [jadwal, setJadwal] = useState<any>(null);
  const [soalList, setSoalList] = useState<any[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [sesi, setSesi] = useState<any>(null);
  const [siswa, setSiswa] = useState<any>(null);

  // Answers & States
  // Format: { [soalId]: { jawaban: string, is_ragu: boolean } }
  const [jawabanMap, setJawabanMap] = useState<Record<string, { jawaban: string; is_ragu: boolean }>>({});
  const [sisaDetik, setSisaDetik] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [blockReason, setBlockReason] = useState('');
  const [blockCount, setBlockCount] = useState(0);
  const blockCountRef = useRef(0);
  blockCountRef.current = blockCount;
  const [blockedAtMs, setBlockedAtMs] = useState<number | null>(null);
  const [blockCountdownSec, setBlockCountdownSec] = useState<number | null>(null);
  const pendingBlockSyncRef = useRef<any>(null);
  const pendingBlockFlushingRef = useRef(false);
  const flushPendingBlockSyncRef = useRef<(() => Promise<boolean>) | null>(null);
  const autoUnlockingRef = useRef(false);
  const [proctorMessage, setProctorMessage] = useState('');
  const [proctorMsgCountdown, setProctorMsgCountdown] = useState(10);
  const [extraTimeNotice, setExtraTimeNotice] = useState('');
  const lastDbMsgIdRef = useRef(0);
  const lastMsgDedupeRef = useRef({ text: '', ts: 0 });
  const proctorMsgTimerRef = useRef<any>(null);
  const isLeavingSafelyRef = useRef(false);
  const autoFinishingRef = useRef(false);
  const proctorFinishHandledRef = useRef(false);
  const isInternalOverlayRef = useRef(false);
  const lastDbSisaDetikRef = useRef<number | null>(null);
  const lastTickMsRef = useRef<number | null>(null);
  const lastSavedTickAtRef = useRef<number>(0);
  const eligibilityReasonRef = useRef<string | null>(null);
  const lastProctorWatchingAtRef = useRef<number>(0);
  const triggerImmediateFeedRef = useRef<(() => void) | null>(null);
  const timerSaveIntervalMsRef = useRef<number>(60000 + Math.floor(Math.random() * 10000));

  // Item 3: Pernyataan & Tanda Tangan Siswa saat Selesai Ujian
  const [studentStatementChecked, setStudentStatementChecked] = useState(false);
  const [studentSignSvg, setStudentSignSvg] = useState('');

  // Proteksi Anti-Terjemahan & Keyboard Aman Aplikasi
  const [activeBankKeyboardAman, setActiveBankKeyboardAman] = useState(false);
  const [activeBankWajibDijawab, setActiveBankWajibDijawab] = useState(false);
  const activeBankWajibDijawabRef = useRef<boolean>(false);
  const [activeBankModeBerkelanjutan, setActiveBankModeBerkelanjutan] = useState(true);
  const activeBankModeBerkelanjutanRef = useRef<boolean>(true);
  const [secureKeyboardExpanded, setSecureKeyboardExpanded] = useState(true);
  const [secureKeyboardLang, setSecureKeyboardLang] = useState<SecureKeyboardLanguage>('latin');
  const [inputSecurityWarning, setInputSecurityWarning] = useState('');
  const [textSelection, setTextSelection] = useState<TextSelectionRange | null>(null);
  const inputSecurityTimerRef = useRef<any>(null);
  const lastInputViolationLogAtRef = useRef<number>(0);
  const answerInputRef = useRef<any>(null);

  // Antrean debounce auto-save ketikan teks (memangkas >90% request DB saat 113+ siswa mengetik)
  const answerSyncTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingAnswerSyncRef = useRef<Record<string, any>>({});

  const showProctorMessagePopup = (msgText: string, dbId?: number | null) => {
    if (!msgText) return;
    if (dbId && Number(dbId) <= lastDbMsgIdRef.current) return;
    if (dbId) lastDbMsgIdRef.current = Number(dbId);

    const now = Date.now();
    if (
      lastMsgDedupeRef.current.text === msgText &&
      now - lastMsgDedupeRef.current.ts < 4000
    ) {
      return;
    }
    lastMsgDedupeRef.current = { text: msgText, ts: now };

    setProctorMessage(msgText);
    setProctorMsgCountdown(10);
    if (proctorMsgTimerRef.current) clearInterval(proctorMsgTimerRef.current);
    let secs = 10;
    proctorMsgTimerRef.current = setInterval(() => {
      secs -= 1;
      if (secs <= 0) {
        clearInterval(proctorMsgTimerRef.current);
        proctorMsgTimerRef.current = null;
        setProctorMessage('');
        setProctorMsgCountdown(0);
      } else {
        setProctorMsgCountdown(secs);
      }
    }, 1000);
  };

  const dismissProctorMessage = () => {
    if (proctorMsgTimerRef.current) {
      clearInterval(proctorMsgTimerRef.current);
      proctorMsgTimerRef.current = null;
    }
    setProctorMessage('');
    setProctorMsgCountdown(0);
  };
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const isPausedRef = useRef(false);
  isPausedRef.current = isPaused;
  const [showViolationWarning, setShowViolationWarning] = useState<string | null>(null);
  const [zoomImageState, setZoomImageState] = useState<{ uri: string; caption?: string } | null>(null);

  useEffect(() => {
    isInternalOverlayRef.current = Boolean(
      showDrawer || showConfirmModal || proctorMessage || extraTimeNotice || showViolationWarning || zoomImageState
    );
    isOverlayPausedCameraRef.current = Boolean(showDrawer || showConfirmModal || isPaused);
  }, [showDrawer, showConfirmModal, proctorMessage, extraTimeNotice, showViolationWarning, zoomImageState, isPaused]);

  const timerRef = useRef<any>(null);
  const cameraRef = useRef<any>(null);
  const sisaDetikRef = useRef<number>(0);
  sisaDetikRef.current = sisaDetik;
  const sesiRef = useRef<any>(null);
  sesiRef.current = sesi;
  const soalListRef = useRef<any[]>([]);
  soalListRef.current = soalList;
  const jawabanMapRef = useRef<Record<string, any>>({});
  jawabanMapRef.current = jawabanMap;
  const jadwalRef = useRef<any>(null);
  jadwalRef.current = jadwal;
  const isSubmittingRef = useRef<boolean>(false);
  isSubmittingRef.current = isSubmitting;
  const faceStrikesSinceUnlockRef = useRef<number>(0);
  const consecutiveAnomalyCountRef = useRef<number>(0);
  const warningTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dispensasiRevokedHandledRef = useRef<boolean>(false);
  const eligibilityCheckInFlightRef = useRef<boolean>(false);
  const verifyActiveEligibilityRef = useRef<any>(null);
  const faceBaselineRef = useRef<FaceCalibrationBaseline>(createFaceBaseline());
  const isOverlayPausedCameraRef = useRef<boolean>(false);
  const mpEngineRef = useRef<MediaPipeProctorHandle | null>(null);
  const [aiEngineStatus, setAiEngineStatus] = useState<MediaPipeEngineStatus>('loading');
  const aiEngineStatusRef = useRef<MediaPipeEngineStatus>('loading');
  aiEngineStatusRef.current = aiEngineStatus;
  const recordViolationRef = useRef<any>(null);
  const finalizeSubmissionRef = useRef<any>(null);
  const leaveTimeRef = useRef<number | null>(null);
  const bankSoalIdRef = useRef<number | string | null>(null);
  const activeBankSkemaRef = useRef<string | null>(null);
  const activeMapelKkmRef = useRef<number | null>(null);
  const isAcakSoalRef = useRef(false);
  const isAcakOpsiRef = useRef(false);
  const [isRefreshingSoal, setIsRefreshingSoal] = useState(false);
  const [isRefreshingBeranda, setIsRefreshingBeranda] = useState(false);
  const [unsyncedAnswerCount, setUnsyncedAnswerCount] = useState(0);
  const failedAnswerQueueRef = useRef<Record<string, any>>({});
  const answerRetryInFlightRef = useRef(false);
  const isStartingExamRef = useRef(false);

  // Fungsi Refresh Butir Soal Realtime saat Ujian Berlangsung
  const handleRefreshSoal = async () => {
    if (!bankSoalIdRef.current || isRefreshingSoal) return;
    setIsRefreshingSoal(true);
    try {
      const { data: updatedSoal, error: sErr } = await supabase
        .from('cbt_soal')
        .select('*')
        .eq('bank_soal_id', bankSoalIdRef.current)
        .order('nomor_urut', { ascending: true });

      if (sErr) throw sErr;
      if (updatedSoal && updatedSoal.length > 0) {
        const filteredRefreshSoals = filterExamQuestionsByPolicy(updatedSoal, settingsUjianRef.current || settingsUjian);
      const processed = processExamQuestions(filteredRefreshSoals, isAcakSoalRef.current, isAcakOpsiRef.current, siswa?.id || 1, jadwalId || 1);
        setSoalList(processed);
        if (Platform.OS === 'android') {
          ToastAndroid.show('Soal berhasil diperbarui', ToastAndroid.SHORT);
        } else {
          Alert.alert('Sukses', 'Daftar soal berhasil diperbarui dengan data terbaru.');
        }
      }
    } catch (err: any) {
      Alert.alert('Gagal Memperbarui', err.message || 'Terjadi gangguan koneksi.');
    } finally {
      setIsRefreshingSoal(false);
    }
  };

  // Fungsi Refresh Status Sesi & Beranda Ujian Realtime
  const handleRefreshBeranda = async () => {
    if (!jadwalId || !siswa?.id || isRefreshingBeranda) return;
    setIsRefreshingBeranda(true);
    try {
      // Jika pemblokiran lokal belum sempat tersinkron ke DB, tuntaskan sinkron dulu agar status lama DB tidak membuka blokir
      if (pendingBlockSyncRef.current) {
        await flushPendingBlockSyncRef.current?.();
        if (pendingBlockSyncRef.current || isBlockedRef.current) {
          if (Platform.OS === 'android') {
            ToastAndroid.show('Status: Akses masih diblokir oleh sistem/pengawas.', ToastAndroid.SHORT);
          } else {
            Alert.alert('Status Terblokir', 'Akses ujian kamu masih diblokir oleh sistem/pengawas.');
          }
          return;
        }
      }

      // 1. Ambil data sesi siswa terkini dari Supabase
      const { data: latestSesi, error: sErr } = await supabase
        .from('cbt_sesi_siswa')
        .select('*')
        .eq('jadwal_id', jadwalId)
        .eq('siswa_id', siswa.id)
        .maybeSingle();

      if (sErr) throw sErr;

      if (latestSesi) {
        if (latestSesi.status === 'selesai') {
          if (examMode === 'remedial' && currentStep !== 'soal') {
            pendingRemedialSesiRef.current = latestSesi;
            return;
          }
          setSesi(latestSesi);
          sesiRef.current = latestSesi;
          handleProctorFinishRedirect();
          return;
        }
        setSesi(latestSesi);
        sesiRef.current = latestSesi;
        if (latestSesi.status === 'diblokir') {
          const meta = await loadLatestBlockMeta(latestSesi.id);
          setBlockCount(Math.max(1, meta.count));
          setBlockReason(meta.reason || 'Diblokir oleh sistem keamanan / Pengawas Ruang');
          setBlockedAtMs(meta.blockedAtMs || Date.now());
          setIsBlocked(true);
          isBlockedRef.current = true;
          if (Platform.OS === 'android') {
            ToastAndroid.show('Status: Akses masih diblokir oleh pengawas.', ToastAndroid.SHORT);
          } else {
            Alert.alert('Status Terblokir', 'Akses ujian kamu masih diblokir oleh pengawas.');
          }
        } else if (latestSesi.status === 'mengerjakan') {
          setIsBlocked(false);
          isBlockedRef.current = false;
          setIsPaused(false);
          setBlockedAtMs(null);
          setBlockCountdownSec(null);
          faceStrikesSinceUnlockRef.current = 0;
          consecutiveAnomalyCountRef.current = 0;
          if (Platform.OS === 'android') {
            ToastAndroid.show('Blokir dibuka! Silakan lanjutkan ujian.', ToastAndroid.SHORT);
          } else {
            Alert.alert('Sukses', 'Blokir telah dibuka oleh pengawas. Kamu dapat melanjutkan ujian.');
          }
        } else if (latestSesi.status === 'dijeda') {
          setIsPaused(true);
        }

        if (
          typeof latestSesi.sisa_detik === 'number' &&
          latestSesi.sisa_detik > 0 &&
          latestSesi.sisa_detik !== lastDbSisaDetikRef.current
        ) {
          lastDbSisaDetikRef.current = latestSesi.sisa_detik;
          sisaDetikRef.current = latestSesi.sisa_detik;
          lastTickMsRef.current = Date.now();
          setSisaDetik(latestSesi.sisa_detik);
        }
      }

      // 2. Ambil data jadwal terbaru jika ada perubahan
      const { data: latestJadwal } = await supabase
        .from('cbt_jadwal_ujian')
        .select(`
          *,
          data_kelas(id, nama_kelas),
          data_mapel(nama_mapel),
          data_ruang(nama_ruang),
          pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama),
          cbt_bank_soal(id, total_soal)
        `)
        .eq('id', jadwalId)
        .maybeSingle();

      if (latestJadwal) {
        setJadwal(latestJadwal);
        if (latestJadwal.mapel_id) {
          fetchMapelKkm(supabase, latestJadwal.mapel_id, DEFAULT_CBT_KKM).then((k) => {
            activeMapelKkmRef.current = k;
          });
        }
      }
    } catch (err: any) {
      console.warn('Gagal refresh beranda ujian:', err);
      Alert.alert('Gagal Memperbarui', err.message || 'Terjadi gangguan koneksi saat memperbarui status.');
    } finally {
      setIsRefreshingBeranda(false);
    }
  };

  const syncSisaDetikToDb = async (sesiId: string | number, seconds: number) => {
    if (!sesiId || typeof seconds !== 'number' || Number.isNaN(seconds)) return;
    const safeSec = Math.max(0, Math.floor(seconds));
    lastDbSisaDetikRef.current = safeSec;
    try {
      await supabase
        .from('cbt_sesi_siswa')
        .update({ sisa_detik: safeSec })
        .eq('id', sesiId)
        .neq('status', 'selesai');
    } catch (_e) {}
  };

  const handleStartExam = async () => {
    if (isStartingExamRef.current) return;
    if (sesi?.status === 'selesai' && examMode !== 'remedial') {
      handleProctorFinishRedirect();
      return;
    }
    if (isBlocked || sesi?.status === 'diblokir') {
      Alert.alert(
        'Kamu Terblokir',
        'Kamu terblokir, silahkan hubungi pengawas ruang untuk membuka akses ujian.',
        [
          { text: 'Periksa Status', onPress: handleRefreshBeranda },
          { text: 'Tutup', style: 'cancel' }
        ]
      );
      return;
    }

    isStartingExamRef.current = true;
    try {
      const resolvedJadwalId = jadwal?.id || (Array.isArray(jadwalId) ? jadwalId[0] : jadwalId);
      if (siswa?.id) {
        const elig = await checkSiswaCbtExamEligibility(siswa.id, {
          jadwalId: resolvedJadwalId,
          namaUjian: jadwal?.nama_ujian,
          jenisUjian: jadwal?.jenis_ujian,
          tanggalUjian: jadwal?.tanggal_ujian,
        });
        if (!elig.isEligible) {
          if (elig.reason === 'CHECK_ERROR') {
            Alert.alert(
              'Gagal Memverifikasi Akses',
              elig.errorMessage || 'Tidak dapat memverifikasi status administrasi keuangan. Periksa koneksi internet dan coba lagi.'
            );
            return;
          }
          isLeavingSafelyRef.current = true;
          Alert.alert(
            'Akses Ujian Ditolak',
            `Administrasi keuangan kamu belum lunas (Sisa tunggakan: Rp ${(elig.sisaTunggakan || 0).toLocaleString('id-ID')}) dan tidak terdapat izin aktif dari Kepala Sekolah.`,
            [{ text: 'Kembali ke Jadwal', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
            { cancelable: false }
          );
          return;
        }
      }

      // Pastikan baris cbt_sesi_siswa HANYA dibuat/diaktifkan saat siswa benar-benar masuk ke layar soal
      if (resolvedJadwalId && siswa?.id) {
        const [{ data: checkSesi, error: checkErr }, { data: freshJadwalRow }] = await Promise.all([
          supabase
            .from('cbt_sesi_siswa')
            .select('*')
            .eq('jadwal_id', resolvedJadwalId)
            .eq('siswa_id', siswa.id)
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from('cbt_jadwal_ujian')
            .select('id, status, durasi_menit, mapel_id, tanggal_ujian, jam_mulai, jam_selesai')
            .eq('id', resolvedJadwalId)
            .maybeSingle(),
        ]);

        if (checkErr) throw checkErr;

        const activeFlags = resolveJadwalRemedialSusulanFlags(freshJadwalRow || jadwal);
        const mapelKkmStart =
          activeMapelKkmRef.current ??
          (await fetchMapelKkm(supabase, (freshJadwalRow || jadwal)?.mapel_id, DEFAULT_CBT_KKM));
        activeMapelKkmRef.current = mapelKkmStart;
        const defaultSecs = ((freshJadwalRow || jadwal)?.durasi_menit || 60) * 60;

        if (checkSesi?.status === 'selesai') {
          const prevNilai =
            checkSesi.nilai_akhir !== null && checkSesi.nilai_akhir !== undefined
              ? Number(checkSesi.nilai_akhir)
              : null;
          const canStartRemedial =
            examMode === 'remedial' &&
            activeFlags.bukaRemedial &&
            prevNilai !== null &&
            !Number.isNaN(prevNilai) &&
            prevNilai < mapelKkmStart;

          if (!canStartRemedial) {
            if (examMode === 'remedial') {
              isLeavingSafelyRef.current = true;
              Alert.alert(
                'Remedial Tidak Tersedia',
                'Akses remedial sudah ditutup oleh guru atau nilai kamu telah mencapai KKM.',
                [{ text: 'Kembali ke Jadwal', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
                { cancelable: false }
              );
              return;
            }
            setSesi(checkSesi);
            sesiRef.current = checkSesi;
            handleProctorFinishRedirect();
            return;
          }

          // Mulai Ujian Remedial: simpan nilai awal di catatan_pengawas, bersihkan jawaban & pelanggaran lama, lalu buka kembali sesi
          const nextCatatan = upsertRemedialBaseScoreTag(checkSesi.catatan_pengawas, prevNilai);
          await Promise.all([
            supabase.from('cbt_jawaban_siswa').delete().eq('sesi_id', checkSesi.id),
            supabase.from('cbt_log_pelanggaran').delete().eq('sesi_id', checkSesi.id),
            AsyncStorage.removeItem(`cbt_answers_${checkSesi.id}`),
            AsyncStorage.removeItem(`cbt_unsynced_answers_${checkSesi.id}`),
          ]);
          clearPendingBlockLocal(checkSesi.id);

          const { data: reopenedSesi, error: reopenErr } = await supabase
            .from('cbt_sesi_siswa')
            .update({
              status: 'mengerjakan',
              is_remedial: true,
              catatan_pengawas: nextCatatan,
              waktu_mulai: new Date().toISOString(),
              waktu_selesai: null,
              sisa_detik: defaultSecs,
              total_pelanggaran: 0,
            })
            .eq('id', checkSesi.id)
            .select()
            .single();

          if (reopenErr) throw reopenErr;
          pendingRemedialSesiRef.current = null;
          failedAnswerQueueRef.current = {};
          setUnsyncedAnswerCount(0);
          setJawabanMap({});
          setCurrentIndex(0);
          setBlockCount(0);
          blockCountRef.current = 0;
          setSesi(reopenedSesi);
          sesiRef.current = reopenedSesi;
          lastDbSisaDetikRef.current = defaultSecs;
          sisaDetikRef.current = defaultSecs;
          setSisaDetik(defaultSecs);
          setCurrentStep('soal');
          return;
        }
        if (checkSesi?.status === 'diblokir') {
          setSesi(checkSesi);
          sesiRef.current = checkSesi;
          setIsBlocked(true);
          isBlockedRef.current = true;
          Alert.alert(
            'Kamu Terblokir',
            'Kamu terblokir, silahkan hubungi pengawas ruang untuk membuka akses ujian.'
          );
          return;
        }

        if (!checkSesi) {
          const isSusulanAllowed = examMode === 'susulan' && activeFlags.bukaSusulan;
          if (examMode === 'susulan' && !activeFlags.bukaSusulan) {
            isLeavingSafelyRef.current = true;
            Alert.alert(
              'Susulan Ditutup',
              'Akses ujian susulan untuk jadwal ini sudah ditutup oleh guru atau panitia.',
              [{ text: 'Kembali ke Jadwal', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
              { cancelable: false }
            );
            return;
          }

          if (!isSusulanAllowed) {
            const timeEval = evaluateExamScheduleWindow(freshJadwalRow || jadwal, settingsUjianRef.current || settingsUjian);
            if (!timeEval.isOperationalDayMatch) {
              Alert.alert(
                'Bukan Waktu Ujian',
                `Ujian ini dijadwalkan pada tanggal ${(freshJadwalRow || jadwal)?.tanggal_ujian}. Hari operasional saat ini adalah ${timeEval.operationalTodayStr}.`
              );
              return;
            }
            if (timeEval.isBeforeStart) {
              Alert.alert(
                'Ujian Belum Dimulai',
                `Ujian ini baru dapat diakses pukul ${timeEval.jamMulaiLabel} WIB.`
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

          const { data: newSesi, error: createErr } = await supabase
            .from('cbt_sesi_siswa')
            .insert({
              jadwal_id: resolvedJadwalId,
              siswa_id: siswa.id,
              status: 'mengerjakan',
              is_susulan: isSusulanAllowed,
              waktu_mulai: new Date().toISOString(),
              sisa_detik: defaultSecs,
              total_pelanggaran: 0,
            })
            .select()
            .single();

          if (createErr) throw createErr;
          setSesi(newSesi);
          sesiRef.current = newSesi;
          lastDbSisaDetikRef.current = defaultSecs;
          sisaDetikRef.current = defaultSecs;
          setSisaDetik(defaultSecs);
        } else {
          const activeRem =
            typeof checkSesi.sisa_detik === 'number' && checkSesi.sisa_detik > 0
              ? checkSesi.sisa_detik
              : defaultSecs;
          if (checkSesi.status === 'belum_mulai') {
            const isSusulanFlag = Boolean(checkSesi.is_susulan || (examMode === 'susulan' && activeFlags.bukaSusulan));
            const startedIso = checkSesi.waktu_mulai || new Date().toISOString();
            await supabase
              .from('cbt_sesi_siswa')
              .update({
                status: 'mengerjakan',
                is_susulan: isSusulanFlag,
                waktu_mulai: startedIso,
                sisa_detik: activeRem,
              })
              .eq('id', checkSesi.id);
            checkSesi.status = 'mengerjakan';
            checkSesi.is_susulan = isSusulanFlag;
            checkSesi.waktu_mulai = startedIso;
            checkSesi.sisa_detik = activeRem;
          }
          setSesi(checkSesi);
          sesiRef.current = checkSesi;
          lastDbSisaDetikRef.current = activeRem;
          sisaDetikRef.current = activeRem;
          setSisaDetik(activeRem);
        }
      }

      setCurrentStep('soal');
    } catch (err: any) {
      Alert.alert(
        'Gagal Memulai Ujian',
        err?.message || 'Periksa koneksi internet kamu lalu coba kembali.'
      );
    } finally {
      isStartingExamRef.current = false;
    }
  };

  const loadLatestBlockMeta = async (sesiId: any) => {
    if (!sesiId) return { count: 0, reason: '', blockedAtMs: Date.now() };
    try {
      const { data: logs } = await supabase
        .from('cbt_log_pelanggaran')
        .select('*')
        .eq('sesi_id', sesiId)
        .order('id', { ascending: false })
        .limit(30);
      const list = logs || [];
      const blockLogs = list.filter((l: any) => l.jenis_pelanggaran === 'pemblokiran_sesi');
      const count = blockLogs.length;
      const latestBlock = blockLogs[0];
      const latest = latestBlock || list.find((l: any) => l.keterangan);
      const rawTs = latestBlock?.created_at || latestBlock?.waktu || latestBlock?.timestamp || latest?.created_at;
      const parsedTs = rawTs ? new Date(rawTs).getTime() : NaN;
      const safeBlockedAtMs = Number.isFinite(parsedTs) ? Math.min(parsedTs, Date.now()) : Date.now();
      return { count, reason: latest?.keterangan || '', blockedAtMs: safeBlockedAtMs };
    } catch {
      return { count: 0, reason: '', blockedAtMs: Date.now() };
    }
  };

  const handlePauseRedirect = () => {
    if (isLeavingSafelyRef.current) return;
    isLeavingSafelyRef.current = true;
    if (timerRef.current) clearInterval(timerRef.current);
    const activeSesi = sesiRef.current;
    if (activeSesi?.id && sisaDetikRef.current > 0) {
      syncSisaDetikToDb(activeSesi.id, sisaDetikRef.current);
    }
    setIsPaused(true);
    if (Platform.OS === 'android') {
      ToastAndroid.show(
        'Ujian dijeda pengawas. Kamu kembali ke jadwal tanpa terblokir.',
        ToastAndroid.LONG
      );
    }
    router.replace('/cbt-jadwal-siswa' as any);
  };

  // Handler instan saat Kepala Sekolah mencabut izin dispensasi ujian di tengah pengerjaan / verifikasi
  const handleDispensasiRevokedRedirect = async (sisaTunggakan: number = 0) => {
    if (dispensasiRevokedHandledRef.current || isLeavingSafelyRef.current || isSubmittingRef.current) return;
    dispensasiRevokedHandledRef.current = true;
    isLeavingSafelyRef.current = true;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (warningTimeoutRef.current) {
      clearTimeout(warningTimeoutRef.current);
      warningTimeoutRef.current = null;
    }
    setShowViolationWarning(null);
    setShowConfirmModal(false);
    setShowDrawer(false);
    pendingBlockSyncRef.current = null;
    if (sesiRef.current?.id) clearPendingBlockLocal(sesiRef.current.id);
    setIsBlocked(false);
    isBlockedRef.current = false;
    setIsPaused(true);

    const activeSesi = sesiRef.current;
    if (activeSesi?.id && activeSesi.status !== 'selesai') {
      try {
        const currentRem = Math.max(0, Math.floor(sisaDetikRef.current || 0));
        await supabase
          .from('cbt_sesi_siswa')
          .update({
            status: 'dijeda',
            ...(currentRem > 0 ? { sisa_detik: currentRem } : {}),
          })
          .eq('id', activeSesi.id)
          .neq('status', 'selesai');
      } catch (_e) {}
    }

    const tunggakanInfo =
      sisaTunggakan > 0
        ? `\n\nSisa tunggakan: Rp ${Number(sisaTunggakan).toLocaleString('id-ID')}.`
        : '';

    Alert.alert(
      'Izin Ujian Dicabut',
      `Izin dispensasi ujian CBT kamu telah dicabut oleh Kepala Sekolah. Jawaban yang sudah terisi dan sisa waktu tetap tersimpan aman.${tunggakanInfo}\n\nSilakan hubungi Bendahara Sekolah atau Kepala Sekolah.`,
      [{ text: 'Kembali ke Jadwal', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
      { cancelable: false }
    );
  };

  // Re-verifikasi kelayakan keuangan selama berada di halaman ujian (hanya mengeluarkan jika server konfirmasi BELUM_LUNAS)
  const verifyActiveEligibility = async (forceRefresh = false) => {
    const activeSiswaId = siswa?.id;
    if (
      !activeSiswaId ||
      eligibilityCheckInFlightRef.current ||
      dispensasiRevokedHandledRef.current ||
      isLeavingSafelyRef.current ||
      isSubmittingRef.current
    ) {
      return;
    }
    eligibilityCheckInFlightRef.current = true;
    try {
      if (forceRefresh) clearSiswaEligibilityCache(activeSiswaId);
      const activeJ = jadwalRef.current || jadwal;
      const elig = await checkSiswaCbtExamEligibility(activeSiswaId, {
        jadwalId: activeJ?.id || (Array.isArray(jadwalId) ? jadwalId[0] : jadwalId),
        namaUjian: activeJ?.nama_ujian,
        jenisUjian: activeJ?.jenis_ujian,
        tanggalUjian: activeJ?.tanggal_ujian,
        forceRefresh,
      });
      if (elig?.reason && elig.reason !== 'CHECK_ERROR') {
        eligibilityReasonRef.current = elig.reason;
      }
      if (!elig.isEligible && elig.reason === 'BELUM_LUNAS') {
        await handleDispensasiRevokedRedirect(elig.sisaTunggakan || 0);
      }
    } catch (_e) {
      // Abaikan error jaringan sesaat selama di dalam soal
    } finally {
      eligibilityCheckInFlightRef.current = false;
    }
  };
  verifyActiveEligibilityRef.current = verifyActiveEligibility;

  // Pemantauan realtime pencabutan izin Kepala Sekolah (hemat kuota: tanpa postgres_changes data_surat massal;
  // polling 60 detik hanya aktif bagi pemegang DISPENSASI_KEPSEK, siswa LUNAS/CABANG 0 query berulang)
  useEffect(() => {
    if (!siswa?.id) return;
    const sid = siswa.id;

    const personalDispChannel = supabase
      .channel(`cbt_dispensasi_siswa_${sid}`)
      .on('broadcast', { event: 'dispensasi_revoked' }, () => {
        verifyActiveEligibilityRef.current?.(true);
      })
      .subscribe();

    const eligibilityPoll = setInterval(() => {
      if (eligibilityReasonRef.current === 'DISPENSASI_KEPSEK') {
        verifyActiveEligibilityRef.current?.(true);
      }
    }, 60000);

    return () => {
      clearInterval(eligibilityPoll);
      try {
        supabase.removeChannel(personalDispChannel);
      } catch (_e) {}
    };
  }, [siswa?.id, jadwalId]);

  // Handler instan saat pengawas menyelesaikan sesi siswa ("Selesai" / "Selesai Semua")
  const handleProctorFinishRedirect = async () => {
    if (proctorFinishHandledRef.current || isSubmittingRef.current) return;
    proctorFinishHandledRef.current = true;
    isLeavingSafelyRef.current = true;
    if (timerRef.current) clearInterval(timerRef.current);
    setShowConfirmModal(false);
    setShowDrawer(false);
    pendingBlockSyncRef.current = null;
    if (sesiRef.current?.id) clearPendingBlockLocal(sesiRef.current.id);
    setIsBlocked(false);
    isBlockedRef.current = false;

    const activeSesi = sesiRef.current;
    const activeSoals = soalListRef.current || [];
    const activeAnswers = jawabanMapRef.current || {};
    const activeJadwal = jadwalRef.current;

    if (activeSesi?.id && activeSoals.length > 0) {
      const quickFinalize = async () => {
        try {
          let totalSkorPg = 0;
          let totalBobotPg = 0;
          let countPg = 0;
          let totalSkorIsian = 0;
          let totalBobotIsian = 0;
          let countIsian = 0;
          let totalSkorEsai = 0;
          let totalBobotEsai = 0;
          let countEsai = 0;
          const upsertRows: any[] = [];

          for (const soal of activeSoals) {
            const userAns = String(activeAnswers[soal.id]?.jawaban || '').trim();
            const bobot = Number(soal.bobot_nilai) || 1;
            if (soal.jenis_soal === 'pg') {
              countPg++;
              totalBobotPg += bobot;
              const keyAns = String(soal.kunci_jawaban || '').trim();
              const isBenar = userAns !== '' && userAns.toUpperCase() === keyAns.toUpperCase();
              const skor = isBenar ? bobot : 0;
              totalSkorPg += skor;
              upsertRows.push({
                sesi_id: activeSesi.id,
                soal_id: soal.id,
                jawaban_siswa: userAns,
                is_benar: isBenar,
                skor_final_guru: skor,
                status_koreksi: 'otomatis_ai',
                updated_at: new Date().toISOString(),
              });
            } else if (soal.jenis_soal === 'isian') {
              countIsian++;
              totalBobotIsian += bobot;
              const evalRes = evaluateShortAnswer(userAns, soal.kunci_jawaban || '', bobot);
              totalSkorIsian += evalRes.score;
              upsertRows.push({
                sesi_id: activeSesi.id,
                soal_id: soal.id,
                jawaban_siswa: userAns,
                is_benar: evalRes.isCorrect,
                skor_ai: evalRes.score,
                feedback_ai: evalRes.feedback || null,
                skor_final_guru: evalRes.score,
                status_koreksi: 'otomatis_ai',
                updated_at: new Date().toISOString(),
              });
            } else if (soal.jenis_soal === 'esai') {
              countEsai++;
              totalBobotEsai += bobot;
              upsertRows.push({
                sesi_id: activeSesi.id,
                soal_id: soal.id,
                jawaban_siswa: userAns,
                updated_at: new Date().toISOString(),
              });
            }
          }

          if (upsertRows.length > 0) {
            await supabase
              .from('cbt_jawaban_siswa')
              .upsert(upsertRows, { onConflict: 'sesi_id,soal_id' });
          }

          const skema = resolveCbtSkemaKonversi({
            bankSkema: activeBankSkemaRef.current,
            jadwalBankSkema: activeJadwal?.cbt_bank_soal?.skema_konversi,
            jadwalSkema: activeJadwal?.skema_konversi,
          });
          const mapelKkm =
            activeMapelKkmRef.current ??
            (await fetchMapelKkm(supabase, activeJadwal?.mapel_id, DEFAULT_CBT_KKM));
          activeMapelKkmRef.current = mapelKkm;
          const scoreResult = calculateCbtFinalScore({
            skorPg: totalSkorPg,
            maxBobotPg: totalBobotPg,
            countPg: countPg,
            skorIsian: totalSkorIsian,
            maxBobotIsian: totalBobotIsian,
            countIsian: countIsian,
            skorEsai: totalSkorEsai,
            maxBobotEsai: totalBobotEsai,
            countEsai: countEsai,
            skemaKonversi: skema,
            kkm: mapelKkm,
          });
          const isRemedialProctor = Boolean(activeSesi?.is_remedial || examMode === 'remedial');
          const isSusulanProctor = Boolean(activeSesi?.is_susulan || examMode === 'susulan');
          let finalNilaiProctor = scoreResult.finalScore;
          if (isRemedialProctor || isSusulanProctor) {
            const minPassInfo = await fetchMinRegularPassingScore(supabase, {
              jadwalId: activeJadwal?.id || (Array.isArray(jadwalId) ? jadwalId[0] : jadwalId),
              siswaId: activeSesi?.siswa_id || siswa?.id,
              siswaKelas: siswa?.kelas || '',
              kkm: mapelKkm,
            });
            finalNilaiProctor = applyRemedialSusulanScoreRule({
              rawAverage: scoreResult.rawAverage,
              fallbackScore: scoreResult.finalScore,
              answeredCount: countAnsweredQuestions(upsertRows),
              kkm: mapelKkm,
              minPassingScore: minPassInfo.minPassingScore,
              minPassingScope: minPassInfo.scope,
              isRemedial: isRemedialProctor,
              isSusulan: isSusulanProctor,
              baseScore: extractRemedialBaseScore(activeSesi?.catatan_pengawas),
            }).finalScore;
          }

          await supabase
            .from('cbt_sesi_siswa')
            .update({
              status: 'selesai',
              waktu_selesai: new Date().toISOString(),
              sisa_detik: 0,
              skor_pg: totalSkorPg,
              skor_isian: totalSkorIsian,
              skor_esai: totalSkorEsai,
              nilai_akhir: finalNilaiProctor,
            })
            .eq('id', activeSesi.id);

          await AsyncStorage.removeItem(`cbt_answers_${activeSesi.id}`);
        } catch (_e) {}
      };

      await Promise.race([
        quickFinalize(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    } else if (activeSesi?.id) {
      AsyncStorage.removeItem(`cbt_answers_${activeSesi.id}`).catch(() => {});
    }

    if (Platform.OS === 'android') {
      ToastAndroid.show(
        'Ujian telah diselesaikan oleh pengawas. Status ujian selesai.',
        ToastAndroid.LONG
      );
    }
    router.replace('/cbt-jadwal-siswa' as any);
  };

  const handleAutoFinishOnFourthBlock = async (reason: string) => {
    if (autoFinishingRef.current) return;
    autoFinishingRef.current = true;
    isLeavingSafelyRef.current = true;
    if (timerRef.current) clearInterval(timerRef.current);

    const activeSesi = sesiRef.current;
    if (activeSesi?.id) {
      try {
        await supabase.from('cbt_log_pelanggaran').insert({
          sesi_id: activeSesi.id,
          jenis_pelanggaran: 'pemblokiran_sesi',
          durasi_detik: 0,
          keterangan: `Pemblokiran ke-4 (Otomatis Selesai Ujian): ${reason}`,
        });
      } catch (_e) {}
    }

    const fourthBlockMsg = `Batas maksimal pemblokiran (4x) telah tercapai.\n\nPenyebab terakhir:\n${reason || 'Pelanggaran keamanan ujian'}\n\nLembar jawaban kamu telah disimpan otomatis.`;
    let handledByFinalize = false;

    try {
      if (finalizeSubmissionRef.current) {
        await finalizeSubmissionRef.current(true, fourthBlockMsg);
        handledByFinalize = true;
      } else if (activeSesi?.id) {
        await supabase
          .from('cbt_sesi_siswa')
          .update({
            status: 'selesai',
            waktu_selesai: new Date().toISOString(),
            sisa_detik: 0,
          })
          .eq('id', activeSesi.id);
      }
    } catch (_err) {
      // Fallback mutlak: pastikan status sesi di DB menjadi 'selesai'
      if (activeSesi?.id) {
        await supabase
          .from('cbt_sesi_siswa')
          .update({
            status: 'selesai',
            waktu_selesai: new Date().toISOString(),
            sisa_detik: 0,
          })
          .eq('id', activeSesi.id);
      }
    }

    if (Platform.OS === 'android') {
      ToastAndroid.show(
        'Batas pemblokiran (4x) tercapai. Ujian kamu telah diselesaikan otomatis.',
        ToastAndroid.LONG
      );
    }
    if (!handledByFinalize) {
      Alert.alert(
        'Ujian Diselesaikan Otomatis (Blokir ke-4)',
        fourthBlockMsg,
        [{ text: 'Kembali ke Jadwal', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
        { cancelable: false }
      );
    }
  };

  const getPendingBlockStorageKey = (sesiId: any) => `cbt_pending_block_mob_${sesiId}`;

  const savePendingBlockLocal = (payload: any) => {
    if (!payload?.sesiId) return;
    AsyncStorage.setItem(getPendingBlockStorageKey(payload.sesiId), JSON.stringify(payload)).catch(() => {});
  };

  const clearPendingBlockLocal = (sesiId: any) => {
    if (!sesiId) return;
    AsyncStorage.removeItem(getPendingBlockStorageKey(sesiId)).catch(() => {});
  };

  // Sinkronisasi pemblokiran lokal ke Supabase dengan auto-retry (tahan saat Android/iOS membekukan jaringan di background)
  const flushPendingBlockSync = async (): Promise<boolean> => {
    const pending = pendingBlockSyncRef.current;
    if (!pending?.sesiId || pendingBlockFlushingRef.current) return false;
    pendingBlockFlushingRef.current = true;

    try {
      // 1. Simpan log pelanggaran spesifik (mis. keluar_aplikasi / tombol_kembali / buka_notifikasi_status_bar)
      if (pending.jenis && !pending.syncedLogJenis) {
        await runSupabaseMutationWithRetry(() =>
          supabase.from('cbt_log_pelanggaran').insert({
            sesi_id: pending.sesiId,
            jenis_pelanggaran: pending.jenis,
            durasi_detik: pending.durasi || 0,
            sudut_yaw: pending.yaw || 0,
            sudut_pitch: pending.pitch || 0,
            keterangan: pending.reason,
          })
        );
        pending.syncedLogJenis = true;
        savePendingBlockLocal(pending);
      }

      // 2. Cek riwayat pemblokiran aktual di database untuk menegakkan aturan blokir ke-4 otomatis selesai
      if (!pending.syncedBlockLog) {
        const meta = await loadLatestBlockMeta(pending.sesiId);
        const authoritativeNextNum = Math.max(meta.count + 1, pending.optimisticBlockNum || 1);
        if (authoritativeNextNum >= 4) {
          pendingBlockSyncRef.current = null;
          clearPendingBlockLocal(pending.sesiId);
          await handleAutoFinishOnFourthBlock(pending.reason);
          return true;
        }
        blockCountRef.current = authoritativeNextNum;
        setBlockCount(authoritativeNextNum);

        await runSupabaseMutationWithRetry(() =>
          supabase.from('cbt_log_pelanggaran').insert({
            sesi_id: pending.sesiId,
            jenis_pelanggaran: 'pemblokiran_sesi',
            durasi_detik: 0,
            keterangan: pending.reason,
          })
        );
        pending.syncedBlockLog = true;
        savePendingBlockLocal(pending);
      }

      // 3. Perbarui status sesi siswa menjadi 'diblokir' di Supabase
      const currentRem = Math.max(0, Math.floor(sisaDetikRef.current || 0));
      lastDbSisaDetikRef.current = currentRem;
      await runSupabaseMutationWithRetry(() =>
        supabase
          .from('cbt_sesi_siswa')
          .update({
            total_pelanggaran: pending.totalPelanggaran,
            status: 'diblokir',
            ...(currentRem > 0 ? { sisa_detik: currentRem } : {}),
          })
          .eq('id', pending.sesiId)
          .neq('status', 'selesai')
      );

      // Sukses tersimpan di DB -> bersihkan antrean pending lokal
      if (pendingBlockSyncRef.current === pending) {
        pendingBlockSyncRef.current = null;
      }
      clearPendingBlockLocal(pending.sesiId);

      // 4. Kirim sinyal instan ke Ruang Pengawas
      if (jadwalId) {
        try {
          const cmdChan = supabase.channel(`cbt_exam_cmd_${jadwalId}`);
          cmdChan.send({
            type: 'broadcast',
            event: 'student_block_status',
            payload: {
              sesiId: pending.sesiId,
              siswaId: siswa?.id,
              status: 'diblokir',
              reason: pending.reason,
            },
          }).catch(() => {});
        } catch (_e) {}
      }

      return true;
    } catch (e) {
      console.warn('Sinkron blokir mobile ke Supabase tertunda (layar tetap terkunci lokal, akan otomatis diulang):', e);
      return false;
    } finally {
      pendingBlockFlushingRef.current = false;
    }
  };
  flushPendingBlockSyncRef.current = flushPendingBlockSync;

  // Helper Pencatatan Pelanggaran Otomatis (Local-First 0ms saat forceBlock=true agar siswa tidak pernah lolos saat pindah aplikasi)
  const recordViolation = async (
    jenis: string,
    durasi: number = 0,
    keterangan: string = '',
    angles: { yaw?: number; pitch?: number } = {},
    forceBlock: boolean = false
  ) => {
    if (!sesiRef.current?.id || isBlockedRef.current || isLeavingSafelyRef.current || autoFinishingRef.current) return;

    const cleanReason = keterangan || `Pelanggaran terdeteksi (${jenis})`;
    const newTotal = (sesiRef.current.total_pelanggaran || 0) + 1;
    const shouldBlock = Boolean(forceBlock);

    if (shouldBlock) {
      // 1. KUNCI LAYAR LOKAL SECARA SINKRON 0ms SEBELUM panggilan jaringan apa pun!
      const nowMs = Date.now();
      const optimisticBlockNum = Math.max(0, blockCountRef.current || 0) + 1;
      isBlockedRef.current = true;
      blockCountRef.current = optimisticBlockNum;
      setBlockCount(optimisticBlockNum);
      setBlockReason(cleanReason);
      setBlockedAtMs(nowMs);
      setIsBlocked(true);

      sesiRef.current = { ...sesiRef.current, status: 'diblokir', total_pelanggaran: newTotal };
      setSesi((prev: any) => (prev ? { ...prev, status: 'diblokir', total_pelanggaran: newTotal } : prev));

      const pendingPayload = {
        sesiId: sesiRef.current.id,
        jenis,
        durasi,
        yaw: angles.yaw || 0,
        pitch: angles.pitch || 0,
        reason: cleanReason,
        totalPelanggaran: newTotal,
        blockedAtMs: nowMs,
        optimisticBlockNum,
        syncedLogJenis: false,
        syncedBlockLog: false,
      };
      pendingBlockSyncRef.current = pendingPayload;
      savePendingBlockLocal(pendingPayload);

      // 2. Sinkronkan ke Supabase di latar belakang (otomatis retry saat aplikasi kembali aktif)
      await flushPendingBlockSync();
      return;
    }

    try {
      sesiRef.current = { ...sesiRef.current, total_pelanggaran: newTotal };
      setSesi((prev: any) => (prev ? { ...prev, total_pelanggaran: newTotal } : prev));

      await supabase.from('cbt_log_pelanggaran').insert({
        sesi_id: sesiRef.current.id,
        jenis_pelanggaran: jenis,
        durasi_detik: durasi,
        sudut_yaw: angles.yaw || 0,
        sudut_pitch: angles.pitch || 0,
        keterangan: cleanReason,
      });

      await supabase
        .from('cbt_sesi_siswa')
        .update({ total_pelanggaran: newTotal })
        .eq('id', sesiRef.current.id);
    } catch (e) {
      console.error('Gagal mencatat log pelanggaran:', e);
    }
  };
  recordViolationRef.current = recordViolation;

  // Retry otomatis sinkronisasi blokir ke Supabase saat siswa kembali ke aplikasi ujian (AppState active)
  useEffect(() => {
    if (!isBlocked || !sesi?.id) return;

    const retryIfPending = () => {
      if (pendingBlockSyncRef.current) {
        flushPendingBlockSyncRef.current?.();
      }
    };

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        retryIfPending();
      }
    });
    const retryInterval = setInterval(retryIfPending, 5000);

    return () => {
      appSub.remove();
      clearInterval(retryInterval);
    };
  }, [isBlocked, sesi?.id]);

  // Countdown Auto-Unblock sesuai pengaturan durasi_blokir_menit (1..60 menit; 0 = manual pengawas saja)
  useEffect(() => {
    const blockedNow = isBlocked || sesi?.status === 'diblokir';
    if (!blockedNow || blockCount >= 4) {
      setBlockCountdownSec(null);
      return;
    }

    const durasiMenit = Number(settingsUjian?.durasi_blokir_menit ?? 5);
    if (!Number.isFinite(durasiMenit) || durasiMenit <= 0) {
      setBlockCountdownSec(null);
      return;
    }

    const startMs = blockedAtMs || Date.now();
    if (!blockedAtMs) setBlockedAtMs(startMs);
    const unlockAtMs = startMs + durasiMenit * 60 * 1000;

    const performAutoUnblock = async () => {
      if (autoUnlockingRef.current || isLeavingSafelyRef.current) return;
      autoUnlockingRef.current = true;
      try {
        const activeSesi = sesiRef.current;
        if (activeSesi?.id) {
          await supabase
            .from('cbt_sesi_siswa')
            .update({ status: 'mengerjakan' })
            .eq('id', activeSesi.id)
            .eq('status', 'diblokir');

          if (jadwalId) {
            try {
              supabase.channel(`cbt_exam_cmd_${jadwalId}`).send({
                type: 'broadcast',
                event: 'student_block_status',
                payload: {
                  sesiId: activeSesi.id,
                  siswaId: siswa?.id,
                  status: 'mengerjakan',
                },
              }).catch(() => {});
            } catch (_e) {}
          }
        }

        if (sesiRef.current) {
          sesiRef.current = { ...sesiRef.current, status: 'mengerjakan' };
        }
        pendingBlockSyncRef.current = null;
        if (activeSesi?.id) clearPendingBlockLocal(activeSesi.id);
        setSesi((prev: any) => (prev ? { ...prev, status: 'mengerjakan' } : prev));
        setIsBlocked(false);
        isBlockedRef.current = false;
        setIsPaused(false);
        setBlockedAtMs(null);
        setBlockCountdownSec(null);
        faceStrikesSinceUnlockRef.current = 0;
        consecutiveAnomalyCountRef.current = 0;

        if (Platform.OS === 'android') {
          ToastAndroid.show('Masa blokir selesai. Silakan lanjutkan ujian.', ToastAndroid.LONG);
        } else {
          setExtraTimeNotice('Masa blokir selesai. Akses ujian kamu telah dibuka otomatis.');
          setTimeout(() => setExtraTimeNotice(''), 5000);
        }
      } catch (err) {
        console.warn('Gagal auto-unblock mobile:', err);
      } finally {
        autoUnlockingRef.current = false;
      }
    };

    const tick = () => {
      const rem = Math.max(0, Math.ceil((unlockAtMs - Date.now()) / 1000));
      setBlockCountdownSec(rem);
      if (rem <= 0) {
        performAutoUnblock();
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isBlocked, sesi?.status, blockedAtMs, settingsUjian?.durasi_blokir_menit, blockCount, jadwalId, siswa?.id]);

  // Ref penghitung pelanggaran status bar / notifikasi & grace period transisi layar Android
  const statusBarViolationCountRef = useRef(0);
  const lastBlurTimeRef = useRef<number | null>(null);
  const enteredSoalAtRef = useRef<number>(0);

  // 1. Detektor Tombol Hardware / Software Back di Android -> Ikuti pengaturan blokir_tekan_tombol
  const currentStepRef = useRef(currentStep);
  currentStepRef.current = currentStep;
  const showDrawerRef = useRef(showDrawer);
  showDrawerRef.current = showDrawer;

  useEffect(() => {
    const backAction = () => {
      if (showDrawerRef.current) {
        setShowDrawer(false);
        return true;
      }
      if (currentStepRef.current === 'soal' && !isBlockedRef.current && !isLeavingSafelyRef.current) {
        const isBlokirTombol = settingsUjianRef.current
          ? settingsUjianRef.current.blokir_tekan_tombol !== false
          : true;
        if (isBlokirTombol) {
          recordViolationRef.current?.(
            'tombol_kembali',
            0,
            'Siswa menekan tombol Kembali (Back) saat ujian berlangsung',
            {},
            true // Langsung blokir!
          );
        }
        return true;
      }
      return true;
    };
    const backHandler = BackHandler.addEventListener('hardwareBackPress', backAction);
    return () => backHandler.remove();
  }, []);

  // 2. Detektor Status Bar / Buka Notifikasi (blokir_tekan_tombol) & Home / Recent Apps (blokir_keluar_browser)
  useEffect(() => {
    if (currentStep !== 'soal' || isBlocked) return;

    // Catat waktu masuk layar soal untuk mengabaikan transient blur Android akibat tutup Alert / StatusBar / mount Kamera (3.5 detik pertama)
    enteredSoalAtRef.current = Date.now();

    // Sembunyikan bilah status bar saat pengerjaan soal (Immersive Mode)
    StatusBar.setHidden(true, 'slide');

    const handleWindowBlurOrLeave = (source: 'status_bar' | 'keluar_aplikasi') => {
      if (isBlockedRef.current || isLeavingSafelyRef.current || currentStepRef.current !== 'soal') return;

      if (source === 'status_bar') {
        const isBlokirTombol = settingsUjianRef.current
          ? settingsUjianRef.current.blokir_tekan_tombol !== false
          : true;
        if (!isBlokirTombol) return;
      } else {
        const isBlokirKeluar = settingsUjianRef.current
          ? settingsUjianRef.current.blokir_keluar_browser !== false
          : true;
        if (!isBlokirKeluar) return;
      }

      const now = Date.now();
      // Debounce 1.5s agar tidak dobel eksekusi jika blur dan change terpanggil bersamaan
      if (lastBlurTimeRef.current && now - lastBlurTimeRef.current < 1500) return;
      lastBlurTimeRef.current = now;

      // LANGSUNG BLOKIR pada pelanggaran pertama sesuai toggle pengaturan aktif
      recordViolationRef.current?.(
        source === 'status_bar' ? 'buka_notifikasi_status_bar' : 'keluar_aplikasi',
        0,
        source === 'status_bar'
          ? 'Siswa membuka panel notifikasi / bilah status bar ponsel saat ujian'
          : 'Siswa meninggalkan aplikasi ujian (tombol Home / Recent Apps)',
        {},
        true // Force Block seketika!
      );
    };

    // Listener Blur (Abaikan jika sedang membuka overlay internal, sedang keluar aman, atau masih dalam grace period 3.5 detik masuk layar soal)
    const blurSubscription = AppState.addEventListener('blur', () => {
      if (isInternalOverlayRef.current || isLeavingSafelyRef.current) return;
      if (Date.now() - enteredSoalAtRef.current < 3500) return;
      handleWindowBlurOrLeave('status_bar');
    });

    // Listener Change (Terpanggil saat aplikasi diminimize, buka app lain, atau inactive di iOS)
    const changeSubscription = AppState.addEventListener('change', (nextAppState) => {
      if (isLeavingSafelyRef.current) return;
      if (nextAppState.match(/inactive|background/)) {
        leaveTimeRef.current = Date.now();
        handleWindowBlurOrLeave('keluar_aplikasi');
      } else if (nextAppState === 'active' && leaveTimeRef.current) {
        leaveTimeRef.current = null;
      }
    });

    return () => {
      StatusBar.setHidden(false, 'slide');
      blurSubscription.remove();
      changeSubscription.remove();
    };
  }, [currentStep, isBlocked]);

  // Init Data
  useEffect(() => {
    initExamSession();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [jadwalId]);

  // Kamera AI Proctoring hanya benar-benar aktif jika pengaturan sudah dimuat dan kamera diaktifkan panitia
  const isCameraProctoringEnabled = Boolean(settingsUjian && settingsUjian.tampilkan_kamera !== false);

  // Request camera permission hanya jika sedang scan QR atau kamera AI proctoring diaktifkan panitia
  useEffect(() => {
    if (!permission?.granted && (currentStep === 'scan' || isCameraProctoringEnabled)) {
      requestPermission();
    }
  }, [permission?.granted, currentStep, isCameraProctoringEnabled]);

  // Jeda warm-up mount kamera depan AI proctor saat masuk ke 'soal' & kamera diaktifkan panitia
  useEffect(() => {
    if (currentStep === 'soal' && isCameraProctoringEnabled && permission?.granted) {
      setProctorCameraReady(true);
      // Fallback maksimal 1.5 detik jika event onCameraReady lambat terpanggil di Android
      const fallbackTimer = setTimeout(() => {
        isCameraNativeReadyRef.current = true;
        setIsCameraNativeReady(true);
      }, 1500);

      return () => {
        clearTimeout(fallbackTimer);
        setProctorCameraReady(false);
        isCameraNativeReadyRef.current = false;
        setIsCameraNativeReady(false);
      };
    } else {
      setProctorCameraReady(false);
      isCameraNativeReadyRef.current = false;
      setIsCameraNativeReady(false);
      faceStatusRef.current = 'normal';
      setCurrentFaceStatus('normal');
      consecutiveAnomalyCountRef.current = 0;
    }
  }, [currentStep, isCameraProctoringEnabled, permission?.granted]);

  // Broadcast Snapshot Kamera Mobile (bila kamera aktif) & Status Kehadiran ke Ruang Pengawas (Hemat Kuota Ultra-Efisien)
  // PENTING:
  // 1. Perangkat siswa TIDAK `.subscribe()` ke `cbt_exam_${jadwalId}` — kirim langsung via REST broadcast (`send()` tanpa subscribe)
  //    agar foto hanya diterima Pengawas (0 fan-out N^2 ke sesama HP siswa, hemat >98% kuota Realtime & Egress!).
  // 2. Deteksi AI MediaPipe lokal tetap berjalan penuh tiap 1.8 detik, sedangkan pengiriman foto ke jaringan
  //    dibatasi hanya saat awal masuk, terjadi anomali wajah, atau tiap 12 detik ketika Pengawas aktif membuka Ruang Pengawas.
  useEffect(() => {
    if (currentStep !== 'soal' || isBlocked || !jadwalId || !siswa?.id) return;

    const channelName = `cbt_exam_${jadwalId}`;
    const feedSender = supabase.channel(channelName);

    let intervalId: ReturnType<typeof setInterval> | null = null;
    let firstTimeoutId: ReturnType<typeof setTimeout> | null = null;
    let isCapturing = false;
    let isUnmounted = false;
    let hasSentInitialFeed = false;
    let forceSendRequested = false;
    let lastBroadcastAt = 0;

    // Reset kalibrasi & akumulator saat pertama kali masuk ke lembar soal ujian / setelah blokir dibuka
    accumulatedAnomalyMsRef.current = 0;
    nextViolationThresholdRef.current = 1800;
    faceStrikesSinceUnlockRef.current = 0;
    consecutiveAnomalyCountRef.current = 0;
    faceBaselineRef.current = createFaceBaseline();

    const takePhotoWithTimeout = async () => {
      const capturePromise = (async () => {
        try {
          return await cameraRef.current.takePictureAsync({
            quality: 0.2,
            shutterSound: false,
          });
        } catch (_e1) {
          return await cameraRef.current.takePictureAsync({
            quality: 0.2,
            shutterSound: false,
            skipProcessing: true,
          });
        }
      })();

      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
      return Promise.race([capturePromise, timeoutPromise]);
    };

    const sendPresenceOnly = (force = false) => {
      if (isUnmounted || isBlockedRef.current) return;
      const now = Date.now();
      const isProctorWatching = now - lastProctorWatchingAtRef.current < 45000;
      if (!force && hasSentInitialFeed) {
        if (!isProctorWatching || now - lastBroadcastAt < 24000) return;
      }
      hasSentInitialFeed = true;
      forceSendRequested = false;
      lastBroadcastAt = now;
      try {
        feedSender.send({
          type: 'broadcast',
          event: 'student_video_feed',
          payload: {
            siswaId: siswa.id,
            sesiId: sesiRef.current?.id,
            image: null,
            cameraEnabled: false,
            faceStatus: 'normal',
            isOpen: true,
            sisaDetik: sisaDetikRef.current,
            isTimerPaused: Boolean(settingsUjianRef.current?.hentikan_timer),
            timestamp: now,
          },
        });
      } catch (_hbErr) {}
    };

    const captureAndSend = async () => {
      if (isUnmounted || isCapturing || isBlockedRef.current) return;

      // Bila kamera dinonaktifkan panitia (atau izin kamera belum ada): JANGAN sentuh kamera/AI sama sekali,
      // cukup kirim heartbeat kehadiran & sisa waktu hemat kuota saat ada pengawas memantau.
      const camEnabledNow =
        Boolean(settingsUjianRef.current && settingsUjianRef.current.tampilkan_kamera !== false) &&
        Boolean(permission?.granted);
      if (!camEnabledNow) {
        if (faceStatusRef.current !== 'normal') {
          faceStatusRef.current = 'normal';
          setCurrentFaceStatus('normal');
        }
        consecutiveAnomalyCountRef.current = 0;
        sendPresenceOnly(forceSendRequested);
        return;
      }

      if (!cameraRef.current) return;
      try {
        isCapturing = true;
        const photo: any = await takePhotoWithTimeout();

        if (!isUnmounted && photo?.uri) {
          // Resolusi 360px (kompresi 0.52) agar MediaPipe membaca wajah utama & wajah ke-2 di latar belakang dengan presisi
          const manipResult = await ImageManipulator.manipulateAsync(
            photo.uri,
            [{ resize: { width: 360 } }],
            { compress: 0.52, format: ImageManipulator.SaveFormat.JPEG, base64: true }
          );

          if (!isUnmounted && manipResult.base64) {
            // 1. Analisis Pose & Deteksi Wajah AI secara lokal di HP siswa (0 byte ke server)
            let analysis: { faceStatus: MediaPipeFaceStatus; yaw: number; pitch: number } | null = null;

            if (mpEngineRef.current?.isReady()) {
              analysis = await mpEngineRef.current.analyzeFrame(manipResult.base64);
            } else if (aiEngineStatusRef.current === 'error') {
              analysis = analyzeMobileFrame(manipResult.base64, faceBaselineRef.current);
            }

            if (isUnmounted) return;

            const detectedStatus: MediaPipeFaceStatus = analysis ? analysis.faceStatus : 'normal';
            if (faceStatusRef.current !== detectedStatus) {
              faceStatusRef.current = detectedStatus;
              setCurrentFaceStatus(detectedStatus);
            }

            // 2. Broadcast Thumbnail ringkas ke Ruang Pengawas via REST (hanya bila diperlukan)
            const now = Date.now();
            const isProctorWatching = now - lastProctorWatchingAtRef.current < 45000;
            const isAnomaly = detectedStatus !== 'normal';
            const shouldBroadcastFrame =
              !hasSentInitialFeed ||
              forceSendRequested ||
              (isAnomaly && now - lastBroadcastAt >= 5000) ||
              (isProctorWatching && now - lastBroadcastAt >= 12000);

            if (shouldBroadcastFrame && !isUnmounted) {
              hasSentInitialFeed = true;
              forceSendRequested = false;
              lastBroadcastAt = now;

              let broadcastBase64 = manipResult.base64;
              try {
                const thumbRes = await ImageManipulator.manipulateAsync(
                  photo.uri,
                  [{ resize: { width: 120 } }],
                  { compress: 0.25, format: ImageManipulator.SaveFormat.JPEG, base64: true }
                );
                if (thumbRes.base64) broadcastBase64 = thumbRes.base64;
              } catch (_thumbErr) {}

              if (!isUnmounted) {
                try {
                  feedSender.send({
                    type: 'broadcast',
                    event: 'student_video_feed',
                    payload: {
                      siswaId: siswa.id,
                      sesiId: sesiRef.current?.id,
                      image: `data:image/jpeg;base64,${broadcastBase64}`,
                      cameraEnabled: true,
                      faceStatus: detectedStatus,
                      isOpen: true,
                      sisaDetik: sisaDetikRef.current,
                      isTimerPaused: Boolean(settingsUjianRef.current?.hentikan_timer),
                      timestamp: now,
                    },
                  });
                } catch (_sendErr) {}
              }
            }

            // Jika MediaPipe masih loading atau overlay daftar soal/tanda tangan sedang dibuka -> jangan catat pelanggaran
            if (!analysis || isOverlayPausedCameraRef.current) {
              consecutiveAnomalyCountRef.current = 0;
              return;
            }

            // 4. Sistem Pelanggaran BERKELANJUTAN & AKUMULATIF (istilah resmi & toleransi adil):
            //    - Menoleh / Menunduk-Mendongak: butuh 3 frame beruntun (~5.4 detik)
            //    - Wajah Hilang / Lebih dari 1 Wajah: butuh 2 frame beruntun (~3.6 detik)
            //    - Setiap strike tercatat, hitungan beruntun direset agar peserta punya jeda untuk memperbaiki posisi!
            if (analysis.faceStatus !== 'normal') {
              consecutiveAnomalyCountRef.current += 1;
              const requiredConsecutive =
                analysis.faceStatus === 'look_left_right' || analysis.faceStatus === 'tilt_up_down' ? 3 : 2;

              if (consecutiveAnomalyCountRef.current >= requiredConsecutive) {
                consecutiveAnomalyCountRef.current = 0;
                faceStrikesSinceUnlockRef.current += 1;
                const strikeNum = faceStrikesSinceUnlockRef.current;
                const labelPelanggaran =
                  analysis.faceStatus === 'look_left_right'
                    ? 'Menoleh ke Kiri / Kanan'
                    : analysis.faceStatus === 'tilt_up_down'
                    ? 'Posisi Wajah Terlalu Menunduk / Mendongak'
                    : analysis.faceStatus === 'multiple_faces'
                    ? 'Terdeteksi Lebih dari Satu Wajah'
                    : 'Wajah Tidak Terdeteksi pada Kamera';

                const arahanPeringatan =
                  analysis.faceStatus === 'multiple_faces'
                    ? 'Pastikan hanya Anda sendiri yang berada di depan kamera ujian.'
                    : analysis.faceStatus === 'no_face'
                    ? 'Pastikan wajah Anda berada di depan kamera dan terlihat dengan jelas.'
                    : analysis.faceStatus === 'tilt_up_down'
                    ? 'Mohon sesuaikan posisi wajah atau perangkat agar menghadap kamera dengan jelas.'
                    : 'Mohon arahkan pandangan dan wajah kembali ke layar ujian.';

                const isBlokirMenengok = settingsUjianRef.current
                  ? settingsUjianRef.current.blokir_menengok !== false
                  : true;
                const shouldForceBlockFace = isBlokirMenengok && strikeNum >= 3;

                if (warningTimeoutRef.current) {
                  clearTimeout(warningTimeoutRef.current);
                  warningTimeoutRef.current = null;
                }

                if (!shouldForceBlockFace) {
                  setShowViolationWarning(
                    `Peringatan Kamera (${strikeNum}/3): ${labelPelanggaran}. ${arahanPeringatan}`
                  );
                  warningTimeoutRef.current = setTimeout(() => {
                    setShowViolationWarning(null);
                    warningTimeoutRef.current = null;
                  }, 4000);
                } else {
                  setShowViolationWarning(null);
                }

                recordViolationRef.current?.(
                  analysis.faceStatus,
                  2.0,
                  `Anomali pengawasan kamera (${Math.min(strikeNum, 3)}/3): ${labelPelanggaran}`,
                  { yaw: analysis.yaw, pitch: analysis.pitch },
                  shouldForceBlockFace
                );
              }
            } else {
              // Wajah kembali normal -> reset hitungan beruntun (anti glitch 1 frame!), strike tetap terjaga
              consecutiveAnomalyCountRef.current = 0;
            }
          }
        }
      } catch (_err) {
        console.warn('[CBT Proctor Camera] Error capture/send:', _err);
      } finally {
        isCapturing = false;
      }
    };

    triggerImmediateFeedRef.current = () => {
      forceSendRequested = true;
      const camEnabledNow =
        Boolean(settingsUjianRef.current && settingsUjianRef.current.tampilkan_kamera !== false) &&
        Boolean(permission?.granted);
      if (!camEnabledNow) {
        sendPresenceOnly(true);
      }
    };

    // PENTING: Loop AI kamera tetap 1.8 detik secara lokal, sedangkan saat kamera nonaktif cukup cek heartbeat tiap 10 detik
    const loopDelayMs = isCameraProctoringEnabled && permission?.granted ? 1800 : 10000;
    firstTimeoutId = setTimeout(captureAndSend, 800 + Math.floor(Math.random() * 1200));
    intervalId = setInterval(captureAndSend, loopDelayMs);

    return () => {
      isUnmounted = true;
      triggerImmediateFeedRef.current = null;
      if (firstTimeoutId) clearTimeout(firstTimeoutId);
      if (intervalId) clearInterval(intervalId);
      try {
        feedSender.send({
          type: 'broadcast',
          event: 'student_presence',
          payload: {
            siswaId: siswa?.id,
            isOpen: false,
            sisaDetik: sisaDetikRef.current,
            isTimerPaused: Boolean(settingsUjianRef.current?.hentikan_timer),
            timestamp: Date.now(),
          },
        });
      } catch (_e) {}
      supabase.removeChannel(feedSender);
    };
  }, [currentStep, isBlocked, jadwalId, siswa?.id, permission?.granted, isCameraProctoringEnabled]);

  const initExamSession = async () => {
    try {
      setLoading(true);

      const userStr = await AsyncStorage.getItem('user_siswa');
      if (!userStr) {
        Alert.alert('Error', 'Sesi siswa tidak valid.');
        router.replace('/login');
        return;
      }
      let parsedSiswa = JSON.parse(userStr);
      setSiswa(parsedSiswa);

      // 0. Resolusi data siswa segar dari Supabase (dengan retry & auto-heal fallback via NISN/NIPD)
      const resolved = await resolveFreshSiswaSession(parsedSiswa);
      if (resolved.status === 'network_error') {
        setLoading(false);
        Alert.alert(
          'Koneksi Tidak Stabil',
          resolved.errorMessage || 'Gagal memeriksa status akun siswa karena gangguan jaringan.',
          [
            { text: 'Coba Lagi', onPress: () => initExamSession() },
            { text: 'Kembali', style: 'cancel', onPress: () => router.back() },
          ]
        );
        return;
      }

      if (resolved.status !== 'active') {
        setLoading(false);
        Alert.alert(
          'Akses Ujian Ditolak',
          `Akun siswa kamu berstatus "${resolved.statusKeaktifan || 'Nonaktif'}". Sesuai ketentuan, hanya siswa berstatus "Aktif" yang dapat mengikuti ujian CBT.`,
          [{ text: 'Kembali', onPress: () => router.back() }]
        );
        return;
      }

      parsedSiswa = resolved.siswa;
      const dbSiswa = resolved.dbSiswa;
      setSiswa(parsedSiswa);

      const kelasSiswa = dbSiswa?.kelas || parsedSiswa.kelas || '';
      let tingkatSiswa: string | null = null;

      // Jalankan query awal (data_kelas, cbt_jadwal_ujian, cbt_pengaturan_ujian, cbt_sesi_siswa) secara PARALEL
      const [kRes, jRes, setQueryRes, sesiQueryRes] = await Promise.all([
        kelasSiswa
          ? supabase
              .from('data_kelas')
              .select('tingkat')
              .ilike('nama_kelas', kelasSiswa.trim())
              .maybeSingle()
          : Promise.resolve({ data: null }),
        supabase
          .from('cbt_jadwal_ujian')
          .select('*, data_mapel(nama_mapel), data_guru:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama), cbt_bank_soal(id, tingkat_kelas, skema_konversi, acak_soal, acak_opsi, wajib_dijawab, mode_berkelanjutan, deskripsi)')
          .eq('id', jadwalId)
          .single(),
        supabase
          .from('cbt_pengaturan_ujian')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('cbt_sesi_siswa')
          .select('*')
          .eq('jadwal_id', jadwalId)
          .eq('siswa_id', parsedSiswa.id)
          .maybeSingle(),
      ]);

      if (kRes?.data?.tingkat) {
        tingkatSiswa = String(kRes.data.tingkat);
      }

      if (!tingkatSiswa && kelasSiswa) {
        const upper = kelasSiswa.toUpperCase().trim();
        if (upper.includes('VII') && !upper.includes('VIII')) {
          tingkatSiswa = '7';
        } else if (upper.includes('VIII')) {
          tingkatSiswa = '8';
        } else if (upper.includes('IX')) {
          tingkatSiswa = '9';
        } else {
          const m = upper.match(/\b([789])\b/);
          if (m) tingkatSiswa = m[1];
        }
      }

      const jadwalData = jRes?.data;
      const jErr = jRes?.error;
      if (jErr || !jadwalData) throw new Error('Jadwal ujian tidak ditemukan.');

      // Validasi Wajib Administrasi Keuangan & Izin Kepala Sekolah SEBELUM membuat/memuat sesi ujian
      const finCheck = await checkSiswaCbtExamEligibility(parsedSiswa.id, {
        jadwalId: jadwalData.id,
        namaUjian: jadwalData.nama_ujian,
        jenisUjian: jadwalData.jenis_ujian,
        tanggalUjian: jadwalData.tanggal_ujian,
      });
      if (finCheck?.reason && finCheck.reason !== 'CHECK_ERROR') {
        eligibilityReasonRef.current = finCheck.reason;
      }
      if (!finCheck.isEligible) {
        isLeavingSafelyRef.current = true;
        if (finCheck.reason === 'CHECK_ERROR') {
          Alert.alert(
            'Gagal Memverifikasi Akses',
            finCheck.errorMessage || 'Tidak dapat memverifikasi status administrasi keuangan. Periksa koneksi internet kamu dan coba lagi.',
            [{ text: 'Kembali', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
            { cancelable: false }
          );
        } else {
          Alert.alert(
            'Akses Ujian Ditolak',
            `Mohon maaf, kamu belum dapat mengikuti ujian CBT karena pelunasan administrasi keuangan merupakan syarat mutlak ujian.\n\nKewajiban: Rp ${(finCheck.targetWajib || 0).toLocaleString('id-ID')}\nTelah Diterima: Rp ${(finCheck.totalSudahBayar || 0).toLocaleString('id-ID')}\nSisa Tunggakan: Rp ${(finCheck.sisaTunggakan || 0).toLocaleString('id-ID')}\n\nHanya siswa yang sudah lunas atau memiliki izin resmi dari Kepala Sekolah yang dapat masuk.`,
            [{ text: 'Kembali ke Jadwal', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
            { cancelable: false }
          );
        }
        return;
      }

      setJadwal(jadwalData);
      const mapelKkm = jadwalData.mapel_id
        ? await fetchMapelKkm(supabase, jadwalData.mapel_id, DEFAULT_CBT_KKM)
        : DEFAULT_CBT_KKM;
      activeMapelKkmRef.current = mapelKkm;
      const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(jadwalData);

      const setRes = setQueryRes?.data || null;

      const loadedSettings = mergeExamTimeSettings(DEFAULT_PENGATURAN_UJIAN, setRes);
      setSettingsUjian(loadedSettings);
      settingsUjianRef.current = loadedSettings;

      // 2. Pencocokan Bank Soal Berdasarkan Tingkat Kelas Siswa Secara Ketat
      let targetBank: any = null;

      // Cek apakah bank soal bawaan jadwal cocok dengan tingkat kelas siswa
      if (jadwalData.cbt_bank_soal?.id) {
        const bankTingkat = String(jadwalData.cbt_bank_soal.tingkat_kelas || '');
        if (!bankTingkat || bankTingkat === 'Semua' || (tingkatSiswa && bankTingkat === tingkatSiswa)) {
          targetBank = jadwalData.cbt_bank_soal;
        }
      }

      // Jika bank soal bawaan belum ada atau tidak sesuai tingkat kelas siswa, cari bank soal mapel ini yang sesuai kelas siswa
      if (!targetBank && jadwalData.mapel_id && tingkatSiswa) {
        const { data: matchedBank } = await supabase
          .from('cbt_bank_soal')
          .select('id, tingkat_kelas, skema_konversi, acak_soal, acak_opsi, wajib_dijawab, mode_berkelanjutan, deskripsi')
          .eq('mapel_id', jadwalData.mapel_id)
          .or(`tingkat_kelas.eq.${tingkatSiswa},tingkat_kelas.eq.Semua`)
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (matchedBank?.id) {
          targetBank = matchedBank;
        }
      }

      // Jika tidak ditemukan bank soal yang sesuai tingkat kelas siswa, tolak akses dan jangan tampilkan soal kelas lain
      if (!targetBank) {
        const kelasLabel = tingkatSiswa ? `Kelas ${tingkatSiswa}` : (kelasSiswa || 'kelas kamu');
        throw new Error(`Paket soal untuk tingkat ${kelasLabel} belum tersedia pada ujian ini.`);
      }

      const targetBankId = targetBank.id;
      bankSoalIdRef.current = targetBankId;
      activeBankSkemaRef.current = targetBank?.skema_konversi || null;
      const targetBankMeta = parseBankDeskripsiMeta(targetBank.deskripsi);
      setActiveBankKeyboardAman(Boolean(targetBankMeta.keyboardAman));
      try {
        const rawDesc = String(targetBank.deskripsi || '').trim();
        if (rawDesc.startsWith('{')) {
          const parsedDesc = JSON.parse(rawDesc);
          const pol = parsedDesc?.paket_policy;
          if (pol) {
            const jList: string[] = Array.isArray(pol.jenisSoal)
              ? pol.jenisSoal
              : ['pilihan_ganda', 'isian_singkat', 'esai'];
            const policyPatch = {
              izinkan_soal_pg: jList.includes('pilihan_ganda'),
              izinkan_soal_isian: jList.includes('isian_singkat'),
              izinkan_soal_esai: jList.includes('esai'),
              minimal_kata_esai: Number(pol.minEsaiWords ?? 5) || 5,
            };
            settingsUjianRef.current = { ...(settingsUjianRef.current || {}), ...policyPatch };
            setSettingsUjian((prev: any) => ({ ...(prev || {}), ...policyPatch }));
          }
        }
      } catch {
        // Abaikan jika deskripsi teks biasa
      }
      const isWajibDijawab = typeof targetBank?.wajib_dijawab === 'boolean'
        ? targetBank.wajib_dijawab
        : Boolean(jRes?.data?.wajib_dijawab);
      const isModeBerkelanjutan = typeof targetBank?.mode_berkelanjutan === 'boolean'
        ? targetBank.mode_berkelanjutan
        : (typeof jRes?.data?.mode_berkelanjutan === 'boolean' ? jRes.data.mode_berkelanjutan : true);
      activeBankWajibDijawabRef.current = isWajibDijawab;
      setActiveBankWajibDijawab(isWajibDijawab);
      activeBankModeBerkelanjutanRef.current = isModeBerkelanjutan;
      setActiveBankModeBerkelanjutan(isModeBerkelanjutan);

      const { data: soalData, error: sErr } = await supabase
        .from('cbt_soal')
        .select('*')
        .eq('bank_soal_id', targetBankId)
        .order('nomor_urut', { ascending: true });
      if (sErr || !soalData || soalData.length === 0) {
        throw new Error('Paket soal belum memiliki butir pertanyaan.');
      }

      // Tentukan status acak soal dan acak opsi dari pengaturan bank soal / jadwal
      let isAcakSoal = false;
      if (targetBank && targetBank.acak_soal !== null && targetBank.acak_soal !== undefined) {
        isAcakSoal = Boolean(targetBank.acak_soal);
      } else if (jadwalData && jadwalData.acak_soal !== null && jadwalData.acak_soal !== undefined) {
        isAcakSoal = Boolean(jadwalData.acak_soal);
      }

      let isAcakOpsi = false;
      if (targetBank && targetBank.acak_opsi !== null && targetBank.acak_opsi !== undefined) {
        isAcakOpsi = Boolean(targetBank.acak_opsi);
      } else if (jadwalData && jadwalData.acak_opsi !== null && jadwalData.acak_opsi !== undefined) {
        isAcakOpsi = Boolean(jadwalData.acak_opsi);
      }

      isAcakSoalRef.current = isAcakSoal;
      isAcakOpsiRef.current = isAcakOpsi;

      const policyFilteredSoals = filterExamQuestionsByPolicy(soalData, loadedSettings);
      const processedSoals = processExamQuestions(policyFilteredSoals, isAcakSoal, isAcakOpsi, parsedSiswa.id, jadwalId);
      setSoalList(processedSoals);

      // 3. Gunakan Sesi Siswa yang sudah diambil secara paralel di atas
      let activeSesi = sesiQueryRes?.data || null;
      pendingRemedialSesiRef.current = null;

      // Validasi Tanggal Operasional (pergantian hari pukul 18.00 WIB) & Waktu Pelaksanaan Ujian (jika sesi baru)
      if (!activeSesi) {
        if (examMode === 'susulan' && !bukaSusulan) {
          isLeavingSafelyRef.current = true;
          Alert.alert(
            'Susulan Belum Dibuka',
            'Akses ujian susulan untuk jadwal ini belum diaktifkan oleh guru atau panitia.',
            [{ text: 'Kembali', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }]
          );
          return;
        }

        if (!(examMode === 'susulan' && bukaSusulan)) {
          const timeEval = evaluateExamScheduleWindow(jadwalData, loadedSettings);

          if (!timeEval.isOperationalDayMatch) {
            Alert.alert(
              'Bukan Waktu Ujian',
              `Ujian ini dijadwalkan pada tanggal ${jadwalData.tanggal_ujian}. Hari operasional ujian saat ini adalah ${timeEval.operationalTodayStr} (pergantian hari pukul 18.00 WIB).`,
              [{ text: 'Kembali', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }]
            );
            return;
          }

          if (timeEval.isBeforeStart) {
            Alert.alert(
              'Ujian Belum Dimulai',
              `Ujian ini baru dapat diakses pada tanggal ${jadwalData.tanggal_ujian} pukul ${timeEval.jamMulaiLabel} WIB.`,
              [{ text: 'Kembali', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }]
            );
            return;
          }

          if (timeEval.isAfterEnd) {
            Alert.alert(
              'Waktu Ujian Berakhir',
              `Akses masuk ujian ini telah ditutup pada pukul ${timeEval.jamSelesaiLabel} WIB.`,
              [{ text: 'Kembali', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }]
            );
            return;
          }
        }

        // JANGAN buat baris cbt_sesi_siswa di layar scan QR (cegah sesi hantu 0 jawaban).
        // Sesi baru akan dibuat tepat saat siswa lolos verifikasi QR & klik Mulai Mengerjakan Ujian.
        const initialRemaining = (jadwalData.durasi_menit || 60) * 60;
        setSesi(null);
        sesiRef.current = null;
        lastDbSisaDetikRef.current = initialRemaining;
        sisaDetikRef.current = initialRemaining;
        setSisaDetik(initialRemaining);
        setJawabanMap({});
        failedAnswerQueueRef.current = {};
        setUnsyncedAnswerCount(0);
        isResumingRef.current = false;
        setCurrentStep('scan');
        return;
      } else {
        // Jika sudah selesai
        if (activeSesi.status === 'selesai') {
          const prevNilai =
            activeSesi.nilai_akhir !== null && activeSesi.nilai_akhir !== undefined
              ? Number(activeSesi.nilai_akhir)
              : null;
          if (examMode === 'remedial' && bukaRemedial && prevNilai !== null && !Number.isNaN(prevNilai) && prevNilai < mapelKkm) {
            // Mode Remedial sah: tunda reset DB hingga siswa verifikasi kartu & klik Mulai Remedial di Beranda
            pendingRemedialSesiRef.current = activeSesi;
            const initialRemaining = (jadwalData.durasi_menit || 60) * 60;
            setSesi(null);
            sesiRef.current = null;
            lastDbSisaDetikRef.current = initialRemaining;
            sisaDetikRef.current = initialRemaining;
            setSisaDetik(initialRemaining);
            setJawabanMap({});
            failedAnswerQueueRef.current = {};
            setUnsyncedAnswerCount(0);
            isResumingRef.current = false;
            setCurrentStep('scan');
            return;
          }
          isLeavingSafelyRef.current = true;
          if (Platform.OS === 'android') {
            ToastAndroid.show(
              examMode === 'remedial'
                ? 'Sesi remedial belum dibuka atau nilai sudah mencapai KKM.'
                : 'Kamu telah menyelesaikan ujian ini.',
              ToastAndroid.SHORT
            );
          } else {
            Alert.alert(
              examMode === 'remedial' ? 'Remedial Tidak Tersedia' : 'Info',
              examMode === 'remedial'
                ? 'Sesi remedial belum dibuka oleh guru atau nilai kamu sudah mencapai KKM.'
                : 'Kamu telah menyelesaikan ujian ini.'
            );
          }
          router.replace('/cbt-jadwal-siswa' as any);
          return;
        }
        // Cek apakah sesi aktif/diblokir/dijeda sudah melewati batas penyelesaian (18.00 WIB fleksibel / jam_selesai ketat)
        if (
          activeSesi.status === 'mengerjakan' ||
          activeSesi.status === 'diblokir' ||
          activeSesi.status === 'dijeda'
        ) {
          const existingDeadline = resolveSessionFinishDeadline(activeSesi, jadwalData, loadedSettings);
          if (existingDeadline.isExpired) {
            isLeavingSafelyRef.current = true;
            await autoFinalizeExpiredCbtSessions(supabase, {
              jadwalId: jadwalData.id,
              siswaId: parsedSiswa.id,
              settingsUjian: loadedSettings,
              force: true,
            });
            Alert.alert(
              'Waktu Ujian Telah Berakhir',
              existingDeadline.waktuSelesaiFleksibel
                ? 'Batas pergantian hari ujian (18.00 WIB) telah terlewati. Jawaban yang tersimpan otomatis dikumpulkan.'
                : `Waktu ujian berakhir pada pukul ${String(jadwalData.jam_selesai || '').slice(0, 5)} WIB. Jawaban yang tersimpan otomatis dikumpulkan.`,
              [{ text: 'OK', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
              { cancelable: false }
            );
            return;
          }
        }
        if (activeSesi.status === 'belum_mulai') {
          const totalDetik = activeSesi.sisa_detik || (jadwalData.durasi_menit || 60) * 60;
          const isSusulanFlag = Boolean(activeSesi.is_susulan || (examMode === 'susulan' && bukaSusulan));
          await supabase
            .from('cbt_sesi_siswa')
            .update({
              status: 'mengerjakan',
              is_susulan: isSusulanFlag,
              waktu_mulai: activeSesi.waktu_mulai || new Date().toISOString(),
              sisa_detik: totalDetik,
            })
            .eq('id', activeSesi.id);
          activeSesi.status = 'mengerjakan';
          activeSesi.is_susulan = isSusulanFlag;
          activeSesi.sisa_detik = totalDetik;
        }
        if (activeSesi.status === 'diblokir') {
          clearPendingBlockLocal(activeSesi.id);
          setIsBlocked(true);
          isBlockedRef.current = true;
          loadLatestBlockMeta(activeSesi.id).then((meta) => {
            const cnt = Math.max(1, meta.count);
            blockCountRef.current = cnt;
            setBlockCount(cnt);
            setBlockReason(meta.reason || 'Diblokir oleh sistem keamanan / Pengawas Ruang');
            setBlockedAtMs(meta.blockedAtMs || Date.now());
          });
        } else {
          // Cek apakah ada blokir lokal tertunda (mis. siswa langsung menutup paksa aplikasi saat keluar/pindah app)
          let restoredPending: any = null;
          try {
            const rawPending = await AsyncStorage.getItem(getPendingBlockStorageKey(activeSesi.id));
            if (rawPending) {
              const parsedPending = JSON.parse(rawPending);
              if (parsedPending?.sesiId && String(parsedPending.sesiId) === String(activeSesi.id)) {
                restoredPending = parsedPending;
              }
            }
          } catch (_e) {}

          if (restoredPending) {
            pendingBlockSyncRef.current = restoredPending;
            const cnt = Math.max(1, Number(restoredPending.optimisticBlockNum) || 1);
            blockCountRef.current = cnt;
            setBlockCount(cnt);
            setBlockReason(restoredPending.reason || 'Pelanggaran keamanan pengawasan ujian');
            setBlockedAtMs(restoredPending.blockedAtMs || Date.now());
            setIsBlocked(true);
            isBlockedRef.current = true;
            activeSesi = { ...activeSesi, status: 'diblokir' };
            flushPendingBlockSyncRef.current?.();
          } else {
            loadLatestBlockMeta(activeSesi.id).then((meta) => {
              blockCountRef.current = meta.count || 0;
              setBlockCount(meta.count || 0);
            });
            if (activeSesi.status === 'dijeda') {
              // Item 4: Siswa yang dijeda bisa melanjutkan kapan pun saat masuk kembali ke halaman ujian
              await supabase
                .from('cbt_sesi_siswa')
                .update({ status: 'mengerjakan' })
                .eq('id', activeSesi.id);
              activeSesi.status = 'mengerjakan';
              setIsPaused(false);
            }
          }
        }
      }

      setSesi(activeSesi);

      // Hitung sisa waktu
      const remaining = activeSesi.sisa_detik && activeSesi.sisa_detik > 0
        ? activeSesi.sisa_detik
        : (jadwalData.durasi_menit || 60) * 60;
      lastDbSisaDetikRef.current = remaining;
      sisaDetikRef.current = remaining;
      setSisaDetik(remaining);

      // 4. Muat Jawaban (hanya jika Mode Berkelanjutan aktif; jika nonaktif mulai bersih)
      const storageKey = `cbt_answers_${activeSesi.id}`;
      const unsyncedKey = `cbt_unsynced_answers_${activeSesi.id}`;
      let loadedAnswers: Record<string, { jawaban: string; is_ragu: boolean }> = {};
      let restoredUnsynced: Record<string, any> = {};

      if (!isModeBerkelanjutan) {
        await AsyncStorage.removeItem(storageKey);
        await AsyncStorage.removeItem(unsyncedKey);
        loadedAnswers = {};
      } else {
        const [{ data: remoteAnswers }, rawUnsyncedStr, localAnswersStr] = await Promise.all([
          supabase
            .from('cbt_jawaban_siswa')
            .select('*')
            .eq('sesi_id', activeSesi.id),
          AsyncStorage.getItem(unsyncedKey),
          AsyncStorage.getItem(storageKey),
        ]);

        // Cek apakah ada antrean jawaban offline dari sesi waktu_mulai yang sama (bukan hasil reset Mulai Lagi)
        if (rawUnsyncedStr) {
          try {
            const parsedQ = JSON.parse(rawUnsyncedStr);
            if (
              parsedQ &&
              parsedQ.sessionStartIso &&
              parsedQ.sessionStartIso === activeSesi.waktu_mulai &&
              parsedQ.items &&
              typeof parsedQ.items === 'object'
            ) {
              restoredUnsynced = parsedQ.items;
            } else {
              await AsyncStorage.removeItem(unsyncedKey);
            }
          } catch (_e) {
            await AsyncStorage.removeItem(unsyncedKey);
          }
        }

        const hasRemote = Boolean(remoteAnswers && remoteAnswers.length > 0);
        const hasMatchingUnsynced = Object.keys(restoredUnsynced).length > 0;

        if (hasRemote || hasMatchingUnsynced) {
          if (localAnswersStr) {
            try {
              loadedAnswers = JSON.parse(localAnswersStr);
            } catch (_e) {}
          }
          (remoteAnswers || []).forEach((r: any) => {
            if (!loadedAnswers[r.soal_id]) {
              loadedAnswers[r.soal_id] = {
                jawaban: r.jawaban_siswa || '',
                is_ragu: !!r.is_ragu,
              };
            }
          });
          Object.values(restoredUnsynced).forEach((item: any) => {
            if (item?.soal_id) {
              loadedAnswers[item.soal_id] = {
                jawaban: item.jawaban_siswa || '',
                is_ragu: !!item.is_ragu,
              };
            }
          });
        } else {
          // DB jawaban kosong dan tidak ada antrean offline sesi aktif (mis. habis di-reset Mulai Lagi) -> mulai bersih
          await AsyncStorage.removeItem(storageKey);
          loadedAnswers = {};
        }
      }

      failedAnswerQueueRef.current = restoredUnsynced;
      setUnsyncedAnswerCount(Object.keys(restoredUnsynced).length);
      setJawabanMap(loadedAnswers);
      if (Object.keys(restoredUnsynced).length > 0) {
        setTimeout(() => {
          flushFailedAnswerQueue();
        }, 600);
      }

      const isResuming = activeSesi.status === 'mengerjakan' || activeSesi.status === 'dijeda';
      isResumingRef.current = isResuming;

      // Siswa HARUS selalu melewati tahap scan kartu terlebih dahulu untuk verifikasi identitas
      setCurrentStep('scan');
    } catch (err: any) {
      console.error('Error initExamSession:', err);
      Alert.alert('Gagal Memulai Ujian', err.message || 'Terjadi kesalahan sistem.');
      router.replace('/cbt-jadwal-siswa' as any);
    } finally {
      setLoading(false);
    }
  };

  // Dedicated Realtime Subscription untuk Sesi Siswa dengan pembersihan yang aman
  useEffect(() => {
    if (!sesi?.id) return;
    const sesiId = sesi.id;
    const channelName = `sesi_exam_${sesiId}_${Date.now()}`;

    // Bersihkan channel lama yang mungkin masih tertinggal di registry Supabase
    try {
      const staleChannels = supabase.getChannels().filter((c) => c.topic.includes(`sesi_exam_${sesiId}`));
      staleChannels.forEach((c) => {
        supabase.removeChannel(c);
      });
    } catch (_e) {}

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'cbt_sesi_siswa',
          filter: `id=eq.${sesiId}`
        },
        (payload) => {
          const newStatus = payload.new?.status;
          const newSisaDetik = payload.new?.sisa_detik;

          if (payload.new) {
            setSesi((prev: any) => ({ ...prev, ...payload.new }));
          }

          if (newStatus === 'selesai') {
            handleProctorFinishRedirect();
            return;
          } else if (newStatus === 'dijeda') {
            handlePauseRedirect();
            return;
          } else if (newStatus === 'mengerjakan') {
            if (pendingBlockSyncRef.current) {
              // Blokir lokal masih menunggu sinkronisasi ke DB -> ulangi sinkron, jangan buka blokir
              flushPendingBlockSyncRef.current?.();
            } else if (isBlockedRef.current || isPausedRef.current) {
              // PENTING: Hanya reset strike kamera & status blokir bila sebelumnya memang sedang diblokir/dijeda!
              // Jika status memang sudah 'mengerjakan' (mis. akibat UPDATE total_pelanggaran atau auto-save sisa_detik),
              // JANGAN pernah mereset faceStrikesSinceUnlockRef agar peringatan naik 1/3 -> 2/3 -> 3/3 -> blokir!
              setIsPaused(false);
              setIsBlocked(false);
              isBlockedRef.current = false;
              setBlockedAtMs(null);
              setBlockCountdownSec(null);
              faceStrikesSinceUnlockRef.current = 0;
              consecutiveAnomalyCountRef.current = 0;
            }
          } else if (newStatus === 'diblokir' && !isBlockedRef.current) {
            loadLatestBlockMeta(sesiId).then((meta) => {
              if (meta.count >= 4) {
                handleAutoFinishOnFourthBlock(meta.reason || 'Diblokir oleh Pengawas Ruang');
              } else {
                setBlockCount(Math.max(1, meta.count));
                setBlockReason(meta.reason || 'Diblokir oleh Pengawas Ruang');
                setBlockedAtMs(meta.blockedAtMs || Date.now());
                setIsBlocked(true);
                isBlockedRef.current = true;
              }
            });
          }

          // Hanya terapkan perubahan sisa_detik jika benar-benar berbeda dari nilai DB terakhir (mis. Tambah Waktu / Mulai Lagi),
          // agar update pelanggaran / status TIDAK mereset countdown ke waktu awal!
          if (
            typeof newSisaDetik === 'number' &&
            newSisaDetik !== lastDbSisaDetikRef.current &&
            Math.abs(newSisaDetik - sisaDetikRef.current) > 15
          ) {
            const diffMin = Math.round((newSisaDetik - sisaDetikRef.current) / 60);
            lastDbSisaDetikRef.current = newSisaDetik;
            sisaDetikRef.current = newSisaDetik;
            lastTickMsRef.current = Date.now();
            setSisaDetik(newSisaDetik);
            // Gunakan banner dalam layar (BUKAN Alert.alert agar tidak memicu blur Android -> terblokir!)
            setExtraTimeNotice(
              diffMin > 0
                ? `Pengawas menambahkan waktu ujian sebesar +${diffMin} menit.`
                : 'Waktu ujian kamu telah disesuaikan oleh pengawas.'
            );
            setTimeout(() => setExtraTimeNotice(''), 6000);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'cbt_log_pelanggaran',
          filter: `sesi_id=eq.${sesiId}`,
        },
        (payload) => {
          const row = payload.new as any;
          if (row?.jenis_pelanggaran === 'pesan_pengawas' && row?.keterangan) {
            showProctorMessagePopup(row.keterangan, row.id);
          }
        }
      )
      .subscribe();

    // Broadcast Listener untuk respon instan dari pengawas (nama channel SAMA persis dengan Pengawas!)
    let examCmdChannel: any = null;
    if (jadwalId) {
      examCmdChannel = supabase
        .channel(`cbt_exam_cmd_${jadwalId}`)
        .on('broadcast', { event: 'student_block_status' }, ({ payload }: any) => {
          const matchSesi = payload?.sesiId && String(payload.sesiId) === String(sesiId);
          const matchSiswa = payload?.siswaId && String(payload.siswaId) === String(siswa?.id);
          if (matchSesi || matchSiswa) {
            if (payload.status === 'selesai') {
              handleProctorFinishRedirect();
              return;
            } else if (payload.status === 'diblokir' && !isBlockedRef.current) {
              const rsn = payload.reason || 'Diblokir oleh Pengawas Ruang';
              loadLatestBlockMeta(sesiId).then((meta) => {
                const nextNum = meta.count + (payload.reason ? 0 : 1);
                if (nextNum >= 4) {
                  handleAutoFinishOnFourthBlock(rsn);
                } else {
                  setBlockCount(Math.max(1, nextNum));
                  setBlockReason(rsn);
                  setBlockedAtMs(Date.now());
                  setIsBlocked(true);
                  isBlockedRef.current = true;
                  setSesi((prev: any) => ({ ...prev, status: 'diblokir' }));
                }
              });
            } else if (payload.status === 'mengerjakan') {
              // Sinyal eksplisit Buka Blokir dari Pengawas -> bersihkan pending block lokal juga
              pendingBlockSyncRef.current = null;
              clearPendingBlockLocal(sesiId);
              if (isBlockedRef.current || isPausedRef.current) {
                setIsBlocked(false);
                isBlockedRef.current = false;
                setIsPaused(false);
                setBlockedAtMs(null);
                setBlockCountdownSec(null);
                faceStrikesSinceUnlockRef.current = 0;
                consecutiveAnomalyCountRef.current = 0;
              }
              setSesi((prev: any) => ({ ...prev, status: 'mengerjakan' }));
            } else if (payload.status === 'dijeda') {
              handlePauseRedirect();
            }
          }
        })
        .on('broadcast', { event: 'dispensasi_revoked' }, ({ payload }: any) => {
          const matchSiswa = payload?.siswaId && String(payload.siswaId) === String(siswa?.id);
          if (matchSiswa) {
            verifyActiveEligibilityRef.current?.(true);
          }
        })
        .on('broadcast', { event: 'proctor_watching' }, () => {
          const now = Date.now();
          const wasIdle = now - lastProctorWatchingAtRef.current > 20000;
          lastProctorWatchingAtRef.current = now;
          if (wasIdle) {
            setTimeout(() => {
              triggerImmediateFeedRef.current?.();
            }, Math.floor(Math.random() * 2500));
          }
        })
        .on('broadcast', { event: 'add_extra_time' }, ({ payload }: any) => {
          const matchSesi = payload?.sesiId && String(payload.sesiId) === String(sesiId);
          const matchSiswa = payload?.siswaId && String(payload.siswaId) === String(siswa?.id);
          if ((matchSesi || matchSiswa) && typeof payload?.newSisa === 'number') {
            const diffMin = Math.round((payload.newSisa - sisaDetikRef.current) / 60);
            lastDbSisaDetikRef.current = payload.newSisa;
            sisaDetikRef.current = payload.newSisa;
            lastTickMsRef.current = Date.now();
            setSisaDetik(payload.newSisa);
            if (diffMin > 0) {
              setExtraTimeNotice(`Pengawas menambahkan waktu ujian sebesar +${diffMin} menit.`);
              setTimeout(() => setExtraTimeNotice(''), 6000);
            }
          }
        })
        .on('broadcast', { event: 'proctor_message' }, ({ payload }: any) => {
          const matchSesi = payload?.sesiId && String(payload.sesiId) === String(sesiId);
          const matchSiswa = payload?.siswaId && String(payload.siswaId) === String(siswa?.id);
          if (matchSesi || matchSiswa) {
            if (payload.message) {
              showProctorMessagePopup(payload.message, null);
            }
          }
        })
        .subscribe();
    }

    // Inisialisasi ID pesan terakhir yang sudah ada agar pesan lama tidak muncul ulang
    supabase
      .from('cbt_log_pelanggaran')
      .select('id')
      .eq('sesi_id', sesiId)
      .eq('jenis_pelanggaran', 'pesan_pengawas')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.id && lastDbMsgIdRef.current === 0) {
          lastDbMsgIdRef.current = Number(data.id);
        }
      });

    // Polling cadangan sinkronisasi status & pesan pengawas setiap 20-24 detik (perintah utama sudah 0ms via Broadcast/Realtime)
    const pollDelayMs = 20000 + Math.floor(Math.random() * 4000);
    const pollInterval = setInterval(async () => {
      try {
        const [{ data: latestSesi }, { data: latestMsg }] = await Promise.all([
          supabase
            .from('cbt_sesi_siswa')
            .select('id, status, total_pelanggaran, sisa_detik')
            .eq('id', sesiId)
            .maybeSingle(),
          supabase
            .from('cbt_log_pelanggaran')
            .select('id, keterangan')
            .eq('sesi_id', sesiId)
            .eq('jenis_pelanggaran', 'pesan_pengawas')
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        if (latestMsg?.id && latestMsg?.keterangan && Number(latestMsg.id) > lastDbMsgIdRef.current) {
          showProctorMessagePopup(latestMsg.keterangan, latestMsg.id);
        }

        if (latestSesi) {
          if (latestSesi.status === 'selesai') {
            handleProctorFinishRedirect();
            return;
          } else if (latestSesi.status === 'diblokir' && !isBlockedRef.current) {
            const meta = await loadLatestBlockMeta(latestSesi.id);
            setBlockCount(Math.max(1, meta.count));
            setBlockReason(meta.reason || 'Diblokir oleh Pengawas Ruang');
            setBlockedAtMs(meta.blockedAtMs || Date.now());
            setIsBlocked(true);
            isBlockedRef.current = true;
            setSesi((prev: any) => ({ ...prev, ...latestSesi }));
          } else if (latestSesi.status === 'mengerjakan' && isBlockedRef.current) {
            if (pendingBlockSyncRef.current) {
              // Blokir lokal belum selesai tersinkron ke DB -> ulangi sinkron, jangan buka blokir
              flushPendingBlockSyncRef.current?.();
            } else {
              setIsBlocked(false);
              isBlockedRef.current = false;
              setIsPaused(false);
              setBlockedAtMs(null);
              setBlockCountdownSec(null);
              faceStrikesSinceUnlockRef.current = 0;
              consecutiveAnomalyCountRef.current = 0;
              setSesi((prev: any) => ({ ...prev, ...latestSesi }));
            }
          } else if (latestSesi.status === 'dijeda') {
            handlePauseRedirect();
          }

          if (
            typeof latestSesi.sisa_detik === 'number' &&
            latestSesi.sisa_detik !== lastDbSisaDetikRef.current &&
            Math.abs(latestSesi.sisa_detik - sisaDetikRef.current) > 15
          ) {
            const diffMin = Math.round((latestSesi.sisa_detik - sisaDetikRef.current) / 60);
            lastDbSisaDetikRef.current = latestSesi.sisa_detik;
            sisaDetikRef.current = latestSesi.sisa_detik;
            lastTickMsRef.current = Date.now();
            setSisaDetik(latestSesi.sisa_detik);
            if (diffMin > 0) {
              setExtraTimeNotice(`Pengawas menambahkan waktu ujian sebesar +${diffMin} menit.`);
              setTimeout(() => setExtraTimeNotice(''), 6000);
            }
          }
        }
      } catch (_e) {}
    }, pollDelayMs);

    return () => {
      try {
        supabase.removeChannel(channel);
        if (examCmdChannel) supabase.removeChannel(examCmdChannel);
        clearInterval(pollInterval);
      } catch (_e) {}
    };
  }, [sesi?.id, jadwalId, siswa?.id]);

  // Handler Pemindaian & Verifikasi Kartu Siswa (+ Validasi Keuangan & Izin Kepsek)
  const handleBarcodeScanned = async (data: string) => {
    if (isVerifyingCardRef.current || isCardVerified) return;
    isVerifyingCardRef.current = true;
    setIsVerifyingCard(true);

    try {
      const rawData = String(data || '').trim();
      let extractedId = '';

      // 1. Coba dekripsi menggunakan AES SECRET_KEY (format Kartu Pelajar resmi SMP IT HM)
      try {
        const bytes = CryptoJS.AES.decrypt(rawData, SECRET_KEY);
        const decrypted = bytes.toString(CryptoJS.enc.Utf8);
        if (decrypted && decrypted !== 'NO-DATA') {
          extractedId = decrypted.trim();
        }
      } catch (_e) {}

      // 2. Coba parse format JSON jika kartu menyimpan objek data
      if (!extractedId) {
        try {
          const parsed = JSON.parse(rawData);
          extractedId = String(parsed.nipd || parsed.nisn || parsed.id || '').trim();
        } catch (_e) {}
      }

      // 3. Fallback jika QR berisi teks NIPD/NISN mentah
      if (!extractedId) {
        extractedId = rawData;
      }

      // Cocokkan terhadap data siswa yang sedang login
      const currentNipd = String(siswa?.nipd || '').trim();
      const currentNisn = String(siswa?.nisn || '').trim();
      const currentId = String(siswa?.id || '').trim();

      const isOwner = Boolean(
        (currentNipd && extractedId === currentNipd) ||
        (currentNisn && extractedId === currentNisn) ||
        (currentId && extractedId === currentId)
      );

      if (isOwner) {
        // Validasi Pelunasan Keuangan & Dispensasi Kepala Sekolah tepat setelah scan QR Kartu
        if (siswa?.id) {
          const elig = await checkSiswaCbtExamEligibility(siswa.id, {
            jadwalId: jadwal?.id || (Array.isArray(jadwalId) ? jadwalId[0] : jadwalId),
            namaUjian: jadwal?.nama_ujian,
            jenisUjian: jadwal?.jenis_ujian,
            tanggalUjian: jadwal?.tanggal_ujian,
          });
          if (!elig.isEligible) {
            const msg =
              elig.reason === 'CHECK_ERROR'
                ? elig.errorMessage || 'Gagal memverifikasi status administrasi keuangan. Periksa koneksi internet dan coba lagi.'
                : `Kartu pelajar terverifikasi, namun administrasi keuangan kamu belum lunas (Sisa tunggakan: Rp ${(elig.sisaTunggakan || 0).toLocaleString('id-ID')}).\n\nHanya siswa yang sudah lunas atau memiliki izin resmi Kepala Sekolah yang dapat mengikuti ujian CBT.`;
            Alert.alert(
              elig.reason === 'CHECK_ERROR' ? 'Gagal Memverifikasi Akses' : 'Akses Ujian Ditolak',
              msg,
              [
                {
                  text: 'Kembali',
                  onPress: () => {
                    isVerifyingCardRef.current = false;
                    setIsVerifyingCard(false);
                    if (elig.reason !== 'CHECK_ERROR') {
                      isLeavingSafelyRef.current = true;
                      router.replace('/cbt-jadwal-siswa' as any);
                    }
                  },
                },
              ]
            );
            return;
          }
        }

        setIsCardVerified(true);
        Alert.alert(
          'Identitas Terverifikasi!',
          `Kartu Pelajar atas nama ${siswa?.nama || 'Kamu'} terverifikasi sah. Silakan melanjutkan ke lembar ujian.`,
          [
            {
              text: 'Lanjutkan',
              onPress: () => {
                isVerifyingCardRef.current = false;
                setIsVerifyingCard(false);
                if (isResumingRef.current) {
                  setCurrentStep('soal');
                } else {
                  setCurrentStep('beranda');
                }
              }
            }
          ]
        );
      } else {
        Alert.alert(
          'Verifikasi Gagal!',
          `Kartu yang dipindai BUKAN milik akun kamu (${siswa?.nama || 'Siswa'}).\n\nAnda tidak dapat mengerjakan soal ujian ini dengan kartu milik orang lain.`,
          [
            {
              text: 'Pindai Ulang',
              onPress: () => {
                isVerifyingCardRef.current = false;
                setIsVerifyingCard(false);
              }
            }
          ]
        );
      }
    } catch (err: any) {
      Alert.alert('Gagal Memindai', 'Format kartu tidak valid atau tidak terbaca.', [
        {
          text: 'Coba Lagi',
          onPress: () => {
            isVerifyingCardRef.current = false;
            setIsVerifyingCard(false);
          }
        }
      ]);
    }
  };
  handleBarcodeScannedRef.current = handleBarcodeScanned;

  const strictEndTriggeredRef = useRef(false);

  // Sinkronisasi realtime cbt_pengaturan_ujian (mis. waktu_mulai_fleksibel & waktu_selesai_fleksibel)
  useEffect(() => {
    const settingsChannel = supabase
      .channel('cbt_pengaturan_ujian_live_mob')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cbt_pengaturan_ujian' },
        (payload: any) => {
          if (payload?.new) {
            setSettingsUjian((prev: any) => {
              const next = mergeExamTimeSettings(prev || DEFAULT_PENGATURAN_UJIAN, payload.new);
              settingsUjianRef.current = next;
              return next;
            });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(settingsChannel);
    };
  }, []);

  // Penjaga batas waktu penyelesaian otomatis real-time:
  // - Mode fleksibel (`waktu_selesai_fleksibel = true`)  -> selesai otomatis saat pergantian hari pukul 18.00 WIB.
  // - Mode ketat (`waktu_selesai_fleksibel = false`)     -> selesai serentak tepat pada `jam_selesai` jadwal.
  useEffect(() => {
    if (currentStep !== 'soal' || !sesi?.id || !jadwal) return;

    const checkFinishDeadline = () => {
      if (strictEndTriggeredRef.current || isSubmittingRef.current || isLeavingSafelyRef.current) return;
      const activeJ = jadwalRef.current || jadwal;
      const deadlineEval = resolveSessionFinishDeadline(
        sesi,
        activeJ,
        settingsUjianRef.current
      );
      if (deadlineEval.isExpired) {
        strictEndTriggeredRef.current = true;
        if (timerRef.current) clearInterval(timerRef.current);
        const jamSelesaiStr = String(activeJ?.jam_selesai || '').slice(0, 5);
        const msg = deadlineEval.waktuSelesaiFleksibel
          ? 'Batas pergantian hari pelaksanaan ujian (18.00 WIB) telah tiba.\n\nSesi ujian otomatis diselesaikan dan jawaban yang tersimpan dikumpulkan.'
          : `Waktu jadwal ujian (${deadlineEval.sessionOpDateStr} s.d. ${jamSelesaiStr} WIB) telah berakhir.\n\nPengaturan "Waktu Selesai Fleksibel" nonaktif (mode ketat) sehingga ujian otomatis diselesaikan serentak tepat pada jam selesai.`;
        finalizeSubmissionRef.current?.(true, msg);
      }
    };

    checkFinishDeadline();
    const deadlineInterval = setInterval(checkFinishDeadline, 1000);
    return () => clearInterval(deadlineInterval);
  }, [currentStep, sesi, jadwal, settingsUjian]);

  // Countdown Timer Deklaratif Berbasis Timestamp (selalu aktif saat tahap soal, tidak pernah macet/reset, auto-save 10 detik)
  useEffect(() => {
    const isGlobalTimerPaused = Boolean(settingsUjian?.hentikan_timer);
    if (currentStep !== 'soal' || isPaused || isBlocked || isGlobalTimerPaused || !sesi?.id) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      lastTickMsRef.current = null;
      return;
    }

    lastTickMsRef.current = Date.now();
    lastSavedTickAtRef.current = Date.now();
    if (timerRef.current) clearInterval(timerRef.current);

    timerRef.current = setInterval(() => {
      if (
        settingsUjianRef.current?.hentikan_timer ||
        isBlockedRef.current ||
        isPausedRef.current ||
        isLeavingSafelyRef.current ||
        isSubmittingRef.current ||
        proctorFinishHandledRef.current
      ) {
        lastTickMsRef.current = Date.now();
        return;
      }

      const now = Date.now();
      const prevMs = lastTickMsRef.current || now;
      const elapsedSec = Math.floor((now - prevMs) / 1000);
      if (elapsedSec <= 0) return;
      lastTickMsRef.current = prevMs + elapsedSec * 1000;

      const currentSec = sisaDetikRef.current;
      if (currentSec <= 0) {
        clearInterval(timerRef.current);
        timerRef.current = null;
        return;
      }

      const nextSec = Math.max(0, currentSec - elapsedSec);
      sisaDetikRef.current = nextSec;
      setSisaDetik(nextSec);

      if (nextSec <= 0) {
        clearInterval(timerRef.current);
        timerRef.current = null;
        handleAutoSubmit();
        return;
      }

      // Auto-save sisa_detik berkala setiap 60-70 detik (dengan jitter acak agar tidak menembak DB serentak)
      const curSesiId = sesiRef.current?.id;
      if (curSesiId && now - lastSavedTickAtRef.current >= timerSaveIntervalMsRef.current) {
        lastSavedTickAtRef.current = now;
        syncSisaDetikToDb(curSesiId, nextSec);
      }
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const curSesiId = sesiRef.current?.id;
      if (curSesiId && sisaDetikRef.current > 0 && !proctorFinishHandledRef.current && !isSubmittingRef.current) {
        syncSisaDetikToDb(curSesiId, sisaDetikRef.current);
      }
    };
  }, [currentStep, isPaused, isBlocked, settingsUjian?.hentikan_timer, sesi?.id]);

  const isSecureKeyboardActive = Boolean(
    settingsUjian?.gunakan_keyboard_aman || activeBankKeyboardAman
  );

  const persistUnsyncedAnswerQueue = async () => {
    const activeSesi = sesiRef.current;
    if (!activeSesi?.id) return;
    const key = `cbt_unsynced_answers_${activeSesi.id}`;
    const items = failedAnswerQueueRef.current || {};
    const count = Object.keys(items).length;
    setUnsyncedAnswerCount(count);
    try {
      if (count === 0) {
        await AsyncStorage.removeItem(key);
      } else {
        await AsyncStorage.setItem(
          key,
          JSON.stringify({
            sessionStartIso: activeSesi.waktu_mulai || '',
            items,
          })
        );
      }
    } catch (_e) {}
  };

  const syncAnswerPayloadsToDb = async (payloads: any[]) => {
    if (!Array.isArray(payloads) || payloads.length === 0 || isSubmittingRef.current) return;
    // Tandai dulu ke antrean lokal agar tidak hilang jika aplikasi tertutup sebelum response selesai
    payloads.forEach((p) => {
      if (p?.soal_id !== undefined && p?.soal_id !== null) {
        failedAnswerQueueRef.current[String(p.soal_id)] = p;
      }
    });
    persistUnsyncedAnswerQueue();

    try {
      const { error } = await supabase
        .from('cbt_jawaban_siswa')
        .upsert(payloads, { onConflict: 'sesi_id,soal_id' });

      if (error) throw error;

      // Hapus dari antrean hanya jika tidak ada edit lebih baru saat request berlangsung
      payloads.forEach((p) => {
        const k = String(p.soal_id);
        const queued = failedAnswerQueueRef.current[k];
        if (queued && queued.updated_at === p.updated_at) {
          delete failedAnswerQueueRef.current[k];
        }
      });
      persistUnsyncedAnswerQueue();
    } catch (_err) {
      // Tetap simpan di antrean agar dikirim ulang otomatis oleh retry timer
      persistUnsyncedAnswerQueue();
    }
  };

  const flushFailedAnswerQueue = async () => {
    if (answerRetryInFlightRef.current || isSubmittingRef.current) return;
    const queuedList = Object.values(failedAnswerQueueRef.current || {});
    if (queuedList.length === 0) return;

    answerRetryInFlightRef.current = true;
    try {
      const { error } = await supabase
        .from('cbt_jawaban_siswa')
        .upsert(queuedList, { onConflict: 'sesi_id,soal_id' });

      if (!error) {
        queuedList.forEach((p: any) => {
          const k = String(p.soal_id);
          const current = failedAnswerQueueRef.current[k];
          if (current && current.updated_at === p.updated_at) {
            delete failedAnswerQueueRef.current[k];
          }
        });
        persistUnsyncedAnswerQueue();
      }
    } catch (_e) {
      // Akan dicoba ulang pada siklus berikutnya
    } finally {
      answerRetryInFlightRef.current = false;
    }
  };

  const clearPendingAnswerSyncs = () => {
    Object.values(answerSyncTimersRef.current || {}).forEach((t) => clearTimeout(t));
    answerSyncTimersRef.current = {};
    pendingAnswerSyncRef.current = {};
  };

  const flushPendingAnswerSyncs = () => {
    const entries = Object.values(pendingAnswerSyncRef.current || {});
    clearPendingAnswerSyncs();
    if (entries.length > 0 && !isSubmittingRef.current) {
      syncAnswerPayloadsToDb(entries);
    } else if (Object.keys(failedAnswerQueueRef.current || {}).length > 0 && !isSubmittingRef.current) {
      flushFailedAnswerQueue();
    }
  };

  // Auto-retry berkala tiap 8 detik khusus bila ada jawaban yang sempat gagal tersinkron (0 query bila lancar)
  useEffect(() => {
    if (currentStep !== 'soal' || !sesi?.id) return;
    const retryInterval = setInterval(() => {
      if (Object.keys(failedAnswerQueueRef.current || {}).length > 0) {
        flushFailedAnswerQueue();
      }
    }, 8000);
    return () => clearInterval(retryInterval);
  }, [currentStep, sesi?.id]);

  // Reset posisi kursor saat pindah nomor, flush ketikan tertunda, & pastikan keyboard sistem tidak terbuka saat mode Keyboard Aman aktif
  useEffect(() => {
    flushPendingAnswerSyncs();
    setTextSelection(null);
    if (isSecureKeyboardActive) {
      Keyboard.dismiss();
      const s = soalList[currentIndex];
      if (s && (s.jenis_soal === 'isian' || s.jenis_soal === 'esai')) {
        setSecureKeyboardExpanded(true);
      }
    }
  }, [currentIndex, isSecureKeyboardActive]);

  useEffect(() => {
    return () => {
      flushPendingAnswerSyncs();
      if (inputSecurityTimerRef.current) {
        clearTimeout(inputSecurityTimerRef.current);
      }
    };
  }, []);

  const triggerInputSecurityWarning = (reason: string) => {
    setInputSecurityWarning(reason);
    if (inputSecurityTimerRef.current) {
      clearTimeout(inputSecurityTimerRef.current);
    }
    inputSecurityTimerRef.current = setTimeout(() => {
      setInputSecurityWarning('');
    }, 6500);

    const now = Date.now();
    const activeSesi = sesiRef.current;
    if (activeSesi?.id && now - lastInputViolationLogAtRef.current >= 6000) {
      lastInputViolationLogAtRef.current = now;
      supabase
        .from('cbt_log_pelanggaran')
        .insert({
          sesi_id: activeSesi.id,
          jenis_pelanggaran: 'terjemahan_keyboard',
          durasi_detik: 0,
          keterangan: reason,
        })
        .then(() => {});
    }
  };

  // Handler Ganti Jawaban (PG langsung sync; ketikan Isian/Esai di-debounce 800ms agar hemat >90% request DB)
  const handleAnswerChange = async (val: string, options?: { debounce?: boolean }) => {
    const currSoal = soalList[currentIndex];
    const activeSesi = sesiRef.current || sesi;
    if (!currSoal || !activeSesi) return;

    const currentObj = jawabanMap[currSoal.id] || { jawaban: '', is_ragu: false };
    const updatedObj = { ...currentObj, jawaban: val };

    const newMap = { ...jawabanMap, [currSoal.id]: updatedObj };
    setJawabanMap(newMap);

    // 1. Simpan Lokal Instan & Background Sync ke Supabase hanya jika Mode Berkelanjutan aktif
    if (activeBankModeBerkelanjutanRef.current) {
      await AsyncStorage.setItem(`cbt_answers_${activeSesi.id}`, JSON.stringify(newMap));

      const soalKey = String(currSoal.id);
      const rowPayload = {
        sesi_id: activeSesi.id,
        soal_id: currSoal.id,
        jawaban_siswa: val,
        is_ragu: updatedObj.is_ragu,
        updated_at: new Date().toISOString(),
      };

      // 2. Background Sync ke Supabase dengan antrean retry otomatis (Debounce 800ms untuk ketikan teks, langsung untuk PG)
      if (options?.debounce) {
        pendingAnswerSyncRef.current[soalKey] = rowPayload;
        if (answerSyncTimersRef.current[soalKey]) {
          clearTimeout(answerSyncTimersRef.current[soalKey]);
        }
        answerSyncTimersRef.current[soalKey] = setTimeout(() => {
          const payloadToSend = pendingAnswerSyncRef.current[soalKey];
          delete pendingAnswerSyncRef.current[soalKey];
          delete answerSyncTimersRef.current[soalKey];
          if (payloadToSend && !isSubmittingRef.current) {
            syncAnswerPayloadsToDb([payloadToSend]);
          }
        }, 800);
      } else {
        if (answerSyncTimersRef.current[soalKey]) {
          clearTimeout(answerSyncTimersRef.current[soalKey]);
          delete answerSyncTimersRef.current[soalKey];
          delete pendingAnswerSyncRef.current[soalKey];
        }
        syncAnswerPayloadsToDb([rowPayload]);
      }
    }
  };

  // Handler input teks dengan deteksi suntikan terjemahan / clipboard burst + batas kata Jawaban Singkat + debounce DB 800ms
  const handleGuardedTextChange = (nextVal: string) => {
    const currSoal = soalList[currentIndex];
    if (!currSoal) return;
    const prevVal = jawabanMap[currSoal.id]?.jawaban || '';
    const check = evaluateTextInputBurst(prevVal, nextVal);
    if (check.blocked) {
      triggerInputSecurityWarning(check.reason);
      return;
    }
    let finalVal = nextVal;
    if (currSoal.jenis_soal === 'isian') {
      const policy = resolveSoalPolicySettings(settingsUjianRef.current || settingsUjian);
      const limited = enforceMaxWordsInput(nextVal, policy.maxIsianWords);
      finalVal = limited.text;
    }
    handleAnswerChange(finalVal, { debounce: true });
  };

  // Handler pengetikan dari Keyboard Aman internal aplikasi (terpercaya, sadar kursor, batas kata Jawaban Singkat, & debounce DB 800ms)
  const handleSecureKeyboardAction = (action: SecureKeyAction) => {
    const currSoal = soalList[currentIndex];
    if (!currSoal) return;
    const prevVal = jawabanMap[currSoal.id]?.jawaban || '';
    const { nextText, nextSelection } = applySecureKeyAction(
      prevVal,
      textSelection,
      action,
      currSoal.jenis_soal === 'esai'
    );
    let finalText = nextText;
    let finalSel = nextSelection;
    if (currSoal.jenis_soal === 'isian') {
      const policy = resolveSoalPolicySettings(settingsUjianRef.current || settingsUjian);
      const limited = enforceMaxWordsInput(nextText, policy.maxIsianWords);
      if (limited.exceeded) {
        finalText = limited.text;
        finalSel = { start: finalText.length, end: finalText.length };
      }
    }
    setTextSelection(finalSel);
    handleAnswerChange(finalText, { debounce: true });
  };

  // Handler Toggle Ragu-Ragu
  const handleToggleRagu = async () => {
    const currSoal = soalList[currentIndex];
    if (!currSoal || !sesi) return;

    const currentObj = jawabanMap[currSoal.id] || { jawaban: '', is_ragu: false };
    const updatedObj = { ...currentObj, is_ragu: !currentObj.is_ragu };

    const newMap = { ...jawabanMap, [currSoal.id]: updatedObj };
    setJawabanMap(newMap);

    if (activeBankModeBerkelanjutanRef.current) {
      await AsyncStorage.setItem(`cbt_answers_${sesi.id}`, JSON.stringify(newMap));

      syncAnswerPayloadsToDb([
        {
          sesi_id: sesi.id,
          soal_id: currSoal.id,
          jawaban_siswa: updatedObj.jawaban,
          is_ragu: updatedObj.is_ragu,
          updated_at: new Date().toISOString(),
        },
      ]);
    }
  };

  // Submit Ujian
  const handleAutoSubmit = () => {
    Alert.alert('Waktu Habis!', 'Waktu pengerjaan ujian telah berakhir. Lembar jawaban kamu otomatis dikumpulkan.', [
      { text: 'OK', onPress: () => finalizeSubmission(true) }
    ]);
  };

  const finalizeSubmission = async (isAuto = false, autoReasonMsg = '') => {
    const activeSesi = sesiRef.current || sesi;
    const activeSoalList = soalListRef.current?.length > 0 ? soalListRef.current : soalList;
    const activeJawabanMap = Object.keys(jawabanMapRef.current || {}).length > 0 ? jawabanMapRef.current : jawabanMap;
    const activeJadwal = jadwalRef.current || jadwal;

    if (!activeSesi?.id || isSubmittingRef.current) return;

    // Validasi waktu kemunculan tombol selesai (tampilkan_tombol_selesai_menit: N menit terakhir; 0 = selalu aktif)
    const batasMenitTerakhir = Number(settingsUjianRef.current?.tampilkan_tombol_selesai_menit ?? 15);
    if (!isAuto && batasMenitTerakhir > 0 && sisaDetikRef.current > batasMenitTerakhir * 60) {
      const sisaTunggu = Math.max(1, Math.ceil((sisaDetikRef.current - batasMenitTerakhir * 60) / 60));
      setShowConfirmModal(false);
      setExtraTimeNotice(
        `Tombol Selesai baru diizinkan aktif pada ${batasMenitTerakhir} menit terakhir ujian (sekitar ${sisaTunggu} menit lagi).`
      );
      setTimeout(() => setExtraTimeNotice(''), 5000);
      return;
    }

    // Larang mengumpulkan jika Wajib Dijawab aktif dan masih ada butir soal yang belum dikerjakan
    if (!isAuto && activeBankWajibDijawabRef.current && stats.unanswered > 0) {
      setShowConfirmModal(false);
      Alert.alert(
        'Soal Belum Lengkap!',
        `Masih ada ${stats.unanswered} dari ${stats.total} butir soal yang belum kamu kerjakan. Kamu wajib menjawab seluruh butir soal sebelum mengumpulkan ujian.`
      );
      return;
    }

    // Larang mengumpulkan jika masih ada soal yang terceklis ragu-ragu
    if (!isAuto && stats.ragu > 0) {
      setShowConfirmModal(false);
      Alert.alert(
        'Tidak Dapat Mengumpulkan!',
        `Kamu masih memiliki ${stats.ragu} butir soal yang ditandai ragu-ragu. Harap periksa dan hilangkan tanda centang ragu-ragu terlebih dahulu sebelum mengumpulkan ujian.`
      );
      return;
    }

    // Batalkan seluruh antrean auto-save ketikan agar tidak menimpa hasil koreksi final
    clearPendingAnswerSyncs();

    isSubmittingRef.current = true;
    isLeavingSafelyRef.current = true;
    setIsSubmitting(true);

    try {
      if (timerRef.current) clearInterval(timerRef.current);

      // Jeda acak ringan (0 - 2,8 detik) khusus auto-submit serentak agar 113+ perangkat tidak menembak DB di milidetik sama
      if (isAuto) {
        const jitterMs = Math.floor(Math.random() * 2800);
        await new Promise((r) => setTimeout(r, jitterMs));
      }

      // Item 3: Simpan Tanda Tangan Daftar Hadir Siswa jika tersedia (dengan retry)
      if (!isAuto && studentSignSvg) {
        try {
          await runSupabaseMutationWithRetry(
            () =>
              supabase.from('cbt_log_pelanggaran').insert({
                sesi_id: activeSesi.id,
                jenis_pelanggaran: 'tanda_tangan_hadir_siswa',
                durasi_detik: 0,
                keterangan: studentSignSvg,
              }),
            2
          );
        } catch (_signErr) {}
      }

      // Hitung skor per jenis soal (PG, Isian Singkat, Esai) & kumpulkan ke 1 array bulk upsert
      let totalSkorPg = 0;
      let totalBobotPg = 0;
      let countPg = 0;

      let totalSkorIsian = 0;
      let totalBobotIsian = 0;
      let countIsian = 0;

      let totalSkorEsai = 0;
      let totalBobotEsai = 0;
      let countEsai = 0;
      const wrongNumbers: number[] = [];
      const upsertRows: any[] = [];
      const nowIso = new Date().toISOString();

      // Kumpulkan seluruh butir Jawaban Singkat ('isian') & Esai ('esai') untuk 1x batch koreksi AI Semantik
      const aiBatchItems: BatchGradingInputItem[] = [];
      for (const soal of activeSoalList) {
        if (soal.jenis_soal === 'isian' || soal.jenis_soal === 'esai') {
          aiBatchItems.push({
            itemId: String(soal.id),
            soalId: soal.id,
            jenisSoal: soal.jenis_soal,
            questionText: soal.pertanyaan || '',
            keyAnswer: soal.kunci_jawaban || '',
            rubricText: soal.rubrik_esai || '',
            studentAnswer: (activeJawabanMap[soal.id]?.jawaban || '').trim(),
            maxScore: Number(soal.bobot_nilai) || 1,
          });
        }
      }

      const aiBatchRes =
        aiBatchItems.length > 0
          ? await evaluateAnswersBatchWithAI(aiBatchItems, {
              timeoutMs: 12000,
              subjectName: activeJadwal?.data_mapel?.nama_mapel || activeJadwal?.nama_ujian || '',
            })
          : null;

      for (let idx = 0; idx < activeSoalList.length; idx++) {
        const soal = activeSoalList[idx];
        const displayNomor = idx + 1;
        const userAns = (activeJawabanMap[soal.id]?.jawaban || '').trim();
        const bobot = Number(soal.bobot_nilai) || 1;

        if (soal.jenis_soal === 'pg') {
          countPg++;
          totalBobotPg += bobot;
          const keyAns = (soal.kunci_jawaban || '').trim();
          const isBenar = userAns !== '' && userAns.toUpperCase() === keyAns.toUpperCase();
          const skor = isBenar ? bobot : 0;
          totalSkorPg += skor;
          if (!isBenar) wrongNumbers.push(displayNomor);

          upsertRows.push({
            sesi_id: activeSesi.id,
            soal_id: soal.id,
            jawaban_siswa: userAns,
            is_benar: isBenar,
            skor_ai: skor,
            feedback_ai: null,
            skor_final_guru: skor,
            status_koreksi: 'otomatis_ai',
            updated_at: nowIso,
          });
        } else if (soal.jenis_soal === 'isian') {
          countIsian++;
          totalBobotIsian += bobot;
          const evalRes =
            aiBatchRes?.resultsMap?.get(String(soal.id)) ||
            evaluateShortAnswer(userAns, soal.kunci_jawaban || '', bobot);
          totalSkorIsian += evalRes.score;
          if (!evalRes.isCorrect) wrongNumbers.push(displayNomor);

          upsertRows.push({
            sesi_id: activeSesi.id,
            soal_id: soal.id,
            jawaban_siswa: userAns,
            is_benar: evalRes.isCorrect,
            skor_ai: evalRes.score,
            feedback_ai: evalRes.feedback || null,
            skor_final_guru: evalRes.score,
            status_koreksi: 'otomatis_ai',
            updated_at: nowIso,
          });
        } else if (soal.jenis_soal === 'esai') {
          countEsai++;
          totalBobotEsai += bobot;
          const evalRes =
            aiBatchRes?.resultsMap?.get(String(soal.id)) ||
            evaluateEssayLocalFallback({
              rubricText: soal.rubrik_esai || '',
              studentAnswer: userAns,
              maxScore: bobot,
            });
          totalSkorEsai += evalRes.score;
          const isEsaiCukup =
            typeof evalRes.isCorrect === 'boolean'
              ? evalRes.isCorrect
              : Number(evalRes.score || 0) >= bobot * 0.6;
          if (!isEsaiCukup) wrongNumbers.push(displayNomor);

          upsertRows.push({
            sesi_id: activeSesi.id,
            soal_id: soal.id,
            jawaban_siswa: userAns,
            is_benar: isEsaiCukup,
            skor_ai: evalRes.score,
            feedback_ai: evalRes.feedback || null,
            skor_final_guru: evalRes.score,
            status_koreksi: 'otomatis_ai',
            updated_at: nowIso,
          });
        }
      }

      // 1x Bulk Upsert untuk seluruh jawaban (40x lebih ringan saat 113+ siswa submit serentak!) + Auto-Retry 3x
      if (upsertRows.length > 0) {
        await runSupabaseMutationWithRetry(
          () =>
            supabase
              .from('cbt_jawaban_siswa')
              .upsert(upsertRows, { onConflict: 'sesi_id,soal_id' }),
          3
        );
      }

      // Terapkan kalkulasi terstandarisasi dengan pemisahan jenis & skema konversi (prioritas Bank Soal siswa)
      const skema = resolveCbtSkemaKonversi({
        bankSkema: activeBankSkemaRef.current,
        jadwalBankSkema: activeJadwal?.cbt_bank_soal?.skema_konversi,
        jadwalSkema: activeJadwal?.skema_konversi,
      });
      const mapelKkm =
        activeMapelKkmRef.current ??
        (await fetchMapelKkm(supabase, activeJadwal?.mapel_id, DEFAULT_CBT_KKM));
      activeMapelKkmRef.current = mapelKkm;
      const scoreResult = calculateCbtFinalScore({
        skorPg: totalSkorPg,
        maxBobotPg: totalBobotPg,
        countPg: countPg,

        skorIsian: totalSkorIsian,
        maxBobotIsian: totalBobotIsian,
        countIsian: countIsian,

        skorEsai: totalSkorEsai,
        maxBobotEsai: totalBobotEsai,
        countEsai: countEsai,

        skemaKonversi: skema,
        kkm: mapelKkm,
      });

      const isRemedialSession = Boolean(activeSesi?.is_remedial || examMode === 'remedial');
      const isSusulanSession = Boolean(activeSesi?.is_susulan || examMode === 'susulan');
      const answeredCount = countAnsweredQuestions(upsertRows);
      let specialScoreInfo = null;
      if (isRemedialSession || isSusulanSession) {
        const minPassInfo = await fetchMinRegularPassingScore(supabase, {
          jadwalId: activeJadwal?.id || (Array.isArray(jadwalId) ? jadwalId[0] : jadwalId),
          siswaId: activeSesi?.siswa_id || siswa?.id,
          siswaKelas: siswa?.kelas || '',
          kkm: mapelKkm,
        });
        specialScoreInfo = applyRemedialSusulanScoreRule({
          rawAverage: scoreResult.rawAverage,
          fallbackScore: scoreResult.finalScore,
          answeredCount,
          kkm: mapelKkm,
          minPassingScore: minPassInfo.minPassingScore,
          minPassingScope: minPassInfo.scope,
          isRemedial: isRemedialSession,
          isSusulan: isSusulanSession,
          baseScore: extractRemedialBaseScore(activeSesi?.catatan_pengawas),
        });
      }
      const finalNilai = specialScoreInfo ? specialScoreInfo.finalScore : scoreResult.finalScore;

      // Update status sesi menjadi selesai dengan Auto-Retry 3x
      await runSupabaseMutationWithRetry(
        () =>
          supabase
            .from('cbt_sesi_siswa')
            .update({
              status: 'selesai',
              waktu_selesai: new Date().toISOString(),
              sisa_detik: 0,
              skor_pg: totalSkorPg,
              skor_isian: totalSkorIsian,
              skor_esai: totalSkorEsai,
              nilai_akhir: finalNilai,
              ...(isRemedialSession ? { is_remedial: true } : {}),
              ...(isSusulanSession ? { is_susulan: true } : {}),
            })
            .eq('id', activeSesi.id),
        3
      );

      // Bersihkan local storage HANYA setelah server memastikan status selesai tersimpan
      await AsyncStorage.removeItem(`cbt_answers_${activeSesi.id}`);
      await AsyncStorage.removeItem(`cbt_unsynced_answers_${activeSesi.id}`);
      failedAnswerQueueRef.current = {};
      setUnsyncedAnswerCount(0);

      // Bangun ringkasan hasil sesuai pengaturan tampilkan_hasil, tampilkan_ranking, tampilkan_kesalahan
      const curSet = settingsUjianRef.current || settingsUjian || DEFAULT_PENGATURAN_UJIAN;
      const resultLines: string[] = [];
      if (curSet.tampilkan_hasil) {
        const isLulus = Number(finalNilai) >= mapelKkm;
        const modeTitleLabel = isRemedialSession
          ? 'Nilai Akhir Remedial'
          : isSusulanSession
          ? 'Nilai Akhir Susulan'
          : 'Nilai Akhir Kamu';
        resultLines.push(`${modeTitleLabel}: ${Number(finalNilai).toFixed(1)}`);
        resultLines.push(`Status: ${isLulus ? 'LULUS' : 'BELUM TUNTAS'} (KKM Mapel: ${mapelKkm})`);
        if (specialScoreInfo?.zeroAnswersFallback) {
          resultLines.push(
            `Catatan: Tidak ada jawaban yang diisi.${isRemedialSession && specialScoreInfo.baseScore !== null ? ` Nilai awal (${specialScoreInfo.baseScore.toFixed(1)}) tetap dipertahankan.` : ''}`
          );
        } else if (
          specialScoreInfo?.appliedCompression &&
          specialScoreInfo.lowerBound !== null &&
          specialScoreInfo.upperBound !== null
        ) {
          resultLines.push(
            `Catatan: Nilai ${isRemedialSession ? 'remedial' : 'susulan'} disesuaikan pada rentang ${specialScoreInfo.lowerBound.toFixed(2)} – ${specialScoreInfo.upperBound.toFixed(2)} (di atas KKM & tidak melebihi nilai terkecil siswa lulus reguler).`
          );
        }
      }
      if (curSet.tampilkan_ranking && jadwalId) {
        try {
          const [{ data: finishedRows }, { data: allKelasRows }] = await Promise.all([
            supabase
              .from('cbt_sesi_siswa')
              .select('siswa_id, nilai_akhir')
              .eq('jadwal_id', jadwalId)
              .eq('status', 'selesai'),
            supabase.from('data_kelas').select('id, nama_kelas, tingkat'),
          ]);
          const rows = finishedRows || [];
          const pIds = Array.from(new Set(rows.map((r: any) => r.siswa_id).filter(Boolean)));
          const participantMetaMap = new Map<string, ParticipantRankMeta>();
          if (pIds.length > 0) {
            const { data: pSiswa } = await supabase
              .from('data_siswa')
              .select('id, kelas, status_keaktifan')
              .in('id', pIds);
            (pSiswa || []).forEach((s: any) =>
              participantMetaMap.set(String(s.id), {
                kelas: (s.kelas || '').trim(),
                aktif: isActiveStudentRow(s),
              })
            );
          }
          const rankSummary = computeStudentExamRanks({
            mySiswaId: siswa?.id,
            myScore: Number(finalNilai ?? 0),
            myKelasNama: siswa?.kelas,
            jadwalKelasId: jadwal?.kelas_id ?? null,
            finishedRows: rows,
            participantMetaMap,
            allKelasRows: allKelasRows || [],
          });
          if (rankSummary) {
            resultLines.push(
              `Peringkat Rombel (${rankSummary.rombelLabel}): #${rankSummary.rombelRank} dari ${rankSummary.rombelTotal} siswa`
            );
            if (rankSummary.angkatanRank !== null) {
              resultLines.push(
                `Peringkat ${rankSummary.angkatanLabel}: #${rankSummary.angkatanRank} dari ${rankSummary.angkatanTotal} siswa`
              );
            }
          }
        } catch (_rankErr) {}
      }
      if (curSet.tampilkan_kesalahan) {
        resultLines.push(
          wrongNumbers.length > 0
            ? `Nomor Soal Salah (${wrongNumbers.length} butir): No. ${wrongNumbers.join(', ')}`
            : 'Evaluasi Butir: Tidak ada jawaban yang salah (Sempurna!).'
        );
      }
      const extraResultText = resultLines.length > 0 ? `\n\n${resultLines.join('\n')}` : '';

      setShowConfirmModal(false);
      if (isAuto) {
        if (autoReasonMsg || extraResultText) {
          Alert.alert(
            'Ujian Diselesaikan Otomatis',
            `${autoReasonMsg || 'Lembar jawaban kamu telah berhasil disimpan otomatis.'}${extraResultText}`,
            [{ text: 'Kembali ke Jadwal', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }],
            { cancelable: false }
          );
        } else {
          router.replace('/cbt-jadwal-siswa' as any);
        }
      } else {
        Alert.alert(
          'Ujian Selesai!',
          `Alhamdulillah, lembar jawaban kamu telah berhasil diserahkan ke server.${extraResultText}`,
          [{ text: 'Kembali ke Beranda', onPress: () => router.replace('/cbt-jadwal-siswa' as any) }]
        );
      }
    } catch (err: any) {
      isLeavingSafelyRef.current = false;
      if (!isAuto) {
        Alert.alert(
          'Koneksi Padat / Terputus',
          'Gagal mengirim jawaban ke server setelah 3 kali percobaan. Jangan khawatir, seluruh jawaban kamu tetap aman tersimpan di HP ini. Tunggu beberapa detik lalu tekan Kumpulkan kembali atau hubungi pengawas.'
        );
      } else {
        throw err;
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };
  finalizeSubmissionRef.current = finalizeSubmission;

  // Format Timer
  const formatTime = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hours > 0) {
      return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Hitung statistik jawaban
  const stats = useMemo(() => {
    let answeredCount = 0;
    let raguCount = 0;
    soalList.forEach(s => {
      const item = jawabanMap[s.id];
      if (item?.jawaban && item.jawaban.trim() !== '') answeredCount++;
      if (item?.is_ragu) raguCount++;
    });
    return {
      total: soalList.length,
      answered: answeredCount,
      unanswered: soalList.length - answeredCount,
      ragu: raguCount
    };
  }, [soalList, jawabanMap]);

  const currentSoal = soalList[currentIndex];
  const currentAnswer = currentSoal ? jawabanMap[currentSoal.id] : null;

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#3740A1" />
        <Text style={styles.loadingTitle}>Mempersiapkan Lembar Ujian...</Text>
        <Text style={styles.loadingSub}>Memeriksa koneksi aman & sinkronisasi data</Text>
      </View>
    );
  }

  // =========================================================================
  // HALAMAN TERBLOKIR: JIKA DIBLOKIR LANGSUNG TAMPILKAN LAYAR TERBLOKIR
  // =========================================================================
  if (isBlocked || sesi?.status === 'diblokir') {
    return (
      <View style={styles.stepContainerDark}>
        <View style={styles.stepHeaderCenter}>
          <View style={[styles.logoCircle, { backgroundColor: '#dc2626' }]}>
            <Text style={styles.logoCircleText}>HM</Text>
          </View>
          <Text style={styles.stepScanTitle}>Ruang Ujian CBT Siswa</Text>
          <Text style={styles.stepScanSubtitle}>SMP IT Hidayatul Mubtadi-ien</Text>
        </View>

        <ScrollView
          style={{ flex: 1, width: '100%' }}
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 20 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshingBeranda}
              onRefresh={handleRefreshBeranda}
              colors={['#ef4444']}
              tintColor="#ef4444"
            />
          }
        >
          <View style={{
            width: '100%',
            maxWidth: 360,
            flexDirection: 'column',
            alignItems: 'center',
            paddingVertical: 28,
            paddingHorizontal: 20,
            backgroundColor: '#0f172a',
            borderColor: '#ef4444',
            borderWidth: 1.5,
            borderRadius: 24,
          }}>
            <ShieldAlert size={56} color="#ef4444" style={{ marginBottom: 12 }} />
            <Text style={{ fontSize: 22, fontWeight: '900', color: '#fff', textAlign: 'center', marginBottom: 8 }}>
              Kamu Terblokir
            </Text>
            <Text style={{ fontSize: 14, color: '#fca5a5', textAlign: 'center', lineHeight: 20, marginBottom: 14 }}>
              Kamu terblokir, silahkan hubungi pengawas.
            </Text>

            {/* Informasi Penyebab Pemblokiran & Riwayat Blokir */}
            <View
              style={{
                width: '100%',
                backgroundColor: 'rgba(220,38,38,0.18)',
                borderColor: 'rgba(248,113,113,0.45)',
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
                marginBottom: 14,
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: '900', color: '#fca5a5', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                Penyebab Pemblokiran:
              </Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#ffffff', marginTop: 4, lineHeight: 19 }}>
                {blockReason || 'Terdeteksi pelanggaran keamanan ujian atau diblokir oleh Pengawas Ruang.'}
              </Text>
              <Text style={{ fontSize: 11, color: '#fde68a', fontWeight: '700', marginTop: 6 }}>
                Riwayat Pemblokiran: ke-{Math.max(1, blockCount)} dari 3 (Pemblokiran ke-4 otomatis menyelesaikan ujian)
              </Text>
            </View>

            <View style={{ width: '100%', backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 14, padding: 14, marginBottom: 16, gap: 6, borderColor: 'rgba(255,255,255,0.1)', borderWidth: 1 }}>
              <Text style={{ fontSize: 13, color: '#e2e8f0' }}>
                Peserta: <Text style={{ fontWeight: 'bold', color: '#fff' }}>{siswa?.nama || 'Siswa'}</Text>
              </Text>
              <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                Kelas: {siswa?.kelas || '-'} • Mapel: {jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || 'Ujian'}
              </Text>
              <Text style={{ fontSize: 12, color: '#f87171', fontWeight: 'bold' }}>
                Total Pelanggaran: {sesi?.total_pelanggaran || 0} Pelanggaran
              </Text>
            </View>

            {/* Countdown Pembukaan Blokir Otomatis (durasi_blokir_menit) */}
            {Number(settingsUjian?.durasi_blokir_menit ?? 5) > 0 && blockCountdownSec !== null && blockCount < 4 && (
              <View
                style={{
                  width: '100%',
                  backgroundColor: 'rgba(245, 158, 11, 0.16)',
                  borderColor: 'rgba(251, 191, 36, 0.45)',
                  borderWidth: 1,
                  borderRadius: 14,
                  padding: 12,
                  marginBottom: 14,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#fcd34d', textTransform: 'uppercase' }}>
                  Pembukaan Blokir Otomatis Dalam
                </Text>
                <Text style={{ fontSize: 24, fontWeight: '900', color: '#fef3c7', marginTop: 2 }}>
                  {formatTime(blockCountdownSec)}
                </Text>
                <Text style={{ fontSize: 11, color: '#cbd5e1', marginTop: 2, textAlign: 'center' }}>
                  Atau hubungi pengawas ruang untuk pembukaan lebih cepat.
                </Text>
              </View>
            )}

            {/* Tombol Cek Pembukaan Blokir */}
            <TouchableOpacity
              style={{
                width: '100%',
                backgroundColor: '#dc2626',
                paddingVertical: 13,
                paddingHorizontal: 16,
                borderRadius: 14,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginBottom: 14,
                elevation: 3,
                shadowColor: '#dc2626',
                shadowOpacity: 0.4,
                shadowRadius: 8
              }}
              onPress={handleRefreshBeranda}
              disabled={isRefreshingBeranda}
              activeOpacity={0.8}
            >
              {isRefreshingBeranda ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <RefreshCw size={16} color="#fff" />
              )}
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#fff' }}>
                {isRefreshingBeranda ? 'Memeriksa Izin Pengawas...' : 'Periksa Pembukaan Blokir Sekarang'}
              </Text>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <ActivityIndicator size="small" color="#ef4444" />
              <Text style={{ fontSize: 12, color: '#cbd5e1' }}>Tarik ke bawah atau tekan tombol untuk refresh</Text>
            </View>

            <TouchableOpacity
              style={{ backgroundColor: 'rgba(255,255,255,0.12)', paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' }}
              onPress={() => router.back()}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#fff' }}>Kembali ke Jadwal</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    );
  }

  // =========================================================================
  // STEP 1: SCAN KARTU & POP-UP PERINGATAN KAMERA
  // =========================================================================
  if (currentStep === 'scan') {
    return (
      <View style={styles.stepContainerDark}>
        {/* Header */}
        <View style={styles.stepHeaderCenter}>
          <View style={styles.logoCircle}>
            <Text style={styles.logoCircleText}>HM</Text>
          </View>
          <Text style={styles.stepScanTitle}>Verifikasi Identitas & Pemindaian Kartu CBT</Text>
          <Text style={styles.stepScanSubtitle}>SMP IT Hidayatul Mubtadi-ien</Text>
        </View>

        {/* Scan Frame Area */}
        <View style={styles.scanBox}>
        {permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing={scanFacing}
              barcodeScannerSettings={{
                barcodeTypes: ['qr', 'code128', 'ean13', 'ean8', 'code39'],
              }}
              onBarcodeScanned={
                isVerifyingCard || isCardVerified
                  ? undefined
                  : ({ data }) => {
                      if (data) handleBarcodeScanned(data);
                    }
              }
            />
          ) : (
            <View style={styles.scanFallback}>
              <QrCode size={80} color="#38bdf8" />
            </View>
          )}
          <View style={styles.scanOverlayFrame}>
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />
          </View>
          <View style={styles.laserBeam} />
          <Text style={styles.scanHintText}>
            {isVerifyingCard
              ? 'Memverifikasi keabsahan kartu...'
              : 'Arahkan QR Code Kartu Pelajar kamu ke dalam bingkai'}
          </Text>
        </View>

        {/* Info Siswa Yang Sedang Login */}
        <View style={styles.scanStudentBadge}>
          <Text style={styles.scanStudentLabel}>AKUN SISWA AKTIF</Text>
          <Text style={styles.scanStudentName}>{siswa?.nama || 'Siswa'}</Text>
          <Text style={styles.scanStudentMeta}>
            NISN: {siswa?.nisn || '-'} • NIPD: {siswa?.nipd || '-'} • Kelas: {siswa?.kelas || '-'}
          </Text>
        </View>

        {/* Switch Kamera Depan / Belakang */}
        <View style={styles.scanControlsRow}>
          <TouchableOpacity
            style={styles.flipCamBtn}
            onPress={() => setScanFacing((prev) => (prev === 'back' ? 'front' : 'back'))}
            activeOpacity={0.8}
          >
            <RefreshCw size={15} color="#38bdf8" />
            <Text style={styles.flipCamBtnText}>
              {scanFacing === 'back'
                ? 'Kamera Belakang (Ketuk ganti Kamera Depan)'
                : 'Kamera Depan (Ketuk ganti Kamera Belakang)'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Modal Petunjuk Posisi Kamera */}
        <Modal
          visible={showCameraGuide}
          transparent
          animationType="fade"
          onRequestClose={() => setShowCameraGuide(false)}
        >
          <View style={styles.modalBackdropCenter}>
            <View style={styles.cameraGuideCard}>
              <View style={styles.cameraGuideIconCircle}>
                <Camera size={34} color="#3740A1" />
              </View>
              <Text style={styles.cameraGuideTitle}>Petunjuk Posisi Kamera</Text>
              <Text style={styles.cameraGuideQuote}>
                "Posisikan QR Code Kartu Pelajar di depan kamera hingga terbaca"
              </Text>
              <Text style={styles.cameraGuideNote}>
                Pastikan pencahayaan cukup dan kartu tidak buram. Sistem akan memverifikasi kesesuaian kartu dengan akun yang login.
              </Text>
              <TouchableOpacity
                style={styles.cameraGuideBtn}
                onPress={() => setShowCameraGuide(false)}
              >
                <Text style={styles.cameraGuideBtnText}>Oke, Saya Mengerti</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Bottom Action / Status Box */}
        <View style={styles.scanBottomAction}>
          <View style={styles.scanNoticeCard}>
            <ShieldAlert size={18} color="#f59e0b" />
            <Text style={styles.scanNoticeText}>
              Wajib memindai Kartu Pelajar milik kamu sendiri. Sistem akan menolak jika kartu tidak cocok dengan akun siswa yang login.
            </Text>
          </View>
          <Text style={styles.scanSystemFooter}>
            Sistem Verifikasi Kartu Siswa & Edge AI CBT Version 2.0
          </Text>
        </View>
      </View>
    );
  }

  // =========================================================================
  // STEP 2: BERANDA UJIAN SISWA (CARD IDENTITAS PESERTA & SOAL)
  // =========================================================================
  if (currentStep === 'beranda') {
    return (
      <View style={styles.stepContainerLight}>
        <View style={[styles.berandaHeader, { backgroundColor: '#1E257F', paddingTop: Math.max(insets.top + 10, 44) }]}>
          <View style={styles.berandaHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.berandaTitle}>Beranda Ujian CBT</Text>
              <Text style={styles.berandaSubtitle}>Konfirmasi data kepesertaan sebelum mulai</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {/* Tombol Refresh Header Beranda */}
              <TouchableOpacity
                style={styles.berandaRefreshBtn}
                onPress={handleRefreshBeranda}
                disabled={isRefreshingBeranda}
                activeOpacity={0.7}
              >
                {isRefreshingBeranda ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <RefreshCw size={13} color="#fff" />
                )}
                <Text style={styles.berandaRefreshBtnText}>
                  {isRefreshingBeranda ? 'Memuat...' : 'Refresh'}
                </Text>
              </TouchableOpacity>

              <View style={styles.badgeJenis}>
                <Text style={styles.badgeJenisText}>{jadwal?.jenis_ujian || 'Ujian'}</Text>
              </View>
            </View>
          </View>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.berandaContent, { paddingBottom: 40 + Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20) }]}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshingBeranda}
              onRefresh={handleRefreshBeranda}
              colors={['#3740A1']}
              tintColor="#3740A1"
            />
          }
        >
          {/* Status Terblokir Banner */}
          {(isBlocked || sesi?.status === 'diblokir') && (
            <View style={styles.blockedCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <AlertCircle size={30} color="#dc2626" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.blockedCardTitle}>Akses Ujian Terblokir</Text>
                  <Text style={styles.blockedCardSub}>
                    Kamu terblokir, silahkan hubungi pengawas ruang untuk membuka kembali akses ujian kamu.
                  </Text>
                </View>
              </View>

              {/* Tombol Periksa Status Pembukaan Blokir di dalam Banner */}
              <TouchableOpacity
                style={styles.blockedRefreshBtn}
                onPress={handleRefreshBeranda}
                disabled={isRefreshingBeranda}
                activeOpacity={0.8}
              >
                {isRefreshingBeranda ? (
                  <ActivityIndicator size="small" color="#dc2626" />
                ) : (
                  <RefreshCw size={14} color="#dc2626" />
                )}
                <Text style={styles.blockedRefreshBtnText}>
                  {isRefreshingBeranda ? 'Memeriksa Status Pengawas...' : 'Periksa Pembukaan Blokir Sekarang'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Banner Mode Remedial / Susulan */}
          {examMode === 'remedial' && (
            <View
              style={{
                backgroundColor: '#fffbeb',
                borderWidth: 1,
                borderColor: '#fcd34d',
                borderRadius: 14,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400e', marginBottom: 2 }}>
                MODE UJIAN REMEDIAL
              </Text>
              <Text style={{ fontSize: 11.5, color: '#78350f', lineHeight: 16 }}>
                Nilai akhir remedial berada di atas KKM ({activeMapelKkmRef.current ?? DEFAULT_CBT_KKM}) dan tidak melebihi nilai terkecil siswa yang lulus ujian reguler di kelasmu.
              </Text>
            </View>
          )}
          {examMode === 'susulan' && (
            <View
              style={{
                backgroundColor: '#fff1f2',
                borderWidth: 1,
                borderColor: '#fda4af',
                borderRadius: 14,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#9f1239', marginBottom: 2 }}>
                MODE UJIAN SUSULAN
              </Text>
              <Text style={{ fontSize: 11.5, color: '#881337', lineHeight: 16 }}>
                Kamu mengikuti ujian susulan yang dibuka oleh guru/panitia (berlaku hingga pukul 18.00 WIB hari ini). Nilai akhir susulan berada di atas KKM ({activeMapelKkmRef.current ?? DEFAULT_CBT_KKM}) dan tidak melebihi nilai terkecil siswa yang lulus ujian reguler di kelasmu.
              </Text>
            </View>
          )}

          {/* CARD 1: IDENTITAS PESERTA */}
          <View style={styles.berandaCard}>
            <View style={styles.berandaCardHeader}>
              <User size={18} color="#3740A1" />
              <Text style={styles.berandaCardTitle}>Identitas Peserta Ujian</Text>
            </View>
            <View style={styles.pesertaRow}>
              <View style={styles.pesertaAvatar}>
                <Text style={styles.pesertaAvatarText}>
                  {siswa?.nama ? siswa.nama.charAt(0).toUpperCase() : 'S'}
                </Text>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.pesertaNama}>{siswa?.nama || 'Peserta Ujian'}</Text>
                <Text style={styles.pesertaMeta}>
                  NISN / NIPD: {siswa?.nisn || siswa?.nipd || '-'}
                </Text>
                <Text style={styles.pesertaMeta}>
                  Kelas: {siswa?.kelas || jadwal?.data_kelas?.nama_kelas || '-'}
                </Text>
                <Text style={styles.pesertaMeta}>
                  Ruang: {jadwal?.data_ruang?.nama_ruang || 'Lab Komputer CBT'}
                </Text>
              </View>
            </View>
          </View>

          {/* CARD 2: IDENTITAS SOAL & KETENTUAN UJIAN */}
          <View style={styles.berandaCard}>
            <View style={styles.berandaCardHeader}>
              <BookOpen size={18} color="#3740A1" />
              <Text style={styles.berandaCardTitle}>Identitas Soal & Ketentuan Ujian</Text>
            </View>
            <View style={styles.soalMetaGrid}>
              <View style={styles.soalMetaItem}>
                <Text style={styles.soalMetaLabel}>Mata Pelajaran</Text>
                <Text style={styles.soalMetaValHighlight}>
                  {jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || '-'}
                </Text>
              </View>
              <View style={styles.soalMetaItem}>
                <Text style={styles.soalMetaLabel}>Jumlah Soal</Text>
                <Text style={styles.soalMetaVal}>{soalList.length} Butir Soal</Text>
              </View>
              <View style={styles.soalMetaItem}>
                <Text style={styles.soalMetaLabel}>Durasi Pengerjaan</Text>
                <Text style={styles.soalMetaVal}>{jadwal?.durasi_menit || 60} Menit</Text>
              </View>
              <View style={styles.soalMetaItem}>
                <Text style={styles.soalMetaLabel}>Pengawas Ruang</Text>
                <Text style={styles.soalMetaVal}>{jadwal?.data_guru?.nama || 'Pengawas Ruang'}</Text>
              </View>
              <View style={[styles.soalMetaItem, { width: '100%' }]}>
                <Text style={styles.soalMetaLabel}>Metode Pengawasan</Text>
                <Text style={[styles.soalMetaVal, { color: '#16a34a', fontWeight: 'bold' }]}>
                  Edge AI Proctoring (Kamera Depan & Anti-Kecurangan)
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>

        {/* Tombol Mulai Ujian */}
        <View style={[styles.berandaFooter, { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20) + 14 }]}>
          <TouchableOpacity
            style={[
              styles.startExamBtn,
              (isBlocked || sesi?.status === 'diblokir')
                ? styles.startExamBtnBlocked
                : examMode === 'remedial'
                ? { backgroundColor: '#d97706' }
                : examMode === 'susulan'
                ? { backgroundColor: '#e11d48' }
                : null,
            ]}
            onPress={() => {
              if (isBlocked || sesi?.status === 'diblokir') {
                handleRefreshBeranda();
              } else {
                handleStartExam();
              }
            }}
          >
            {isBlocked || sesi?.status === 'diblokir' ? (
              <>
                {isRefreshingBeranda ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <RefreshCw size={18} color="#fff" />
                )}
                <Text style={styles.startExamBtnText}>
                  {isRefreshingBeranda ? 'Memeriksa Izin Pengawas...' : 'Ujian Terblokir • Tap untuk Cek Status'}
                </Text>
              </>
            ) : (
              <>
                <Play size={20} color="#fff" />
                <Text style={styles.startExamBtnText}>
                  {examMode === 'remedial'
                    ? 'Mulai Mengerjakan Ujian Remedial'
                    : examMode === 'susulan'
                    ? 'Mulai Mengerjakan Ujian Susulan'
                    : 'Mulai Mengerjakan Ujian Sekarang'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // =========================================================================
  // STEP 3: LEMBAR SOAL SISWA
  // =========================================================================
  const batasMenitTombolSelesai = Number(settingsUjian?.tampilkan_tombol_selesai_menit ?? 15);
  const isTombolSelesaiAktif = batasMenitTombolSelesai <= 0 || sisaDetik <= batasMenitTombolSelesai * 60;
  const sisaMenitTungguSelesai = Math.max(1, Math.ceil((sisaDetik - batasMenitTombolSelesai * 60) / 60));
  const isTimerPausedGlobal = Boolean(settingsUjian?.hentikan_timer);
  const defaultSecureKeyboardLang: SecureKeyboardLanguage =
    /bahasa\s*arab|b\.\s*arab|nahwu|shorof|sharaf|tahsin/i.test(
      String(jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || '')
    )
      ? 'arabic'
      : 'latin';

  const handleRequestOpenSubmit = () => {
    if (!isTombolSelesaiAktif) {
      setExtraTimeNotice(
        `Tombol Selesai baru diizinkan aktif pada ${batasMenitTombolSelesai} menit terakhir ujian (sekitar ${sisaMenitTungguSelesai} menit lagi).`
      );
      setTimeout(() => setExtraTimeNotice(''), 5000);
      return;
    }
    setStudentStatementChecked(false);
    setStudentSignSvg('');
    setShowConfirmModal(true);
  };

  return (
    <View style={styles.container}>
      {/* Blocked Overlay (2: Menampilkan Penyebab Pemblokiran, Riwayat ke-X dari 3 & Auto-Unblock Countdown) */}
      {(isBlocked || sesi?.status === 'diblokir') && (
        <View style={styles.blockedOverlay}>
          <AlertCircle size={60} color="#ef4444" />
          <Text style={styles.blockedOverlayTitle}>Kamu Terblokir</Text>
          <Text style={styles.blockedOverlaySub}>
            Kamu terblokir, silahkan hubungi pengawas ruang untuk membuka kembali akses ujian kamu.
          </Text>
          <View
            style={{
              marginTop: 14,
              backgroundColor: 'rgba(127, 29, 29, 0.85)',
              borderWidth: 1,
              borderColor: 'rgba(248, 113, 113, 0.5)',
              borderRadius: 14,
              padding: 14,
              width: '90%',
              gap: 6,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#fca5a5', textTransform: 'uppercase' }}>
              Penyebab Pemblokiran:
            </Text>
            <Text style={{ fontSize: 13, fontWeight: '700', color: '#ffffff', lineHeight: 19 }}>
              {blockReason || 'Terdeteksi pelanggaran keamanan ujian atau diblokir oleh Pengawas Ruang.'}
            </Text>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#fde047', marginTop: 4 }}>
              Riwayat Pemblokiran: ke-{Math.max(1, blockCount)} dari 3 (Blokir ke-4 otomatis menyelesaikan ujian)
            </Text>
          </View>

          {Number(settingsUjian?.durasi_blokir_menit ?? 5) > 0 && blockCountdownSec !== null && blockCount < 4 && (
            <View
              style={{
                marginTop: 12,
                backgroundColor: 'rgba(245, 158, 11, 0.2)',
                borderWidth: 1,
                borderColor: 'rgba(251, 191, 36, 0.5)',
                borderRadius: 14,
                padding: 12,
                width: '90%',
                alignItems: 'center',
              }}
            >
              <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#fcd34d', textTransform: 'uppercase' }}>
                Pembukaan Blokir Otomatis Dalam
              </Text>
              <Text style={{ fontSize: 22, fontWeight: '900', color: '#fef3c7', marginTop: 2 }}>
                {formatTime(blockCountdownSec)}
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Pop-up In-Screen Pesan dari Pengawas Ruang (Tengah Layar, Tombol Mengerti di Bawah, Auto-Tutup 10 Detik) */}
      {Boolean(proctorMessage) && (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              zIndex: 1300,
              backgroundColor: 'rgba(15, 23, 42, 0.58)',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
            },
          ]}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 360,
              backgroundColor: '#ffffff',
              borderWidth: 2,
              borderColor: '#f59e0b',
              borderRadius: 18,
              overflow: 'hidden',
              elevation: 14,
              shadowColor: '#000',
              shadowOpacity: 0.25,
              shadowRadius: 10,
            }}
          >
            <View
              style={{
                backgroundColor: '#f59e0b',
                paddingHorizontal: 16,
                paddingVertical: 12,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '900', color: '#ffffff', textTransform: 'uppercase' }}>
                Pesan dari Pengawas Ruang
              </Text>
              <Text style={{ fontSize: 11, color: '#fef3c7', marginTop: 2 }}>
                Otomatis tertutup dalam {proctorMsgCountdown} detik
              </Text>
            </View>
            <View style={{ padding: 18 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#1e293b', lineHeight: 21, textAlign: 'center' }}>
                {proctorMessage}
              </Text>
            </View>
            <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
              <TouchableOpacity
                onPress={dismissProctorMessage}
                style={{
                  width: '100%',
                  backgroundColor: '#1E257F',
                  paddingVertical: 12,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#ffffff' }}>
                  Mengerti ({proctorMsgCountdown}d)
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Banner In-Screen Penambahan Waktu (M4 — Non-Blurring, Tidak Memicu Blokir) */}
      {Boolean(extraTimeNotice) && (
        <View
          style={{
            position: 'absolute',
            top: Math.max(insets.top, 16) + (proctorMessage ? 105 : 8),
            left: 14,
            right: 14,
            zIndex: 1150,
            backgroundColor: '#ecfdf5',
            borderWidth: 1.5,
            borderColor: '#10b981',
            borderRadius: 12,
            padding: 10,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            elevation: 10,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: '#065f46', flex: 1 }}>
            ⏱️ {extraTimeNotice}
          </Text>
          <TouchableOpacity onPress={() => setExtraTimeNotice('')}>
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#059669' }}>Tutup</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Paused Overlay */}
      {isPaused && (
        <View style={styles.pausedOverlay}>
          <AlertCircle size={54} color="#f59e0b" />
          <Text style={styles.pausedTitle}>Ujian Sedang Dijeda</Text>
          <Text style={styles.pausedSub}>
            Pengawas telah menjeda sesi ujian kamu. Harap menunggu instruksi selanjutnya.
          </Text>
        </View>
      )}

      {/* Sticky Header */}
      <View style={styles.topBar}>
        {/* Baris Utama: Nama Mapel & Identitas Siswa */}
        <View style={styles.topBarMainRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.topBarMapel} numberOfLines={1}>
              {jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || 'Ujian CBT'}
            </Text>
            <Text style={styles.topBarSiswa}>
              {siswa?.nama || 'Siswa'} ({siswa?.kelas || '-'})
            </Text>
          </View>
        </View>

        {/* Baris Bawah Header: Waktu Ujian, Tombol Refresh, & Tombol Palette Soal */}
        <View style={styles.topBarSubRow}>
          {/* Timer Badge */}
          <View
            style={[
              styles.timerBox,
              isTimerPausedGlobal
                ? { backgroundColor: '#fef3c7', borderColor: '#f59e0b', borderWidth: 1 }
                : sisaDetik < 300 && styles.timerBoxUrgent,
            ]}
          >
            <Clock size={15} color={isTimerPausedGlobal ? '#b45309' : sisaDetik < 300 ? '#dc2626' : '#1e293b'} />
            <Text
              style={[
                styles.timerText,
                isTimerPausedGlobal
                  ? { color: '#92400e' }
                  : sisaDetik < 300 && styles.timerTextUrgent,
              ]}
            >
              {formatTime(sisaDetik)}
            </Text>
            {isTimerPausedGlobal && (
              <View style={{ backgroundColor: '#d97706', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5, marginLeft: 3 }}>
                <Text style={{ fontSize: 9, fontWeight: '900', color: '#fff' }}>DIJEDA</Text>
              </View>
            )}
            {!resolveExamTimeFlags(settingsUjian).waktuSelesaiFleksibel && jadwal?.jam_selesai && (
              <View style={{ backgroundColor: '#e11d48', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5, marginLeft: 3 }}>
                <Text style={{ fontSize: 9, fontWeight: '800', color: '#fff' }}>
                  s.d. {String(jadwal.jam_selesai).slice(0, 5)}
                </Text>
              </View>
            )}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {unsyncedAnswerCount > 0 && (
              <TouchableOpacity
                onPress={flushFailedAnswerQueue}
                activeOpacity={0.75}
                style={{
                  backgroundColor: '#fef3c7',
                  borderColor: '#f59e0b',
                  borderWidth: 1,
                  paddingHorizontal: 7,
                  paddingVertical: 3,
                  borderRadius: 8,
                }}
              >
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#92400e' }}>
                  {unsyncedAnswerCount} blm sinkron
                </Text>
              </TouchableOpacity>
            )}
            {/* Tombol Refresh Soal Dinamis */}
            <TouchableOpacity
              style={styles.refreshSoalBtn}
              onPress={handleRefreshSoal}
              disabled={isRefreshingSoal}
              activeOpacity={0.7}
            >
              {isRefreshingSoal ? (
                <ActivityIndicator size={12} color="#3740A1" />
              ) : (
                <RefreshCw size={13} color="#3740A1" />
              )}
              <Text style={styles.refreshSoalBtnText}>
                {isRefreshingSoal ? 'Memuat...' : 'Refresh'}
              </Text>
            </TouchableOpacity>

            {/* Palette Drawer Trigger */}
            <TouchableOpacity style={styles.drawerBtn} onPress={() => setShowDrawer(true)}>
              <LayoutGrid size={15} color="#3740A1" />
              <Text style={styles.drawerBtnText}>
                {currentSoal
                  ? `${currentSoal.sectionCode || 'A'}.${currentSoal.nomorDalamJenis || 1}/${currentSoal.totalDalamJenis || soalList.length}`
                  : `Nomor: ${currentIndex + 1}/${soalList.length}`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Bar Navigasi Kelompok Jenis Soal (Bagian A: PG, Bagian B: Jawaban Singkat, Bagian C: Esai) */}
      {(() => {
        const examSectionGroups = buildExamSectionGroups(soalList);
        if (examSectionGroups.length === 0) return null;
        const activeJenis = currentSoal ? normalizeJenisSoal(currentSoal.jenis_soal) : 'pg';

        return (
          <View style={styles.sectionSwitcherBar}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.sectionSwitcherScroll}
            >
              {examSectionGroups.map((sec) => {
                const isActive = activeJenis === sec.key;
                const answeredInSec = sec.items.filter((item: any) => {
                  const ans = jawabanMap[item.id];
                  return Boolean(ans?.jawaban && ans.jawaban.trim() !== '');
                }).length;
                const activeBg =
                  sec.key === 'pg' ? '#1E257F' : sec.key === 'isian' ? '#d97706' : '#7c3aed';

                return (
                  <TouchableOpacity
                    key={sec.key}
                    activeOpacity={0.8}
                    onPress={() => {
                      const firstUnanswered = sec.items.find((item: any) => {
                        const ans = jawabanMap[item.id];
                        return !(ans?.jawaban && ans.jawaban.trim() !== '');
                      });
                      const targetItem = firstUnanswered || sec.items[0];
                      if (targetItem && typeof targetItem.globalIndex === 'number') {
                        setCurrentIndex(targetItem.globalIndex);
                      }
                    }}
                    style={[
                      styles.sectionSwitcherPill,
                      isActive && { backgroundColor: activeBg, borderColor: activeBg },
                    ]}
                  >
                    <View
                      style={[
                        styles.sectionSwitcherCodeBadge,
                        isActive && { backgroundColor: 'rgba(255,255,255,0.22)' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.sectionSwitcherCodeText,
                          isActive && { color: '#ffffff' },
                        ]}
                      >
                        {sec.code}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.sectionSwitcherLabel,
                        isActive && { color: '#ffffff' },
                      ]}
                    >
                      {sec.label}
                    </Text>
                    <View
                      style={[
                        styles.sectionSwitcherCountPill,
                        isActive
                          ? { backgroundColor: 'rgba(255,255,255,0.22)' }
                          : answeredInSec === sec.count
                          ? { backgroundColor: '#dcfce7' }
                          : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.sectionSwitcherCountText,
                          isActive
                            ? { color: '#ffffff' }
                            : answeredInSec === sec.count
                            ? { color: '#15803d' }
                            : null,
                        ]}
                      >
                        {answeredInSec}/{sec.count}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        );
      })()}

      {/* Banner Informasi Hentikan Timer Serentak */}
      {isTimerPausedGlobal && (
        <View
          style={{
            backgroundColor: '#fffbeb',
            borderBottomWidth: 1,
            borderBottomColor: '#fde68a',
            paddingHorizontal: 14,
            paddingVertical: 7,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#92400e', textAlign: 'center' }}>
            ⏸️ Timer ujian sedang dihentikan sementara oleh Pengawas/Admin. Kamu tetap dapat mengerjakan soal.
          </Text>
        </View>
      )}

      {/* Mesin AI MediaPipe FaceLandmarker Tersembunyi — hanya aktif bila kamera diaktifkan panitia */}
      <MediaPipeProctorEngine
        ref={mpEngineRef}
        enabled={
          currentStep === 'soal' &&
          !isBlocked &&
          isCameraProctoringEnabled &&
          Boolean(permission?.granted)
        }
        onStatusChange={(status) => {
          setAiEngineStatus(status);
          aiEngineStatusRef.current = status;
        }}
      />

      {/* Floating Front Camera Proctoring View — TIDAK di-mount sama sekali jika kamera dimatikan di Pengaturan Ujian */}
      {permission?.granted && isCameraProctoringEnabled && (
        <View style={[
          styles.cameraContainer,
          {
            bottom:
              Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20) +
              (isSecureKeyboardActive &&
              currentSoal &&
              (currentSoal.jenis_soal === 'isian' || currentSoal.jenis_soal === 'esai')
                ? secureKeyboardExpanded
                  ? secureKeyboardLang === 'arabic'
                    ? 348
                    : 304
                  : 114
                : 76),
          },
          isCameraMinimized && styles.cameraMinimized
        ]}>
          {/* CameraView selalu di-mount saat kamera diaktifkan panitia agar cameraRef.current tetap aktif saat minimize.
              PENTING untuk Android CameraX: tetap di dalam layar (di balik badge minimize) dengan opacity 0.01 & collapsable={false}
              (JANGAN opacity 0 atau top/left -200) agar Android tidak menjeda preview surface saat takePictureAsync! */}
          <View
            collapsable={false}
            pointerEvents={isCameraMinimized ? 'none' : 'auto'}
            style={[
              styles.cameraFrame,
              isCameraMinimized && {
                position: 'absolute',
                right: 2,
                bottom: 2,
                width: 44,
                height: 32,
                opacity: 0.01,
                borderWidth: 0,
                overflow: 'hidden',
                zIndex: 1,
              }
            ]}
          >
            {proctorCameraReady ? (
              <CameraView
                key="ai-proctor-front-camera"
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing="front"
                flash="off"
                enableTorch={false}
                animateShutter={false}
                mute={true}
                onCameraReady={() => {
                  isCameraNativeReadyRef.current = true;
                  setIsCameraNativeReady(true);
                }}
              />
            ) : null}

            {!isCameraMinimized && (
              <>
                {/* Spinner loading saat kamera depan sedang warming-up */}
                {!isCameraNativeReady && (
                  <View style={styles.cameraLoadingOverlay}>
                    <ActivityIndicator size="small" color="#22c55e" />
                  </View>
                )}

                {/* Tulisan AI Proctor / Status Pelanggaran di bagian ATAS video */}
                <View style={[
                  styles.cameraBadge,
                  currentFaceStatus !== 'normal' && { backgroundColor: 'rgba(220, 38, 38, 0.85)' }
                ]}>
                  <View style={[
                    styles.cameraDot,
                    currentFaceStatus !== 'normal'
                      ? { backgroundColor: '#ef4444' }
                      : !isCameraNativeReady
                      ? { backgroundColor: '#eab308' }
                      : { backgroundColor: '#22c55e' }
                  ]} />
                  <Text style={styles.cameraBadgeText}>
                    {currentFaceStatus === 'look_left_right'
                      ? 'Menoleh!'
                      : currentFaceStatus === 'tilt_up_down'
                      ? 'Posisi Wajah!'
                      : currentFaceStatus === 'no_face'
                      ? 'Wajah Tidak Terlihat!'
                      : currentFaceStatus === 'multiple_faces'
                      ? 'Lebih dari 1 Wajah!'
                      : isCameraNativeReady && (aiEngineStatus === 'ready' || aiEngineStatus === 'error')
                      ? 'AI Proctor Aktif'
                      : 'Memuat AI...'}
                  </Text>
                </View>

                {/* Tombol minimize di POJOK KANAN BAWAH video */}
                <TouchableOpacity
                  style={styles.camMinimizeBtn}
                  onPress={() => setIsCameraMinimized(true)}
                >
                  <Minimize2 size={13} color="#fff" />
                </TouchableOpacity>
              </>
            )}
          </View>

          {/* Badge minimized — menutupi CameraView aktif di belakangnya (zIndex lebih tinggi) */}
          {isCameraMinimized && (
            <TouchableOpacity
              style={[
                styles.cameraMinimizedBadge,
                { zIndex: 5 },
                currentFaceStatus !== 'normal' && {
                  backgroundColor: '#fef2f2',
                  borderColor: '#f87171',
                },
              ]}
              onPress={() => setIsCameraMinimized(false)}
            >
              <View style={[
                styles.cameraDot,
                currentFaceStatus !== 'normal' && { backgroundColor: '#ef4444' }
              ]} />
              <Camera size={14} color={currentFaceStatus !== 'normal' ? '#dc2626' : '#16a34a'} />
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: '800',
                  color: currentFaceStatus !== 'normal' ? '#b91c1c' : '#166534',
                }}
              >
                {currentFaceStatus === 'normal' ? 'AI Aktif' : 'Peringatan!'}
              </Text>
              <Maximize2 size={12} color="#475569" style={{ marginLeft: 2 }} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Question Card Content */}
      {currentSoal ? (
        <ScrollView
          style={styles.questionScroll}
          contentContainerStyle={[
            styles.questionContent,
            {
              paddingBottom:
                isSecureKeyboardActive &&
                (currentSoal.jenis_soal === 'isian' || currentSoal.jenis_soal === 'esai')
                  ? 28
                  : 88,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshingSoal}
              onRefresh={handleRefreshSoal}
              colors={['#3740A1']}
            />
          }
        >
          {/* Question Meta Header */}
          <View style={styles.questionMetaHeader}>
            <View
              style={[
                styles.questionNumBadge,
                {
                  backgroundColor:
                    currentSoal.jenis_soal === 'pg'
                      ? '#1E257F'
                      : currentSoal.jenis_soal === 'isian'
                      ? '#d97706'
                      : '#7c3aed',
                },
              ]}
            >
              <Text style={styles.questionNumText}>
                Bagian {currentSoal.sectionCode || 'A'} • No. {currentSoal.nomorDalamJenis || 1}/{currentSoal.totalDalamJenis || soalList.length}
              </Text>
            </View>
            <View
              style={[
                styles.badgeSoalType,
                {
                  backgroundColor:
                    currentSoal.jenis_soal === 'pg'
                      ? '#eff6ff'
                      : currentSoal.jenis_soal === 'isian'
                      ? '#fffbeb'
                      : '#faf5ff',
                },
              ]}
            >
              <Text
                style={[
                  styles.badgeSoalTypeText,
                  {
                    color:
                      currentSoal.jenis_soal === 'pg'
                        ? '#1d4ed8'
                        : currentSoal.jenis_soal === 'isian'
                        ? '#b45309'
                        : '#6d28d9',
                  },
                ]}
              >
                {currentSoal.sectionLabel ||
                  (currentSoal.jenis_soal === 'pg'
                    ? 'Pilihan Ganda'
                    : currentSoal.jenis_soal === 'isian'
                    ? 'Jawaban Singkat'
                    : 'Esai / Uraian')}
              </Text>
            </View>
            <Text style={styles.bobotText}>Bobot: {currentSoal.bobot_nilai || 1} Poin</Text>
          </View>

          {/* Question Text with Math rendering */}
          <CbtMobileMathText
            text={currentSoal.pertanyaan}
            style={styles.pertanyaanText}
          />

          {/* Diagram / Gambar Soal (Lebar Penuh 100% sampai border kanan card + Tap Zoom In-Screen) */}
          {currentSoal.gambar_url ? (
            <View style={{ marginVertical: 12 }}>
              <CbtZoomableImage
                key={`soal-img-${currentSoal.id}`}
                uri={currentSoal.gambar_url}
                caption={`Gambar ${currentSoal.sectionLabel || 'Soal'} No. ${currentSoal.nomorDalamJenis || 1}`}
                borderRadius={12}
                onRequestZoom={(uri, caption) => setZoomImageState({ uri, caption })}
              />
            </View>
          ) : null}

          {/* Jawaban Pilihan Ganda (PG) */}
          {currentSoal.jenis_soal === 'pg' && (() => {
            const rawOptions = parseOpsiJawaban(currentSoal.opsi_jawaban);
            const optionsToRender = rawOptions.length > 0 
              ? rawOptions 
              : ['A', 'B', 'C', 'D'].map(k => ({ id: k, text: '' }));

            return (
              <View style={styles.opsiContainer}>
                {optionsToRender.map((op, idx) => {
                  const key = op.id;
                  const displayLabel = String.fromCharCode(65 + idx);
                  const isSelected = currentAnswer?.jawaban === key;

                  return (
                    <TouchableOpacity
                      key={key || idx}
                      activeOpacity={0.7}
                      style={[styles.opsiCard, isSelected && styles.opsiCardSelected]}
                      onPress={() => handleAnswerChange(key)}
                    >
                      <View style={[styles.opsiRadio, isSelected && styles.opsiRadioSelected]}>
                        <Text style={[styles.opsiRadioText, isSelected && styles.opsiRadioTextSelected]}>
                          {displayLabel}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <CbtMobileMathText
                          text={op.text || `Pilihan ${displayLabel}`}
                          style={[styles.opsiContentText, isSelected && styles.opsiContentTextSelected]}
                          inline
                        />
                        {(op as any).gambar_url ? (
                          <View style={{ marginTop: 8 }}>
                            <CbtZoomableImage
                              uri={(op as any).gambar_url}
                              caption={`Gambar Pilihan ${displayLabel} (${currentSoal.sectionLabel || 'Pilihan Ganda'} No. ${currentSoal.nomorDalamJenis || 1})`}
                              borderRadius={8}
                              compact
                              onRequestZoom={(uri, caption) => setZoomImageState({ uri, caption })}
                            />
                          </View>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            );
          })()}

          {/* Jawaban Isian Singkat */}
          {currentSoal.jenis_soal === 'isian' && (() => {
            const activeSoalPolicy = resolveSoalPolicySettings(settingsUjian);
            const isianWordCount = countPlainWords(currentAnswer?.jawaban || '');
            const isAtLimit = isianWordCount >= activeSoalPolicy.maxIsianWords;
            return (
            <View style={styles.inputContainer}>
              <View style={styles.inputHeaderRow}>
                <Text style={styles.inputLabel}>Tuliskan jawaban singkat kamu:</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <View
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                      borderRadius: 7,
                      backgroundColor: isAtLimit ? '#fef3c7' : '#f1f5f9',
                      borderWidth: 1,
                      borderColor: isAtLimit ? '#fcd34d' : '#cbd5e1',
                    }}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '800', color: isAtLimit ? '#92400e' : '#475569' }}>
                      {isianWordCount} / maks. {activeSoalPolicy.maxIsianWords} kata
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.inputGuardPill,
                      isSecureKeyboardActive && styles.inputGuardPillSecure,
                    ]}
                  >
                    <ShieldCheck size={11} color={isSecureKeyboardActive ? '#1E257F' : '#15803d'} />
                    <Text
                      style={[
                        styles.inputGuardPillText,
                        isSecureKeyboardActive && styles.inputGuardPillTextSecure,
                      ]}
                    >
                      {isSecureKeyboardActive ? 'Keyboard Aman' : 'Anti-Terjemahan'}
                    </Text>
                  </View>
                </View>
              </View>

              {inputSecurityWarning ? (
                <View style={styles.inputSecurityBanner}>
                  <ShieldAlert size={15} color="#b45309" />
                  <Text style={styles.inputSecurityBannerText}>{inputSecurityWarning}</Text>
                </View>
              ) : null}

              <TextInput
                ref={answerInputRef}
                style={[
                  styles.textInputIsian,
                  isPredominantlyArabicText(currentAnswer?.jawaban || '') && {
                    textAlign: 'right',
                    writingDirection: 'rtl',
                  },
                ]}
                placeholder={
                  isSecureKeyboardActive
                    ? 'Ketik dengan Keyboard Aman di bawah...'
                    : `Ketik jawaban singkat (maks. ${activeSoalPolicy.maxIsianWords} kata)...`
                }
                placeholderTextColor="#9ca3af"
                value={currentAnswer?.jawaban || ''}
                onChangeText={handleGuardedTextChange}
                autoCorrect={false}
                spellCheck={false}
                autoComplete="off"
                importantForAutofill="no"
                textContentType="none"
                contextMenuHidden={true}
                disableFullscreenUI={true}
                showSoftInputOnFocus={!isSecureKeyboardActive}
                onFocus={() => {
                  if (isSecureKeyboardActive) {
                    Keyboard.dismiss();
                    setSecureKeyboardExpanded(true);
                  }
                }}
                onSelectionChange={(e) => setTextSelection(e.nativeEvent.selection)}
              />
              {isAtLimit && (
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#b45309', marginTop: 5 }}>
                  Batas maksimal Jawaban Singkat ({activeSoalPolicy.maxIsianWords} kata) tercapai.
                </Text>
              )}
            </View>
            );
          })()}

          {/* Jawaban Esai */}
          {currentSoal.jenis_soal === 'esai' && (() => {
            const activeSoalPolicy = resolveSoalPolicySettings(settingsUjian);
            const reqEsaiWords = activeSoalPolicy.effectiveMinEsaiWords;
            const esaiWordCount = countPlainWords(currentAnswer?.jawaban || '');
            const isEsaiEnough = esaiWordCount >= reqEsaiWords;
            return (
            <View style={styles.inputContainer}>
              <View style={styles.inputHeaderRow}>
                <Text style={styles.inputLabel}>Tuliskan uraian jawaban kamu:</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <View
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                      borderRadius: 7,
                      backgroundColor: isEsaiEnough ? '#dcfce7' : esaiWordCount > 0 ? '#fef3c7' : '#f1f5f9',
                      borderWidth: 1,
                      borderColor: isEsaiEnough ? '#86efac' : esaiWordCount > 0 ? '#fcd34d' : '#cbd5e1',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: '800',
                        color: isEsaiEnough ? '#15803d' : esaiWordCount > 0 ? '#92400e' : '#475569',
                      }}
                    >
                      {esaiWordCount} / min. {reqEsaiWords} kata
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.inputGuardPill,
                      isSecureKeyboardActive && styles.inputGuardPillSecure,
                    ]}
                  >
                    <ShieldCheck size={11} color={isSecureKeyboardActive ? '#1E257F' : '#15803d'} />
                    <Text
                      style={[
                        styles.inputGuardPillText,
                        isSecureKeyboardActive && styles.inputGuardPillTextSecure,
                      ]}
                    >
                      {isSecureKeyboardActive ? 'Keyboard Aman' : 'Anti-Terjemahan'}
                    </Text>
                  </View>
                </View>
              </View>

              {inputSecurityWarning ? (
                <View style={styles.inputSecurityBanner}>
                  <ShieldAlert size={15} color="#b45309" />
                  <Text style={styles.inputSecurityBannerText}>{inputSecurityWarning}</Text>
                </View>
              ) : null}

              <TextInput
                ref={answerInputRef}
                style={[
                  styles.textInputEsai,
                  isPredominantlyArabicText(currentAnswer?.jawaban || '') && {
                    textAlign: 'right',
                    writingDirection: 'rtl',
                  },
                ]}
                placeholder={
                  isSecureKeyboardActive
                    ? 'Ketik uraian jawaban dengan Keyboard Aman di bawah...'
                    : reqEsaiWords <= 1
                    ? 'Tuliskan jawaban kamu di sini...'
                    : `Tuliskan penjelasan lengkap (minimal ${reqEsaiWords} kata)...`
                }
                placeholderTextColor="#9ca3af"
                multiline
                numberOfLines={6}
                textAlignVertical="top"
                value={currentAnswer?.jawaban || ''}
                onChangeText={handleGuardedTextChange}
                autoCorrect={false}
                spellCheck={false}
                autoComplete="off"
                importantForAutofill="no"
                textContentType="none"
                contextMenuHidden={true}
                disableFullscreenUI={true}
                showSoftInputOnFocus={!isSecureKeyboardActive}
                onFocus={() => {
                  if (isSecureKeyboardActive) {
                    Keyboard.dismiss();
                    setSecureKeyboardExpanded(true);
                  }
                }}
                onSelectionChange={(e) => setTextSelection(e.nativeEvent.selection)}
              />
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: isEsaiEnough ? '#15803d' : esaiWordCount > 0 ? '#b45309' : '#64748b',
                  marginTop: 5,
                }}
              >
                {isEsaiEnough
                  ? 'Jawaban uraian memenuhi batas minimal kata.'
                  : reqEsaiWords <= 1
                  ? 'Tuliskan jawaban kamu dengan jelas.'
                  : `Uraikan jawaban secara jelas (minimal ${reqEsaiWords} kata).`}
              </Text>
            </View>
            );
          })()}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <FileQuestion size={48} color="#94a3b8" />
          <Text style={{ marginTop: 12, fontSize: 16, color: '#475569', fontWeight: 'bold' }}>Soal tidak tersedia</Text>
          <Text style={{ marginTop: 4, fontSize: 13, color: '#94a3b8', textAlign: 'center' }}>
            Data soal gagal dimuat atau belum diatur untuk jadwal ujian ini.
          </Text>
        </View>
      )}

      {/* Keyboard Aman Internal Aplikasi (Muncul di Atas Bottom Bar khusus Isian/Esai saat aktif) */}
      {isSecureKeyboardActive &&
        currentSoal &&
        (currentSoal.jenis_soal === 'isian' || currentSoal.jenis_soal === 'esai') && (
          <CbtSecureKeyboard
            onKeyAction={handleSecureKeyboardAction}
            multiline={currentSoal.jenis_soal === 'esai'}
            expanded={secureKeyboardExpanded}
            onToggleExpand={() => setSecureKeyboardExpanded((v) => !v)}
            defaultLanguage={defaultSecureKeyboardLang}
            onLanguageChange={setSecureKeyboardLang}
          />
        )}

      {/* Bottom Action Bar (normal flex footer agar tidak pernah menimpa CbtSecureKeyboard di atasnya) */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20) + 10 }]}>
        {/* Tombol Sebelumnya */}
        <TouchableOpacity
          style={[styles.navBtn, currentIndex === 0 && styles.navBtnDisabled]}
          disabled={currentIndex === 0}
          onPress={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
        >
          <ChevronLeft size={18} color={currentIndex === 0 ? '#94a3b8' : '#3740A1'} />
          <Text style={[styles.navBtnText, currentIndex === 0 && styles.navBtnTextDisabled]} numberOfLines={1}>
            Sebelumnya
          </Text>
        </TouchableOpacity>

        {/* Tombol Ragu-Ragu */}
        <TouchableOpacity
          style={[styles.raguBtn, currentAnswer?.is_ragu && styles.raguBtnActive]}
          onPress={handleToggleRagu}
        >
          {currentAnswer?.is_ragu ? (
            <CheckSquare size={16} color="#d97706" />
          ) : (
            <Square size={16} color="#64748b" />
          )}
          <Text style={[styles.raguBtnText, currentAnswer?.is_ragu && styles.raguBtnTextActive]} numberOfLines={1}>
            Ragu-Ragu
          </Text>
        </TouchableOpacity>

        {/* Tombol Selanjutnya atau Selesai */}
        {currentIndex < soalList.length - 1 ? (
          <TouchableOpacity
            style={styles.navBtnPrimary}
            onPress={() => setCurrentIndex((prev) => Math.min(soalList.length - 1, prev + 1))}
          >
            <Text style={styles.navBtnPrimaryText} numberOfLines={1}>Berikutnya</Text>
            <ChevronRight size={18} color="#fff" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[
              styles.navBtnSubmit,
              !isTombolSelesaiAktif && { backgroundColor: '#94a3b8' },
            ]}
            onPress={handleRequestOpenSubmit}
          >
            {isTombolSelesaiAktif ? <Send size={15} color="#fff" /> : <Lock size={14} color="#fff" />}
            <Text style={styles.navBtnPrimaryText} numberOfLines={1}>
              {isTombolSelesaiAktif ? 'Kumpulkan' : `Selesai (${batasMenitTombolSelesai}m)`}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Overlay Daftar Soal (In-Screen Overlay — BUKAN Native Modal agar TIDAK memicu Android blur / blokir!) */}
      {showDrawer && (
        <View style={[styles.modalBackdrop, StyleSheet.absoluteFill, { zIndex: 1000 }]}>
          <View
            style={[
              styles.drawerSheet,
              { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20) + 16 }
            ]}
          >
            {/* Sheet Header */}
            <View style={styles.drawerHeader}>
              <Text style={styles.drawerTitle}>Daftar Butir Soal</Text>
              <TouchableOpacity onPress={() => setShowDrawer(false)} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>Tutup</Text>
              </TouchableOpacity>
            </View>

            {/* Legend Stats */}
            <View style={styles.legendContainer}>
              <View style={styles.legendItem}>
                <View style={[styles.legendBox, { backgroundColor: '#22c55e' }]} />
                <Text style={styles.legendText}>Dijawab ({stats.answered})</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendBox, { backgroundColor: '#f59e0b' }]} />
                <Text style={styles.legendText}>Ragu ({stats.ragu})</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendBox, { backgroundColor: '#e2e8f0' }]} />
                <Text style={styles.legendText}>Kosong ({stats.unanswered})</Text>
              </View>
            </View>

            {/* Grid Soal Dikelompokkan Per Jenis Soal (Nomor Mengulang dari 1) */}
            <ScrollView contentContainerStyle={styles.drawerGroupedScroll}>
              {buildExamSectionGroups(soalList).map((sec) => {
                const answeredInSec = sec.items.filter((item: any) => {
                  const ans = jawabanMap[item.id];
                  return Boolean(ans?.jawaban && ans.jawaban.trim() !== '');
                }).length;
                const secColors =
                  sec.key === 'pg'
                    ? { bg: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8' }
                    : sec.key === 'isian'
                    ? { bg: '#fffbeb', border: '#fde68a', text: '#b45309' }
                    : { bg: '#faf5ff', border: '#e9d5ff', text: '#6d28d9' };

                return (
                  <View key={sec.key} style={styles.drawerSectionBlock}>
                    <View
                      style={[
                        styles.drawerSectionHeader,
                        { backgroundColor: secColors.bg, borderColor: secColors.border },
                      ]}
                    >
                      <Text style={[styles.drawerSectionTitle, { color: secColors.text }]}>
                        Bagian {sec.code}: {sec.label}
                      </Text>
                      <Text style={[styles.drawerSectionProgress, { color: secColors.text }]}>
                        {answeredInSec}/{sec.count}
                      </Text>
                    </View>

                    <View style={styles.drawerSectionGrid}>
                      {sec.items.map((item: any) => {
                        const ans = jawabanMap[item.id];
                        const hasAnswer = ans?.jawaban && ans.jawaban.trim() !== '';
                        const isRagu = ans?.is_ragu;
                        const isCurrent = item.globalIndex === currentIndex;

                        let bg = '#f1f5f9';
                        let textColor = '#475569';

                        if (isRagu) {
                          bg = '#fef3c7';
                          textColor = '#b45309';
                        } else if (hasAnswer) {
                          bg = '#dcfce7';
                          textColor = '#15803d';
                        }

                        return (
                          <TouchableOpacity
                            key={item.id}
                            style={[
                              styles.gridItem,
                              { backgroundColor: bg },
                              isCurrent && styles.gridItemCurrent,
                            ]}
                            onPress={() => {
                              setCurrentIndex(item.globalIndex);
                              setShowDrawer(false);
                            }}
                          >
                            <Text style={[styles.gridItemText, { color: textColor }]}>
                              {item.nomorDalamJenis}
                            </Text>
                            {hasAnswer && (
                              <Text style={[styles.gridSubText, { color: textColor }]} numberOfLines={1}>
                                {ans?.jawaban}
                              </Text>
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
            </ScrollView>

            {/* Drawer Submit Button */}
            <TouchableOpacity
              style={[
                styles.drawerSubmitBtn,
                !isTombolSelesaiAktif
                  ? { backgroundColor: '#94a3b8' }
                  : stats.ragu > 0 && { backgroundColor: '#f59e0b' },
              ]}
              onPress={() => {
                setShowDrawer(false);
                handleRequestOpenSubmit();
              }}
            >
              {isTombolSelesaiAktif ? <CheckCircle size={18} color="#fff" /> : <Lock size={16} color="#fff" />}
              <Text style={styles.drawerSubmitBtnText}>
                {!isTombolSelesaiAktif
                  ? `Aktif ${batasMenitTombolSelesai} Menit Terakhir`
                  : stats.ragu > 0
                  ? `Ada ${stats.ragu} Soal Ragu-Ragu`
                  : 'Selesai & Kumpulkan Ujian'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Overlay Pernyataan & Tanda Tangan Daftar Hadir Siswa (In-Screen Overlay — Bebas Android Blur!) */}
      {showConfirmModal && (
        <View style={[styles.modalBackdropCenter, StyleSheet.absoluteFill, { zIndex: 1100 }]}>
          <ScrollView
            style={{ width: '100%' }}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            <View style={[styles.confirmCard, { width: '100%', maxWidth: 400 }]}>
              <ShieldCheck size={42} color="#1E257F" />
              <Text style={styles.confirmTitle}>
                {!(activeBankWajibDijawab && stats.unanswered > 0) && stats.ragu === 0
                  ? 'Pernyataan & Tanda Tangan Hadir'
                  : 'Kumpulkan Lembar Ujian?'}
              </Text>

              {/* Summary Box */}
              <View style={styles.confirmSummaryBox}>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Total Soal:</Text>
                  <Text style={styles.summaryVal}>{stats.total} butir</Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Sudah Dijawab:</Text>
                  <Text style={[styles.summaryVal, { color: '#16a34a' }]}>{stats.answered} butir</Text>
                </View>
                {stats.unanswered > 0 && (
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Belum Dijawab:</Text>
                    <Text style={[styles.summaryVal, { color: '#dc2626' }]}>{stats.unanswered} butir</Text>
                  </View>
                )}
                {stats.ragu > 0 && (
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Masih Ragu-ragu:</Text>
                    <Text style={[styles.summaryVal, { color: '#d97706', fontWeight: '800' }]}>{stats.ragu} butir</Text>
                  </View>
                )}
              </View>

              {/* Peringatan Kritis Jika Wajib Dijawab Aktif & Masih Ada Soal Belum Dikerjakan */}
              {activeBankWajibDijawab && stats.unanswered > 0 && (
                <View style={[styles.raguAlertBox, { backgroundColor: '#fef2f2', borderColor: '#fca5a5' }]}>
                  <AlertCircle size={18} color="#dc2626" />
                  <Text style={styles.raguAlertText}>
                    Ujian TIDAK DAPAT dikumpulkan karena masih ada {stats.unanswered} butir soal yang belum dikerjakan.
                  </Text>
                </View>
              )}

              {/* Peringatan Non-Blocking Jika Wajib Dijawab Nonaktif & Masih Ada Soal Kosong */}
              {!activeBankWajibDijawab && stats.unanswered > 0 && (
                <View style={[styles.raguAlertBox, { backgroundColor: '#fffbeb', borderColor: '#fcd34d' }]}>
                  <AlertCircle size={18} color="#d97706" />
                  <Text style={[styles.raguAlertText, { color: '#92400e' }]}>
                    Perhatian: Masih ada {stats.unanswered} butir soal yang belum dijawab. Kamu tetap diperbolehkan mengumpulkan, namun soal kosong akan bernilai 0.
                  </Text>
                </View>
              )}

              {/* Peringatan Kritis Jika Masih Ada Ragu-Ragu */}
              {stats.ragu > 0 && (
                <View style={styles.raguAlertBox}>
                  <AlertCircle size={18} color="#dc2626" />
                  <Text style={styles.raguAlertText}>
                    Ujian TIDAK DAPAT dikumpulkan karena masih ada {stats.ragu} butir soal berstatus ragu-ragu.
                  </Text>
                </View>
              )}

              {/* Item 3: Pernyataan & Kanvas Tanda Tangan Siswa (Saat tidak terkunci wajib jawab & tanpa ragu) */}
              {!(activeBankWajibDijawab && stats.unanswered > 0) && stats.ragu === 0 && (
                <View style={{ width: '100%', gap: 10, marginBottom: 12 }}>
                  {(() => {
                    const activeSoalPolicy = resolveSoalPolicySettings(settingsUjian);
                    if (activeSoalPolicy.isEsaiMinRelaxed) return null;
                    const shortEssays = soalList.filter((s: any) => {
                      if (s.jenis_soal !== 'esai') return false;
                      const ans = jawabanMap[s.id]?.jawaban || '';
                      return countPlainWords(ans) < activeSoalPolicy.effectiveMinEsaiWords;
                    });
                    if (shortEssays.length === 0) return null;
                    const nums = shortEssays
                      .map((s: any) => `No. ${s.nomorDalamJenis || s.nomor_urut}`)
                      .join(', ');
                    return (
                      <View
                        style={{
                          backgroundColor: '#fffbeb',
                          borderWidth: 1,
                          borderColor: '#fcd34d',
                          borderRadius: 10,
                          padding: 10,
                          flexDirection: 'row',
                          gap: 8,
                          alignItems: 'flex-start',
                        }}
                      >
                        <AlertCircle size={16} color="#d97706" />
                        <Text style={{ flex: 1, fontSize: 11.5, color: '#92400e', lineHeight: 16 }}>
                          Pengingat: Jawaban Esai {nums} masih kurang dari minimal {activeSoalPolicy.effectiveMinEsaiWords} kata. Kamu disarankan melengkapi uraian terlebih dahulu (atau tetap kumpulkan jika sudah yakin).
                        </Text>
                      </View>
                    );
                  })()}
                  <View
                    style={{
                      backgroundColor: '#ecfdf5',
                      borderWidth: 1,
                      borderColor: '#a7f3d0',
                      borderRadius: 10,
                      padding: 10,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#065f46', marginBottom: 3 }}>
                      Pernyataan Peserta Ujian:
                    </Text>
                    <Text style={{ fontSize: 11.5, color: '#1e293b', lineHeight: 17 }}>
                      Saya ({siswa?.nama || 'Siswa'}) menyatakan dengan sungguh-sungguh bahwa seluruh jawaban ujian {jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || 'CBT'} ini saya kerjakan sendiri dengan jujur, dan tanda tangan di bawah ini sah sebagai bukti Daftar Hadir Peserta Ujian.
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => setStudentStatementChecked((v) => !v)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      backgroundColor: '#f8fafc',
                      borderWidth: 1,
                      borderColor: studentStatementChecked ? '#1E257F' : '#cbd5e1',
                      borderRadius: 10,
                      padding: 10,
                    }}
                  >
                    <View
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 5,
                        borderWidth: 1.5,
                        borderColor: '#1E257F',
                        backgroundColor: studentStatementChecked ? '#1E257F' : '#fff',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {studentStatementChecked && <Check size={12} color="#fff" />}
                    </View>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155', flex: 1 }}>
                      Saya menyetujui pernyataan di atas.
                    </Text>
                  </TouchableOpacity>

                  <View>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155', marginBottom: 4 }}>
                      Tanda Tangan Peserta (Daftar Hadir):
                    </Text>
                    <StudentSignatureCanvas onChange={setStudentSignSvg} height={130} />
                  </View>
                </View>
              )}

              {/* Buttons */}
              <View style={styles.confirmBtnRow}>
                <TouchableOpacity
                  style={styles.confirmBtnCancel}
                  onPress={() => setShowConfirmModal(false)}
                  disabled={isSubmitting}
                >
                  <Text style={styles.confirmBtnCancelText}>Periksa Lagi</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.confirmBtnSubmit,
                    (stats.ragu > 0 || (activeBankWajibDijawab && stats.unanswered > 0) || !studentStatementChecked || !studentSignSvg) &&
                      styles.confirmBtnSubmitDisabled,
                  ]}
                  onPress={() => finalizeSubmission(false)}
                  disabled={
                    stats.ragu > 0 ||
                    (activeBankWajibDijawab && stats.unanswered > 0) ||
                    !studentStatementChecked ||
                    !studentSignSvg ||
                    isSubmitting
                  }
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.confirmBtnSubmitText}>
                      {activeBankWajibDijawab && stats.unanswered > 0
                        ? `Terkunci (${stats.unanswered} Belum)`
                        : stats.ragu > 0
                        ? 'Terkunci (Ada Ragu)'
                        : !studentStatementChecked || !studentSignSvg
                        ? 'Setujui & TTD Dulu'
                        : 'Kumpulkan & Hadir'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      )}

      {/* Banner In-Screen Peringatan Pelanggaran Kamera (Bukan Native Modal agar tidak memicu Android blur!) */}
      {Boolean(showViolationWarning) && (
        <View
          style={{
            position: 'absolute',
            top: Math.max(insets.top, 14) + 8,
            left: 14,
            right: 14,
            zIndex: 1180,
            backgroundColor: '#fef2f2',
            borderWidth: 2,
            borderColor: '#ef4444',
            borderRadius: 14,
            padding: 12,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            elevation: 14,
            shadowColor: '#dc2626',
            shadowOpacity: 0.25,
            shadowRadius: 8,
          }}
        >
          <ShieldAlert size={22} color="#dc2626" />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 11, fontWeight: '900', color: '#dc2626', textTransform: 'uppercase' }}>
              Peringatan Pengawasan Kamera
            </Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#7f1d1d', marginTop: 2, lineHeight: 17 }}>
              {showViolationWarning}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setShowViolationWarning(null)} style={{ padding: 4 }}>
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#dc2626' }}>Tutup</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Lightbox Zoom Gambar In-Screen (Bukan Native Modal agar 100% aman dari anti-cheat blur Android!) */}
      {Boolean(zoomImageState?.uri) && !isBlocked && sesi?.status !== 'diblokir' && (
        <CbtImageLightboxOverlay
          uri={zoomImageState?.uri || null}
          caption={zoomImageState?.caption}
          onClose={() => setZoomImageState(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#fff',
  },
  loadingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e293b',
    marginTop: 14,
  },
  loadingSub: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 4,
  },
  pausedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    zIndex: 999,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  pausedTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#fff',
    marginTop: 16,
  },
  pausedSub: {
    fontSize: 14,
    color: '#cbd5e1',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  topBar: {
    backgroundColor: '#fff',
    paddingTop: Platform.OS === 'ios' ? 52 : 44,
    paddingBottom: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  topBarMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBarSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  topBarMapel: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  topBarSiswa: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  timerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 6,
  },
  timerBoxUrgent: {
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  timerText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  timerTextUrgent: {
    color: '#dc2626',
  },
  refreshSoalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 4,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  refreshSoalBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#3740A1',
  },
  drawerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ede9fe',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 4,
  },
  drawerBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#3740A1',
  },
  cameraContainer: {
    position: 'absolute',
    right: 14,
    zIndex: 100,
  },
  cameraFrame: {
    width: 104,
    height: 130,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#22c55e',
    backgroundColor: '#000000',
    position: 'relative',
  },
  cameraLoadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  cameraBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: 5,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
    gap: 4,
  },
  cameraDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#22c55e',
  },
  cameraBadgeText: {
    fontSize: 8,
    fontWeight: '700',
    color: '#fff',
  },
  camMinimizeBtn: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    borderRadius: 10,
    padding: 3,
  },
  cameraMinimized: {},
  cameraMinimizedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 16,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    borderWidth: 1,
    borderColor: '#86efac',
    gap: 4,
  },
  questionScroll: {
    flex: 1,
  },
  questionContent: {
    padding: 16,
    paddingBottom: 90,
  },
  questionMetaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  questionNumBadge: {
    backgroundColor: '#3740A1',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  questionNumText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
  },
  badgeSoalType: {
    backgroundColor: '#e0e7ff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeSoalTypeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#3740A1',
  },
  bobotText: {
    fontSize: 12,
    color: '#64748b',
    marginLeft: 'auto',
  },
  pertanyaanText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#1e293b',
    lineHeight: 24,
    marginBottom: 20,
  },
  opsiContainer: {
    gap: 10,
  },
  opsiCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    gap: 12,
  },
  opsiCardSelected: {
    borderColor: '#3740A1',
    backgroundColor: '#f5f3ff',
  },
  opsiRadio: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
  },
  opsiRadioSelected: {
    borderColor: '#3740A1',
    backgroundColor: '#3740A1',
  },
  opsiRadioText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  opsiRadioTextSelected: {
    color: '#fff',
  },
  opsiContentText: {
    flex: 1,
    fontSize: 14,
    color: '#334155',
    lineHeight: 20,
  },
  opsiContentTextSelected: {
    color: '#1e257f',
    fontWeight: '600',
  },
  inputContainer: {
    marginTop: 8,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 8,
  },
  textInputIsian: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1e293b',
    backgroundColor: '#f8fafc',
  },
  textInputEsai: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1e293b',
    backgroundColor: '#f8fafc',
    minHeight: 120,
  },
  bottomBar: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
  },
  navBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    gap: 4,
  },
  navBtnDisabled: {
    opacity: 0.5,
  },
  navBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#3740A1',
  },
  navBtnTextDisabled: {
    color: '#94a3b8',
  },
  raguBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 5,
  },
  raguBtnActive: {
    backgroundColor: '#fef3c7',
    borderColor: '#f59e0b',
  },
  raguBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  raguBtnTextActive: {
    color: '#d97706',
  },
  navBtnPrimary: {
    flex: 1.15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: '#3740A1',
    gap: 4,
  },
  navBtnSubmit: {
    flex: 1.15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: '#16a34a',
    gap: 4,
  },
  navBtnPrimaryText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#fff',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  drawerSheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '75%',
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  drawerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  closeBtn: {
    padding: 4,
  },
  closeBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#3740A1',
  },
  legendContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendBox: {
    width: 12,
    height: 12,
    borderRadius: 3,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  drawerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingVertical: 8,
  },
  gridItem: {
    width: 48,
    height: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  gridItemCurrent: {
    borderWidth: 2,
    borderColor: '#3740A1',
  },
  gridItemText: {
    fontSize: 14,
    fontWeight: '700',
  },
  gridSubText: {
    fontSize: 10,
    fontWeight: '800',
  },
  drawerSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16a34a',
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 16,
    minHeight: 48,
    gap: 8,
  },
  drawerSubmitBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
  modalBackdropCenter: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  confirmCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 24,
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
  },
  confirmTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 12,
  },
  confirmSub: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  confirmSummaryBox: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 14,
    marginTop: 16,
    gap: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 13,
    color: '#475569',
  },
  summaryVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  confirmBtnRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
    width: '100%',
  },
  confirmBtnCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
  },
  confirmBtnCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  confirmBtnSubmit: {
    flex: 1,
    backgroundColor: '#3740A1',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnSubmitText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  raguAlertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 10,
    padding: 10,
    marginTop: 14,
    gap: 8,
  },
  raguAlertText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#b91c1c',
    lineHeight: 16,
  },
  confirmBtnSubmitDisabled: {
    backgroundColor: '#94a3b8',
    opacity: 0.7,
  },
  warningActionBtn: {
    width: '100%',
    backgroundColor: '#dc2626',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    minHeight: 48,
  },
  warningActionBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },

  // STEP 1 & 2 STYLES
  stepContainerDark: {
    flex: 1,
    backgroundColor: '#020617',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 24,
    paddingTop: Platform.OS === 'ios' ? 60 : 44,
  },
  stepHeaderCenter: {
    alignItems: 'center',
  },
  logoCircle: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#3740A1',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  logoCircleText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '900',
  },
  stepScanTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#fff',
    textAlign: 'center',
  },
  stepScanSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
  },
  scanBox: {
    width: '100%',
    maxWidth: 320,
    aspectRatio: 4 / 3,
    backgroundColor: '#0f172a',
    borderRadius: 24,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    position: 'relative',
  },
  scanFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanOverlayFrame: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    margin: 20,
  },
  corner: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: '#38bdf8',
  },
  cornerTL: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3 },
  laserBeam: {
    position: 'absolute',
    left: 20,
    right: 20,
    top: '50%',
    height: 2,
    backgroundColor: '#38bdf8',
  },
  scanHintText: {
    position: 'absolute',
    bottom: 12,
    fontSize: 11,
    color: '#cbd5e1',
    textAlign: 'center',
    paddingHorizontal: 16,
    fontWeight: '600',
  },
  cameraGuideCard: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 24,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
  },
  cameraGuideIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#e0e7ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  cameraGuideTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#3740A1',
    marginBottom: 8,
  },
  cameraGuideQuote: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1e293b',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 8,
  },
  cameraGuideNote: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 20,
  },
  cameraGuideBtn: {
    width: '100%',
    backgroundColor: '#3740A1',
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  cameraGuideBtnText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 13,
  },
  scanStudentBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
    width: '100%',
    maxWidth: 320,
    marginTop: 10,
  },
  scanStudentLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#38bdf8',
    letterSpacing: 1,
  },
  scanStudentName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#ffffff',
    marginTop: 2,
    textAlign: 'center',
  },
  scanStudentMeta: {
    fontSize: 11,
    color: '#94a3b8',
    marginTop: 2,
    textAlign: 'center',
  },
  scanControlsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    width: '100%',
    marginTop: 6,
  },
  flipCamBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(56, 189, 248, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
  },
  flipCamBtnText: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '700',
  },
  scanBottomAction: {
    width: '100%',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
  },
  scanNoticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    borderRadius: 14,
    padding: 12,
    width: '100%',
    maxWidth: 360,
  },
  scanNoticeText: {
    flex: 1,
    fontSize: 11,
    color: '#fde68a',
    lineHeight: 16,
    fontWeight: '500',
  },
  scanSystemFooter: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 4,
  },
  stepContainerLight: {
    flex: 1,
    backgroundColor: '#f1f5f9',
  },
  berandaHeader: {
    paddingTop: Platform.OS === 'ios' ? 52 : 44,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  berandaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  berandaTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#fff',
  },
  berandaSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 2,
  },
  badgeJenis: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeJenisText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  berandaContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 30,
  },
  blockedCard: {
    backgroundColor: '#fef2f2',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#fca5a5',
    padding: 16,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 12,
  },
  blockedCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#dc2626',
  },
  blockedCardSub: {
    fontSize: 11,
    color: '#991b1b',
    marginTop: 2,
    lineHeight: 16,
  },
  berandaCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  berandaCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 10,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  berandaCardTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#334155',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  pesertaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  pesertaAvatar: {
    width: 60,
    height: 70,
    borderRadius: 14,
    backgroundColor: '#e0e7ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pesertaAvatarText: {
    fontSize: 24,
    fontWeight: '800',
    color: '#3740A1',
  },
  pesertaNama: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
  },
  pesertaMeta: {
    fontSize: 12,
    color: '#64748b',
  },
  soalMetaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 12,
  },
  soalMetaItem: {
    width: '50%',
    paddingRight: 8,
  },
  soalMetaLabel: {
    fontSize: 10,
    color: '#94a3b8',
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  soalMetaVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
    marginTop: 2,
  },
  soalMetaValHighlight: {
    fontSize: 13,
    fontWeight: '800',
    color: '#3740A1',
    marginTop: 2,
  },
  berandaFooter: {
    backgroundColor: '#fff',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  startExamBtn: {
    backgroundColor: '#3740A1',
    paddingVertical: 14,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  startExamBtnDisabled: {
    backgroundColor: '#94a3b8',
  },
  startExamBtnBlocked: {
    backgroundColor: '#dc2626',
  },
  startExamBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '800',
  },
  berandaRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  berandaRefreshBtnText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  blockedRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#f87171',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
    marginTop: 10,
    width: '100%',
  },
  blockedRefreshBtnText: {
    color: '#dc2626',
    fontSize: 12,
    fontWeight: '800',
  },
  blockedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    zIndex: 999,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  blockedOverlayTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#ef4444',
    marginTop: 16,
  },
  blockedOverlaySub: {
    fontSize: 14,
    color: '#e2e8f0',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  // Bar Navigasi Kelompok Jenis Soal (Bagian A/B/C)
  sectionSwitcherBar: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingVertical: 8,
  },
  sectionSwitcherScroll: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  sectionSwitcherPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionSwitcherCodeBadge: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sectionSwitcherCodeText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#334155',
  },
  sectionSwitcherLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  sectionSwitcherCountPill: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 10,
  },
  sectionSwitcherCountText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#475569',
  },
  // Drawer Daftar Soal Dikelompokkan Per Jenis Soal
  drawerGroupedScroll: {
    paddingVertical: 6,
    paddingBottom: 14,
    gap: 14,
  },
  drawerSectionBlock: {
    gap: 8,
  },
  drawerSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  drawerSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  drawerSectionProgress: {
    fontSize: 11,
    fontWeight: '800',
  },
  drawerSectionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  // Proteksi Input & Peringatan Anti-Terjemahan
  inputHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  inputGuardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  inputGuardPillSecure: {
    backgroundColor: '#eef2ff',
    borderColor: '#c7d2fe',
  },
  inputGuardPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#15803d',
  },
  inputGuardPillTextSecure: {
    color: '#1E257F',
  },
  inputSecurityBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  inputSecurityBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#92400e',
    lineHeight: 16,
  },
});
