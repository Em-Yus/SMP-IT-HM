import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../services/supabaseClient';
import { resolveFreshSiswaSession } from '../../utils/resolveFreshSiswaSession';
import Swal from 'sweetalert2';
import CryptoJS from 'crypto-js';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  Clock, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight,
  ShieldCheck, ShieldAlert, Video, Flag, Save, RefreshCw, Send,
  User, BookOpen, PauseCircle, PlayCircle, Eye, AlertOctagon,
  Camera, Check, X, QrCode, LogOut, Sparkles, Lock, Minimize2, Maximize2
} from 'lucide-react';
import {
  evaluateShortAnswer,
  evaluateAnswersBatchWithAI,
  evaluateEssayLocalFallback,
} from '../../services/cbt/aiGradingService';
import {
  calculateCbtFinalScore,
  resolveCbtSkemaKonversi,
  DEFAULT_CBT_KKM,
  fetchMapelKkm,
} from '../../services/cbt/scoringService';
import { useEdgeFaceLandmarker } from '../../hooks/cbt/useEdgeFaceLandmarker';
import CbtMathRenderer from '../../components/cbt/CbtMathRenderer';
import SignatureCanvas from '../../components/cbt/SignatureCanvas';
import CbtZoomableImage from '../../components/cbt/CbtZoomableImage';
import CbtSecureKeyboard from '../../components/cbt/CbtSecureKeyboard';
import { checkSiswaCbtExamEligibility, clearSiswaEligibilityCache } from '../../utils/cbtKeuanganHelper';
import { parseBankDeskripsiMeta } from '../../utils/cbtKisiKisiHelper';
import { computeStudentExamRanks, isActiveStudentRow } from '../../utils/cbtRankingHelper';
import {
  evaluateTextInputBurst,
  applySecureKeyAction,
} from '../../utils/cbtAntiTranslateHelper';
import {
  DEFAULT_CBT_SOAL_POLICY,
  resolveSoalPolicySettings,
  countPlainWords,
  enforceMaxWordsInput,
  filterExamQuestionsByPolicy,
  normalizeJenisSoal,
  annotateExamQuestionsBySection,
  buildExamSectionGroups,
} from '../../utils/cbtSoalGroupingHelper';
import {
  DEFAULT_CBT_TIME_SETTINGS,
  resolveExamTimeFlags,
  mergeExamTimeSettings,
  buildExamDateTimeMs,
  evaluateExamScheduleWindow,
  resolveSessionFinishDeadline,
} from '../../utils/cbtExamTimeHelper';
import { autoFinalizeExpiredCbtSessions } from '../../services/cbt/cbtAutoFinalizeService';
import {
  resolveJadwalRemedialSusulanFlags,
  extractRemedialBaseScore,
  upsertRemedialBaseScoreTag,
  countAnsweredQuestions,
  fetchMinRegularPassingScore,
  applyRemedialSusulanScoreRule,
} from '../../utils/cbtRemedialSusulanHelper';

const SECRET_KEY = import.meta.env.VITE_KARTU_SISWA_SECRET || "KARTU_SISWA_SECRET";

// Helper retry otomatis dengan backoff + jitter untuk operasi tulis Supabase saat 113+ siswa submit serentak
async function runSupabaseMutationWithRetry(executor, maxAttempts = 3) {
  let lastError = null;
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

// Mode layar penuh dinonaktifkan agar siswa pengguna iPhone/iOS tidak terblokir saat ujian

// Helper robust parsing opsi jawaban pilihan ganda
const parseOpsiJawaban = (rawOpsi) => {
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
    return parsed.map((item, idx) => {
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
          text: String(val?.text ?? val?.teks ?? ''),
          gambar_url: val?.gambar_url,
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
const processExamQuestions = (rawSoals, isAcakSoal, isAcakOpsi, siswaId, seedKey) => {
  if (!rawSoals || rawSoals.length === 0) return [];

  // Deterministic LCG-based Fisher-Yates shuffle
  const deterministicShuffle = (array, seed) => {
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

  const sortByOrder = (a, b) => {
    const na = Number(a?.nomor_urut) || 0;
    const nb = Number(b?.nomor_urut) || 0;
    if (na !== nb) return na - nb;
    return (Number(a?.id) || 0) - (Number(b?.id) || 0);
  };

  // 1. Pisahkan & urutkan soal berdasarkan jenis soal (PG -> Jawaban Singkat -> Esai)
  const pgList = rawSoals.filter((s) => normalizeJenisSoal(s?.jenis_soal) === 'pg').sort(sortByOrder);
  const isianList = rawSoals.filter((s) => normalizeJenisSoal(s?.jenis_soal) === 'isian').sort(sortByOrder);
  const esaiList = rawSoals.filter((s) => normalizeJenisSoal(s?.jenis_soal) === 'esai').sort(sortByOrder);

  // 2. Acak soal per jenis soal secara mandiri jika isAcakSoal bernilai true
  const shuffledPg = isAcakSoal ? deterministicShuffle(pgList, baseSeed + 101) : pgList;
  const shuffledIsian = isAcakSoal ? deterministicShuffle(isianList, baseSeed + 202) : isianList;
  const shuffledEsai = isAcakSoal ? deterministicShuffle(esaiList, baseSeed + 303) : esaiList;

  // 3. Gabungkan dalam urutan baku: Pilihan Ganda -> Jawaban Singkat -> Esai
  const orderedSoals = [...shuffledPg, ...shuffledIsian, ...shuffledEsai];

  // 4. Acak opsi jawaban untuk Pilihan Ganda jika isAcakOpsi bernilai true
  const mappedSoals = orderedSoals.map((soal) => {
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

export default function CbtUjianSiswa() {
  const { jadwalId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawModeParam = String(searchParams.get('mode') || '').trim().toLowerCase();
  const examMode = rawModeParam === 'remedial' ? 'remedial' : rawModeParam === 'susulan' ? 'susulan' : '';
  const pendingRemedialSesiRef = useRef(null);

  // Workflow Step: 'scan' | 'beranda' | 'soal'
  const [currentStep, setCurrentStep] = useState('scan');

  // Scanner & Verifikasi Kartu Siswa
  const [isVerifyingCard, setIsVerifyingCard] = useState(false);
  const [isCardVerified, setIsCardVerified] = useState(false);
  const [cameraList, setCameraList] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [cameraFacing, setCameraFacing] = useState('user'); // 'user' (depan) | 'environment' (belakang)
  const [scannerError, setScannerError] = useState('');
  const [isCameraMinimized, setIsCameraMinimized] = useState(false);

  const scannerRef = useRef(null);
  const isVerifyingCardRef = useRef(false);
  const isCardVerifiedRef = useRef(false);
  const isResumingRef = useRef(false);

  useEffect(() => {
    isVerifyingCardRef.current = isVerifyingCard;
  }, [isVerifyingCard]);

  useEffect(() => {
    isCardVerifiedRef.current = isCardVerified;
  }, [isCardVerified]);

  // State Ujian & Siswa
  const [jadwal, setJadwal] = useState(null);
  const [soalList, setSoalList] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [jawabanState, setJawabanState] = useState({});
  const [sesiSiswa, setSesiSiswa] = useState(null);
  const [currentSiswa, setCurrentSiswa] = useState(null);
  const [settingsUjian, setSettingsUjian] = useState(null);

  const [sisaDetik, setSisaDetik] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Proteksi Anti-Terjemahan & Keyboard Aman Aplikasi
  const [activeBankKeyboardAman, setActiveBankKeyboardAman] = useState(false);
  const [activeBankWajibDijawab, setActiveBankWajibDijawab] = useState(false);
  const activeBankWajibDijawabRef = useRef(false);
  const [activeBankModeBerkelanjutan, setActiveBankModeBerkelanjutan] = useState(true);
  const activeBankModeBerkelanjutanRef = useRef(true);
  const activeBankSkemaRef = useRef(null);
  const activeMapelKkmRef = useRef(null);
  const [secureKeyboardExpanded, setSecureKeyboardExpanded] = useState(true);
  const [inputSecurityWarning, setInputSecurityWarning] = useState('');
  const inputSecurityTimerRef = useRef(null);
  const lastInputViolationLogAtRef = useRef(0);
  const answerInputRef = useRef(null);
  const questionCardRef = useRef(null);

  // Antrean debounce auto-save ketikan teks + antrean retry jawaban tertunda saat jaringan putus
  const answerSyncTimersRef = useRef({});
  const pendingAnswerSyncRef = useRef({});
  const failedAnswerQueueRef = useRef({});
  const answerRetryInFlightRef = useRef(false);
  const [unsyncedAnswerCount, setUnsyncedAnswerCount] = useState(0);

  // Refs untuk sinkronisasi state tanpa stale closure di dalam hook/callback
  const sesiSiswaRef = useRef(sesiSiswa);
  useEffect(() => {
    sesiSiswaRef.current = sesiSiswa;
  }, [sesiSiswa]);

  const settingsUjianRef = useRef(settingsUjian);
  useEffect(() => {
    settingsUjianRef.current = settingsUjian;
  }, [settingsUjian]);

  const isBlockedRef = useRef(isBlocked);
  useEffect(() => {
    isBlockedRef.current = isBlocked;
  }, [isBlocked]);

  const isPausedRef = useRef(isPaused);
  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  const currentStepRef = useRef(currentStep);
  useEffect(() => {
    currentStepRef.current = currentStep;
  }, [currentStep]);

  const isSubmittingRef = useRef(isSubmitting);
  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  const soalListRef = useRef(soalList);
  useEffect(() => {
    soalListRef.current = soalList;
  }, [soalList]);

  const jawabanStateRef = useRef(jawabanState);
  useEffect(() => {
    jawabanStateRef.current = jawabanState;
  }, [jawabanState]);

  const jadwalRef = useRef(jadwal);
  useEffect(() => {
    jadwalRef.current = jadwal;
  }, [jadwal]);

  // Penyebab pemblokiran, jumlah kali terblokir (maks 3x, ke-4 otomatis selesai), durasi blokir otomatis, pesan pengawas, sinkron waktu, & flag keluar aman
  const [blockReason, setBlockReason] = useState('');
  const [blockCount, setBlockCount] = useState(0);
  const blockCountRef = useRef(0);
  blockCountRef.current = blockCount;
  const [blockedAtMs, setBlockedAtMs] = useState(null);
  const [blockCountdownSec, setBlockCountdownSec] = useState(null);
  const strictActionCooldownRef = useRef(0);
  const enteredSoalAtRef = useRef(0);
  const pendingBlockSyncRef = useRef(null);
  const pendingBlockFlushingRef = useRef(false);
  const autoUnlockingRef = useRef(false);
  const eligibilityReasonRef = useRef(null);
  const lastProctorWatchingAtRef = useRef(0);
  const triggerImmediateFeedRef = useRef(null);
  const timerSaveIntervalMsRef = useRef(60000 + Math.floor(Math.random() * 10000));
  const [proctorMessage, setProctorMessage] = useState('');
  const [proctorMsgCountdown, setProctorMsgCountdown] = useState(10);
  const lastDbMsgIdRef = useRef(0);
  const lastMsgDedupeRef = useRef({ text: '', ts: 0 });
  const proctorMsgTimerRef = useRef(null);
  const isLeavingSafelyRef = useRef(false);
  const autoFinishingRef = useRef(false);
  const proctorFinishHandledRef = useRef(false);
  const dispensasiRevokedHandledRef = useRef(false);
  const eligibilityCheckInFlightRef = useRef(false);
  const verifyActiveEligibilityRef = useRef(null);
  const [cameraWarning, setCameraWarning] = useState(null); // { strike, text, type }
  const cameraWarningTimerRef = useRef(null);
  const isWarningControlFocusedRef = useRef(false);
  const faceViolationReasonRef = useRef('');
  const lastDbSisaDetikRef = useRef(null);
  const lastTickMsRef = useRef(null);
  const lastSavedTickAtRef = useRef(0);

  // Item 3: Pop-up Pernyataan & Tanda Tangan Siswa saat Selesai Ujian (menjadi Daftar Hadir)
  const [isFinishSignModalOpen, setIsFinishSignModalOpen] = useState(false);
  const [studentStatementChecked, setStudentStatementChecked] = useState(false);
  const [studentSignDataUrl, setStudentSignDataUrl] = useState('');

  const showProctorMessagePopup = (msgText, dbId = null) => {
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

  const loadLatestBlockMeta = async (sesiId) => {
    if (!sesiId) return { count: 0, reason: '', blockedAtMs: Date.now() };
    try {
      const { data: logs } = await supabase
        .from('cbt_log_pelanggaran')
        .select('*')
        .eq('sesi_id', sesiId)
        .order('id', { ascending: false })
        .limit(30);
      const list = logs || [];
      const blockLogs = list.filter((l) => l.jenis_pelanggaran === 'pemblokiran_sesi');
      const count = blockLogs.length;
      const latestBlock = blockLogs[0];
      const latest = latestBlock || list.find((l) => l.keterangan);
      const rawTs = latestBlock?.created_at || latestBlock?.waktu || latestBlock?.timestamp || latest?.created_at;
      const parsedTs = rawTs ? new Date(rawTs).getTime() : NaN;
      const safeBlockedAtMs = Number.isFinite(parsedTs) ? Math.min(parsedTs, Date.now()) : Date.now();
      return { count, reason: latest?.keterangan || '', blockedAtMs: safeBlockedAtMs };
    } catch {
      return { count: 0, reason: '', blockedAtMs: Date.now() };
    }
  };

  const syncSisaDetikToDb = async (sesiId, seconds) => {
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

  const getFaceAnomalyMeta = (type) => {
    if (type === 'multiple_faces') {
      return {
        label: 'Terdeteksi Lebih dari Satu Wajah',
        guidance: 'Pastikan hanya Anda sendiri yang berada di depan kamera ujian.',
        badge: 'Lebih dari 1 Wajah!',
      };
    }
    if (type === 'look_left_right') {
      return {
        label: 'Menoleh ke Kiri / Kanan',
        guidance: 'Mohon arahkan pandangan dan wajah kembali ke layar ujian.',
        badge: 'Menoleh!',
      };
    }
    if (type === 'tilt_up_down') {
      return {
        label: 'Posisi Wajah Terlalu Menunduk / Mendongak',
        guidance: 'Mohon sesuaikan posisi wajah atau perangkat agar menghadap kamera dengan jelas.',
        badge: 'Posisi Wajah!',
      };
    }
    return {
      label: 'Wajah Tidak Terdeteksi pada Kamera',
      guidance: 'Pastikan wajah Anda berada di depan kamera dan terlihat dengan jelas.',
      badge: 'Wajah Tidak Terlihat!',
    };
  };

  const scheduleCameraWarningDismiss = () => {
    if (cameraWarningTimerRef.current) {
      clearTimeout(cameraWarningTimerRef.current);
      cameraWarningTimerRef.current = null;
    }
    cameraWarningTimerRef.current = setTimeout(() => {
      if (isWarningControlFocusedRef.current) return;
      setCameraWarning(null);
      cameraWarningTimerRef.current = null;
    }, 4500);
  };

  const showCameraWarningBanner = (strikeNum, type) => {
    const meta = getFaceAnomalyMeta(type);
    const clampedStrike = Math.min(3, Math.max(1, Number(strikeNum) || 1));
    setCameraWarning({
      strike: clampedStrike,
      type,
      text: `Peringatan Kamera (${clampedStrike}/3): ${meta.label}. ${meta.guidance}`,
    });
    scheduleCameraWarningDismiss();
  };

  const handlePauseRedirect = () => {
    if (isLeavingSafelyRef.current) return;
    isLeavingSafelyRef.current = true;
    setIsPaused(true);
    const curSesi = sesiSiswaRef.current;
    if (curSesi?.id && sisaDetikRef.current > 0) {
      syncSisaDetikToDb(curSesi.id, sisaDetikRef.current);
    }
    try { Swal.close(); } catch (_) {}
    Swal.fire({
      icon: 'info',
      title: 'Ujian Dijeda Pengawas',
      text: 'Kamu diarahkan kembali ke halaman Jadwal Ujian tanpa terblokir dan dapat melanjutkan kapan pun.',
      timer: 2000,
      showConfirmButton: false,
    }).finally(() => {
      navigate('/cbt/jadwal-siswa', { replace: true });
    });
  };

  // Handler instan saat Kepala Sekolah mencabut izin dispensasi ujian di tengah pengerjaan / verifikasi
  const handleDispensasiRevokedRedirect = async (sisaTunggakan = 0) => {
    if (dispensasiRevokedHandledRef.current || isLeavingSafelyRef.current || isSubmittingRef.current) return;
    dispensasiRevokedHandledRef.current = true;
    isLeavingSafelyRef.current = true;
    if (cameraWarningTimerRef.current) {
      clearTimeout(cameraWarningTimerRef.current);
      cameraWarningTimerRef.current = null;
    }
    setCameraWarning(null);
    setIsBlocked(false);
    isBlockedRef.current = false;
    setIsPaused(true);
    setIsFinishSignModalOpen(false);
    try { Swal.close(); } catch (_) {}

    const curSesi = sesiSiswaRef.current;
    if (curSesi?.id && curSesi.status !== 'selesai') {
      try {
        const currentRem = Math.max(0, Math.floor(sisaDetikRef.current || 0));
        await supabase
          .from('cbt_sesi_siswa')
          .update({
            status: 'dijeda',
            ...(currentRem > 0 ? { sisa_detik: currentRem } : {}),
          })
          .eq('id', curSesi.id)
          .neq('status', 'selesai');
      } catch (_e) {}
    }

    const tunggakanHtml =
      sisaTunggakan > 0
        ? `<p class="mt-2 text-xs font-bold text-red-700">Sisa tunggakan: Rp ${Number(sisaTunggakan).toLocaleString('id-ID')}</p>`
        : '';

    Swal.fire({
      icon: 'warning',
      title: 'Izin Ujian Dicabut',
      html: `
        <div class="text-sm text-gray-700 leading-relaxed">
          <p>Izin dispensasi ujian CBT kamu telah dicabut oleh <strong>Kepala Sekolah</strong>. Jawaban yang sudah terisi dan sisa waktu kamu tetap tersimpan aman.</p>
          ${tunggakanHtml}
          <p class="mt-2 text-xs text-gray-500">Silakan hubungi Bendahara Sekolah atau Kepala Sekolah.</p>
        </div>
      `,
      confirmButtonText: 'Kembali ke Jadwal Ujian',
      confirmButtonColor: '#dc2626',
      allowOutsideClick: false,
    }).finally(() => {
      navigate('/cbt/jadwal-siswa', { replace: true });
    });
  };

  // Re-verifikasi kelayakan keuangan selama berada di halaman ujian (hanya mengeluarkan jika server konfirmasi BELUM_LUNAS)
  const verifyActiveEligibility = async (forceRefresh = false) => {
    const activeSiswaId = currentSiswa?.id;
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
        jadwalId: activeJ?.id || jadwalId,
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
      // Abaikan error jaringan sesaat saat sedang mengerjakan soal
    } finally {
      eligibilityCheckInFlightRef.current = false;
    }
  };
  verifyActiveEligibilityRef.current = verifyActiveEligibility;

  // Pemantauan realtime pencabutan izin Kepala Sekolah (hemat kuota: tanpa postgres_changes data_surat massal;
  // polling 60 detik hanya aktif bagi pemegang DISPENSASI_KEPSEK, siswa LUNAS/CABANG 0 query berulang)
  useEffect(() => {
    if (!currentSiswa?.id) return;
    const sid = currentSiswa.id;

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
      supabase.removeChannel(personalDispChannel);
    };
  }, [currentSiswa?.id, jadwalId]);

  // Handler instan ketika pengawas menyelesaikan ujian siswa ("Selesai" / "Selesai Semua")
  const handleProctorFinishRedirect = async () => {
    if (proctorFinishHandledRef.current || isSubmittingRef.current) return;
    proctorFinishHandledRef.current = true;
    isLeavingSafelyRef.current = true;
    setIsBlocked(false);
    isBlockedRef.current = false;
    setIsFinishSignModalOpen(false);
    try { Swal.close(); } catch (_) {}

    const curSesi = sesiSiswaRef.current;
    const activeSoals = soalListRef.current || [];
    const activeAnswers = jawabanStateRef.current || {};
    const activeJadwal = jadwalRef.current;

    // Simpan & hitung skor jawaban siswa yang sudah diisi (dibatasi timeout singkat agar langsung pindah halaman)
    if (curSesi?.id && activeSoals.length > 0) {
      const quickFinalize = async () => {
        try {
          let totalSkorPG = 0;
          let maxBobotPG = 0;
          let countPG = 0;
          let totalSkorIsian = 0;
          let maxBobotIsian = 0;
          let countIsian = 0;
          let totalSkorEsai = 0;
          let maxBobotEsai = 0;
          let countEsai = 0;
          const upsertRows = [];

          for (const soal of activeSoals) {
            const userAns = activeAnswers[soal.id]?.jawaban || '';
            const bobot = parseFloat(soal.bobot_nilai || 1);
            if (soal.jenis_soal === 'pg') {
              countPG++;
              maxBobotPG += bobot;
              const isBenar =
                String(userAns).trim() !== '' &&
                String(userAns).trim().toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
              const skor = isBenar ? bobot : 0;
              totalSkorPG += skor;
              upsertRows.push({
                sesi_id: curSesi.id,
                soal_id: soal.id,
                jawaban_siswa: userAns,
                is_benar: isBenar,
                skor_final_guru: skor,
                status_koreksi: 'otomatis_ai',
                updated_at: new Date().toISOString(),
              });
            } else if (soal.jenis_soal === 'isian') {
              countIsian++;
              maxBobotIsian += bobot;
              const evalRes = evaluateShortAnswer(userAns, soal.kunci_jawaban, bobot);
              totalSkorIsian += evalRes.score;
              upsertRows.push({
                sesi_id: curSesi.id,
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
              maxBobotEsai += bobot;
              upsertRows.push({
                sesi_id: curSesi.id,
                soal_id: soal.id,
                jawaban_siswa: userAns,
                updated_at: new Date().toISOString(),
              });
            }
          }

          if (upsertRows.length > 0) {
            await supabase
              .from('cbt_jawaban_siswa')
              .upsert(upsertRows, { onConflict: 'sesi_id, soal_id' });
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
            skorPg: totalSkorPG,
            maxBobotPg: maxBobotPG,
            countPg: countPG,
            skorIsian: totalSkorIsian,
            maxBobotIsian: maxBobotIsian,
            countIsian: countIsian,
            skorEsai: totalSkorEsai,
            maxBobotEsai: maxBobotEsai,
            countEsai: countEsai,
            skemaKonversi: skema,
            kkm: mapelKkm,
          });
          const isRemedialProctor = Boolean(curSesi?.is_remedial || examMode === 'remedial');
          const isSusulanProctor = Boolean(curSesi?.is_susulan || examMode === 'susulan');
          let finalNilaiProctor = scoreResult.finalScore;
          if (isRemedialProctor || isSusulanProctor) {
            const minPassInfo = await fetchMinRegularPassingScore(supabase, {
              jadwalId: activeJadwal?.id || jadwalId,
              siswaId: curSesi?.siswa_id || currentSiswa?.id,
              siswaKelas: currentSiswa?.kelas || '',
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
              baseScore: extractRemedialBaseScore(curSesi?.catatan_pengawas),
            }).finalScore;
          }

          await supabase
            .from('cbt_sesi_siswa')
            .update({
              status: 'selesai',
              waktu_selesai: new Date().toISOString(),
              sisa_detik: 0,
              skor_pg: totalSkorPG,
              skor_isian: totalSkorIsian,
              skor_esai: totalSkorEsai,
              nilai_akhir: finalNilaiProctor,
            })
            .eq('id', curSesi.id);
        } catch (_e) {}
      };

      await Promise.race([
        quickFinalize(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    }

    Swal.fire({
      icon: 'success',
      title: 'Ujian Diselesaikan Pengawas',
      text: 'Sesi ujian kamu telah diselesaikan dan jawaban tersimpan. Kembali ke halaman Jadwal Ujian...',
      timer: 1500,
      showConfirmButton: false,
      allowOutsideClick: false,
    }).finally(() => {
      navigate('/cbt/jadwal-siswa', { replace: true });
    });
  };

  const getPendingBlockStorageKey = (sesiId) => `cbt_pending_block_web_${sesiId}`;

  const savePendingBlockLocal = (payload) => {
    if (!payload?.sesiId) return;
    try {
      localStorage.setItem(getPendingBlockStorageKey(payload.sesiId), JSON.stringify(payload));
    } catch (_e) {}
  };

  const clearPendingBlockLocal = (sesiId) => {
    if (!sesiId) return;
    try {
      localStorage.removeItem(getPendingBlockStorageKey(sesiId));
    } catch (_e) {}
  };

  const handleAutoFinishOnFourthBlock = async (curSesi, reason) => {
    if (autoFinishingRef.current) return;
    autoFinishingRef.current = true;
    isLeavingSafelyRef.current = true;
    pendingBlockSyncRef.current = null;
    if (curSesi?.id) clearPendingBlockLocal(curSesi.id);
    try { Swal.close(); } catch (_) {}

    if (curSesi?.id) {
      try {
        await runSupabaseMutationWithRetry(() =>
          supabase.from('cbt_log_pelanggaran').insert([
            {
              sesi_id: curSesi.id,
              jenis_pelanggaran: 'pemblokiran_sesi',
              durasi_detik: 0,
              keterangan: `Pemblokiran ke-4 (Otomatis Selesai Ujian): ${reason}`,
            },
          ])
        );
      } catch (_) {}
    }

    await handleSubmitUjian(true);
    Swal.fire({
      icon: 'warning',
      title: 'Ujian Otomatis Diselesaikan',
      html: `Kamu telah terblokir sebanyak <b>4 kali</b> (batas maksimal 3 kali).<br/><small style="color:#b91c1c;">Penyebab terakhir: ${reason}</small>`,
      confirmButtonText: 'Kembali ke Jadwal',
      confirmButtonColor: '#1E257F',
      allowOutsideClick: false,
    }).then(() => {
      navigate('/cbt/jadwal-siswa');
    });
  };

  // Sinkronisasi pemblokiran lokal ke Supabase dengan auto-retry (tahan saat jaringan terputus/tab dibekukan browser)
  const flushPendingBlockSync = async () => {
    const pending = pendingBlockSyncRef.current;
    if (!pending?.sesiId || pendingBlockFlushingRef.current) return false;
    pendingBlockFlushingRef.current = true;

    try {
      // 1. Catat log pelanggaran spesifik (mis. tab_switch / keluar_fokus_layar / tombol_kembali) bila belum tersimpan
      if (pending.jenisPelanggaran && !pending.syncedLogJenis) {
        await runSupabaseMutationWithRetry(() =>
          supabase.from('cbt_log_pelanggaran').insert([
            {
              sesi_id: pending.sesiId,
              jenis_pelanggaran: pending.jenisPelanggaran,
              durasi_detik: 1,
              keterangan: pending.reason,
            },
          ])
        );
        pending.syncedLogJenis = true;
        savePendingBlockLocal(pending);
      }

      // 2. Cek jumlah riwayat pemblokiran aktual di database untuk menegakkan batas blokir ke-4 otomatis selesai
      if (!pending.syncedBlockLog) {
        const meta = await loadLatestBlockMeta(pending.sesiId);
        const authoritativeNextNum = Math.max(meta.count + 1, pending.optimisticBlockNum || 1);
        if (authoritativeNextNum >= 4) {
          const curSesi = sesiSiswaRef.current || { id: pending.sesiId };
          pendingBlockSyncRef.current = null;
          clearPendingBlockLocal(pending.sesiId);
          await handleAutoFinishOnFourthBlock(curSesi, pending.reason);
          return true;
        }
        blockCountRef.current = authoritativeNextNum;
        setBlockCount(authoritativeNextNum);

        await runSupabaseMutationWithRetry(() =>
          supabase.from('cbt_log_pelanggaran').insert([
            {
              sesi_id: pending.sesiId,
              jenis_pelanggaran: 'pemblokiran_sesi',
              durasi_detik: 0,
              keterangan: pending.reason,
            },
          ])
        );
        pending.syncedBlockLog = true;
        savePendingBlockLocal(pending);
      }

      // 3. Perbarui status sesi siswa menjadi 'diblokir' di database (retry otomatis bila sempat terputus)
      const currentRemaining = Math.max(0, Math.floor(sisaDetikRef.current || 0));
      lastDbSisaDetikRef.current = currentRemaining;
      await runSupabaseMutationWithRetry(() =>
        supabase
          .from('cbt_sesi_siswa')
          .update({
            status: 'diblokir',
            total_pelanggaran: pending.totalPelanggaran,
            ...(currentRemaining > 0 ? { sisa_detik: currentRemaining } : {}),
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
              siswaId: currentSiswa?.id,
              status: 'diblokir',
              reason: pending.reason,
            },
          }).catch(() => {});
        } catch (_e) {}
      }

      return true;
    } catch (err) {
      console.warn('Sinkron blokir ke Supabase tertunda (layar tetap terkunci lokal, akan otomatis diulang):', err);
      return false;
    } finally {
      pendingBlockFlushingRef.current = false;
    }
  };
  const flushPendingBlockSyncRef = useRef(flushPendingBlockSync);
  flushPendingBlockSyncRef.current = flushPendingBlockSync;

  // Helper Eksekusi Pemblokiran Siswa Secara Instan 0ms (Local-First) lalu Sinkron ke Database di Latar Belakang
  const triggerBlockStudent = async (
    reason = 'Pelanggaran pengawasan ujian AI',
    totalPelanggaran = null,
    violationJenis = null
  ) => {
    if (isBlockedRef.current || isLeavingSafelyRef.current || autoFinishingRef.current) return;

    const curSesi = sesiSiswaRef.current;
    const cleanReason = reason || 'Pelanggaran keamanan pengawasan ujian';
    const nowMs = Date.now();
    const optimisticBlockNum = Math.max(0, blockCountRef.current || 0) + 1;

    // 1. KUNCI LAYAR LOKAL SECARA SINKRON (0 ms, TANPA menunggu respons jaringan/Supabase!)
    isBlockedRef.current = true;
    blockCountRef.current = optimisticBlockNum;
    setBlockCount(optimisticBlockNum);
    setBlockReason(cleanReason);
    setBlockedAtMs(nowMs);
    setIsBlocked(true);
    try { Swal.close(); } catch (_) {}

    if (curSesi?.id) {
      const finalCount = totalPelanggaran ?? ((curSesi.total_pelanggaran || 0) + 1);
      setSesiSiswa((prev) => (prev ? { ...prev, status: 'diblokir', total_pelanggaran: finalCount } : prev));

      const pendingPayload = {
        sesiId: curSesi.id,
        jenisPelanggaran: violationJenis || null,
        reason: cleanReason,
        totalPelanggaran: finalCount,
        blockedAtMs: nowMs,
        optimisticBlockNum,
        syncedLogJenis: false,
        syncedBlockLog: false,
      };
      pendingBlockSyncRef.current = pendingPayload;
      savePendingBlockLocal(pendingPayload);

      // 2. Sinkronkan ke Supabase di latar belakang (bila tab dibekukan browser, otomatis retry saat kembali ke tab)
      await flushPendingBlockSync();
    }
  };

  // Helper Ketat Penuh: langsung blokir instan 0ms & catat pelanggaran saat blokir_tekan_tombol aktif
  const triggerStrictKeyViolation = async (jenis, keterangan) => {
    if (
      isBlockedRef.current ||
      isLeavingSafelyRef.current ||
      isSubmittingRef.current ||
      autoFinishingRef.current ||
      currentStepRef.current !== 'soal'
    ) {
      return;
    }
    const curSettings = settingsUjianRef.current;
    if (curSettings && curSettings.blokir_tekan_tombol === false) return;

    const now = Date.now();
    if (now - strictActionCooldownRef.current < 1500) return;
    strictActionCooldownRef.current = now;

    await triggerBlockStudent(keterangan, null, jenis);
  };
  const triggerStrictKeyViolationRef = useRef(triggerStrictKeyViolation);
  triggerStrictKeyViolationRef.current = triggerStrictKeyViolation;

  // Retry otomatis sinkronisasi blokir ke Supabase saat siswa kembali ke tab / koneksi pulih
  useEffect(() => {
    if (!isBlocked || !sesiSiswa?.id) return;

    const retryIfPending = () => {
      if (pendingBlockSyncRef.current && !document.hidden) {
        flushPendingBlockSyncRef.current?.();
      }
    };

    const onVisibilityReturn = () => {
      if (!document.hidden) retryIfPending();
    };

    document.addEventListener('visibilitychange', onVisibilityReturn);
    window.addEventListener('focus', retryIfPending);
    window.addEventListener('online', retryIfPending);
    const retryInterval = setInterval(retryIfPending, 5000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityReturn);
      window.removeEventListener('focus', retryIfPending);
      window.removeEventListener('online', retryIfPending);
      clearInterval(retryInterval);
    };
  }, [isBlocked, sesiSiswa?.id]);

  // Mode layar penuh (Fullscreen) dinonaktifkan sepenuhnya agar kompatibel dengan iPhone/iOS Safari

  // Countdown Auto-Unblock sesuai pengaturan durasi_blokir_menit (1..60 menit; 0 = manual pengawas saja)
  useEffect(() => {
    const blockedNow = isBlocked || sesiSiswa?.status === 'diblokir';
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
        const curSesi = sesiSiswaRef.current;
        if (curSesi?.id) {
          await supabase
            .from('cbt_sesi_siswa')
            .update({ status: 'mengerjakan' })
            .eq('id', curSesi.id)
            .eq('status', 'diblokir');

          if (jadwalId) {
            supabase.channel(`cbt_exam_cmd_${jadwalId}`).send({
              type: 'broadcast',
              event: 'student_block_status',
              payload: {
                sesiId: curSesi.id,
                siswaId: currentSiswa?.id,
                status: 'mengerjakan',
              },
            }).catch(() => {});
          }
        }

        setSesiSiswa((prev) => (prev ? { ...prev, status: 'mengerjakan' } : prev));
        pendingBlockSyncRef.current = null;
        if (curSesi?.id) clearPendingBlockLocal(curSesi.id);
        setIsBlocked(false);
        isBlockedRef.current = false;
        setIsPaused(false);
        setBlockedAtMs(null);
        setBlockCountdownSec(null);

        Swal.fire({
          icon: 'success',
          title: 'Masa Blokir Selesai',
          text: 'Akses ujian kamu telah dibuka otomatis. Harap kerjakan ujian dengan jujur.',
          timer: 2000,
          showConfirmButton: false,
        });
      } catch (err) {
        console.warn('Gagal auto-unblock sesi web:', err);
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
  }, [isBlocked, sesiSiswa?.status, blockedAtMs, settingsUjian?.durasi_blokir_menit, blockCount, jadwalId, currentSiswa?.id]);

  // Kamera AI Proctoring hanya benar-benar aktif jika pengaturan sudah dimuat dan kamera diaktifkan panitia
  const isCameraProctoringEnabled = Boolean(settingsUjian && settingsUjian.tampilkan_kamera !== false);

  // Hook Edge AI Pengawasan Wajah MediaPipe (nonaktif penuh bila pengaturan kamera dimatikan panitia)
  const { videoRef, faceStatus, violationCount, headAngles, cameraActive } = useEdgeFaceLandmarker({
    enabled: currentStep === 'soal' && !isBlocked && isCameraProctoringEnabled,
    sampleIntervalMs: 400, // 300ms - 500ms
    debounceThresholdMs: 3500, // 3.5s akumulasi anomali = 1 pelanggaran
    onViolation: async (v) => {
      const curSesi = sesiSiswaRef.current;
      const curSettings = settingsUjianRef.current;
      if (curSettings && curSettings.tampilkan_kamera === false) return;
      const meta = getFaceAnomalyMeta(v.type);
      const strikeNum = v.count || 1;
      faceViolationReasonRef.current = meta.label;

      console.warn(`[CBT Proctor] Pelanggaran AI terdeteksi: ${v.type}, strike ke-${strikeNum}/3`);

      if (curSesi?.id && !isBlockedRef.current) {
        try {
          // 1. Catat ke tabel log pelanggaran
          await supabase.from('cbt_log_pelanggaran').insert([
            {
              sesi_id: curSesi.id,
              jenis_pelanggaran: v.type,
              sudut_yaw: v.yaw,
              sudut_pitch: v.pitch,
              durasi_detik: 3.5,
              keterangan: `Anomali pengawasan kamera (${Math.min(strikeNum, 3)}/3): ${meta.label}`,
            },
          ]);

          const nextTotal = (curSesi.total_pelanggaran || 0) + 1;
          setSesiSiswa((prev) => ({ ...prev, total_pelanggaran: nextTotal }));

          // 2. Aturan sama persis untuk menengok, 2 wajah, kepala miring, & wajah hilang:
          //    1/3 -> peringatan banner, 2/3 -> peringatan banner, 3/3 -> blokir otomatis (bila blokir_menengok aktif)
          const isBlokirMenengok = curSettings ? curSettings.blokir_menengok !== false : true;
          if (isBlokirMenengok && strikeNum >= 3) {
            if (cameraWarningTimerRef.current) {
              clearTimeout(cameraWarningTimerRef.current);
              cameraWarningTimerRef.current = null;
            }
            setCameraWarning(null);
            console.error(`[CBT Proctor] Akumulasi pelanggaran mencapai 3/3 (${meta.label})! Memblokir siswa...`);
            await triggerBlockStudent(`Anomali pengawasan kamera (3/3): ${meta.label}`, nextTotal);
          } else {
            showCameraWarningBanner(strikeNum, v.type);
            await supabase
              .from('cbt_sesi_siswa')
              .update({ total_pelanggaran: nextTotal })
              .eq('id', curSesi.id);
          }
        } catch (e) {
          console.warn('Gagal mencatat log pelanggaran:', e);
        }
      }
    },
  });

  // Safety net: Segera blokir jika hook useEdgeFaceLandmarker melaporkan violationCount >= 3
  useEffect(() => {
    if (isCameraProctoringEnabled && violationCount >= 3 && !isBlocked && currentStep === 'soal') {
      const curSettings = settingsUjianRef.current;
      const isBlokirMenengok = curSettings ? curSettings.blokir_menengok !== false : true;
      if (isBlokirMenengok) {
        if (cameraWarningTimerRef.current) {
          clearTimeout(cameraWarningTimerRef.current);
          cameraWarningTimerRef.current = null;
        }
        setCameraWarning(null);
        const activeReason = faceViolationReasonRef.current || 'Menoleh / Posisi Wajah Tidak Sesuai';
        console.error('[CBT Proctor] Safety net: violationCount >= 3! Memblokir siswa...');
        triggerBlockStudent(`Anomali pengawasan kamera (3/3): ${activeReason}`, (sesiSiswaRef.current?.total_pelanggaran || 0) + 1);
      }
    }
  }, [isCameraProctoringEnabled, violationCount, isBlocked, currentStep]);

  // Ref untuk faceStatus agar selalu terbaca nilai terbaru tanpa re-trigger effect
  const faceStatusRef = useRef('normal');
  useEffect(() => {
    faceStatusRef.current = faceStatus;
  }, [faceStatus]);

  // Ref untuk sisaDetik agar selalu terbaca di broadcast tanpa re-trigger effect
  const sisaDetikRef = useRef(sisaDetik);
  useEffect(() => {
    sisaDetikRef.current = sisaDetik;
  }, [sisaDetik]);

  // Realtime Broadcast Kamera Siswa & Status Kehadiran ke Ruang Pengawas (Hemat Kuota Ultra-Efisien)
  // PENTING:
  // 1. Siswa TIDAK `.subscribe()` ke `cbt_exam_${jadwalId}` — kirim langsung via REST broadcast (`send()` tanpa subscribe)
  //    agar foto hanya diterima Pengawas (0 fan-out N^2 ke sesama siswa, hemat >98% kuota Realtime & Egress!).
  // 2. Pengiriman periodik hanya berjalan bila ada Pengawas yang aktif membuka Ruang Pengawas (`proctor_watching`),
  //    atau saat pertama masuk / terdeteksi anomali wajah (AI lokal MediaPipe tetap berjalan 100% penuh di browser siswa).
  useEffect(() => {
    if (currentStep !== 'soal' || isBlocked || !jadwalId || !currentSiswa?.id) return;

    const channelName = `cbt_exam_${jadwalId}`;
    const feedSender = supabase.channel(channelName);
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');

    let isUnmounted = false;
    let lastSentAt = 0;

    const sendFrame = (force = false) => {
      if (isUnmounted || isBlockedRef.current) return;
      const now = Date.now();
      const camEnabled = Boolean(
        settingsUjianRef.current && settingsUjianRef.current.tampilkan_kamera !== false
      );
      const isProctorWatching = now - lastProctorWatchingAtRef.current < 45000;
      const isAnomaly = camEnabled && faceStatusRef.current !== 'normal';

      if (!force) {
        if (isAnomaly) {
          if (now - lastSentAt < 5000) return;
        } else if (isProctorWatching) {
          const minGap = camEnabled ? 12000 : 24000;
          if (now - lastSentAt < minGap) return;
        } else {
          // Tidak ada pengawas yang membuka Ruang Pengawas & wajah normal -> 0 paket keluar!
          return;
        }
      }

      lastSentAt = now;
      let dataUrl = null;
      if (camEnabled) {
        const video = videoRef.current;
        if (video && video.readyState >= 2 && ctx) {
          try {
            ctx.drawImage(video, 0, 0, 120, 90);
            dataUrl = canvas.toDataURL('image/jpeg', 0.25);
          } catch (_err) {}
        }
      }

      try {
        feedSender.send({
          type: 'broadcast',
          event: 'student_video_feed',
          payload: {
            siswaId: currentSiswa.id,
            sesiId: sesiSiswaRef.current?.id || sesiSiswa?.id,
            image: dataUrl,
            cameraEnabled: camEnabled,
            faceStatus: camEnabled ? faceStatusRef.current : 'normal',
            isOpen: true,
            sisaDetik: sisaDetikRef.current,
            isTimerPaused: Boolean(settingsUjianRef.current?.hentikan_timer),
            timestamp: now,
          },
        });
      } catch (_err) {}
    };

    triggerImmediateFeedRef.current = () => sendFrame(true);

    // Kirim status/foto awal segera (dengan jitter ringan agar 100 siswa tidak serentak di ms yang sama)
    const initialTimeout = setTimeout(() => sendFrame(true), 300 + Math.floor(Math.random() * 1200));
    const intervalId = setInterval(() => sendFrame(false), 6000);

    const handleBeforeUnload = () => {
      const curSesiId = sesiSiswaRef.current?.id;
      if (curSesiId && sisaDetikRef.current > 0 && !proctorFinishHandledRef.current) {
        syncSisaDetikToDb(curSesiId, sisaDetikRef.current);
      }
      try {
        feedSender.send({
          type: 'broadcast',
          event: 'student_presence',
          payload: {
            siswaId: currentSiswa.id,
            isOpen: false,
            sisaDetik: sisaDetikRef.current,
            isTimerPaused: Boolean(settingsUjianRef.current?.hentikan_timer),
            timestamp: Date.now(),
          },
        });
      } catch (_err) {}
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);

    return () => {
      isUnmounted = true;
      triggerImmediateFeedRef.current = null;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      clearTimeout(initialTimeout);
      clearInterval(intervalId);
      try {
        feedSender.send({
          type: 'broadcast',
          event: 'student_presence',
          payload: {
            siswaId: currentSiswa?.id,
            isOpen: false,
            sisaDetik: sisaDetikRef.current,
            isTimerPaused: Boolean(settingsUjianRef.current?.hentikan_timer),
            timestamp: Date.now(),
          },
        });
      } catch (_err) {}
      supabase.removeChannel(feedSender);
    };
  }, [currentStep, isBlocked, jadwalId, currentSiswa?.id, sesiSiswa?.id]);

  // Anti-Cheat: Deteksi Tab Switch / Keluar Browser / Layar Belah (blokir_keluar_browser) & Ketat Penuh Tombol/Navigasi/Shortcut (blokir_tekan_tombol)
  useEffect(() => {
    if (currentStep !== 'soal' || isBlocked) return;

    // Grace period 4 detik saat baru masuk layar soal / baru dibuka blokirnya agar dialog izin kamera tidak memicu false-positive blur
    enteredSoalAtRef.current = Date.now();
    let blurTimer = null;

    // Kunci riwayat browser agar tombol Back memicu popstate tanpa meninggalkan halaman ujian
    try {
      window.history.pushState({ cbtExamLock: true }, '', window.location.href);
    } catch (_e) {}

    const handleVisibilityChange = () => {
      if (isLeavingSafelyRef.current || isBlockedRef.current || isSubmittingRef.current || autoFinishingRef.current) return;
      const curSettings = settingsUjianRef.current;
      const isBlokirKeluar = curSettings ? curSettings.blokir_keluar_browser !== false : true;
      if (document.hidden && isBlokirKeluar) {
        if (blurTimer) {
          clearTimeout(blurTimer);
          blurTimer = null;
        }
        // KUNCI LAYAR LOKAL INSTAN 0ms (tanpa menunggu Supabase agar tidak lolos saat browser membekukan tab di latar belakang)
        triggerBlockStudent('Siswa berpindah tab / keluar dari jendela ujian', null, 'tab_switch');
      }
    };

    const handleWindowBlur = () => {
      if (isLeavingSafelyRef.current || isBlockedRef.current || isSubmittingRef.current || autoFinishingRef.current) return;
      const curSettings = settingsUjianRef.current;
      const isBlokirKeluar = curSettings ? curSettings.blokir_keluar_browser !== false : true;
      if (!isBlokirKeluar) return;
      // Abaikan blur sementara saat 4 detik pertama masuk soal (mis. prompt izin kamera browser)
      if (Date.now() - enteredSoalAtRef.current < 4000) return;
      if (document.activeElement?.tagName === 'IFRAME') return;

      if (blurTimer) clearTimeout(blurTimer);
      // Debounce 600ms: menangkal split-screen / jendela mengambang / Alt+Tab tanpa false-positive dari flicker notifikasi sistem
      blurTimer = setTimeout(() => {
        blurTimer = null;
        if (isLeavingSafelyRef.current || isBlockedRef.current || isSubmittingRef.current || autoFinishingRef.current) return;
        const latestSettings = settingsUjianRef.current;
        const stillBlokirKeluar = latestSettings ? latestSettings.blokir_keluar_browser !== false : true;
        if (!stillBlokirKeluar) return;
        if (!document.hasFocus() || document.hidden) {
          triggerBlockStudent(
            document.hidden
              ? 'Siswa berpindah tab / keluar dari jendela ujian'
              : 'Siswa membuka aplikasi/jendela lain atau layar belah saat ujian',
            null,
            document.hidden ? 'tab_switch' : 'keluar_fokus_layar'
          );
        }
      }, 600);
    };

    const handleWindowFocus = () => {
      if (blurTimer) {
        clearTimeout(blurTimer);
        blurTimer = null;
      }
    };

    const handlePopState = () => {
      if (isLeavingSafelyRef.current || isBlockedRef.current || isSubmittingRef.current) return;
      try {
        window.history.pushState({ cbtExamLock: true }, '', window.location.href);
      } catch (_e) {}
      triggerStrictKeyViolationRef.current?.(
        'tombol_kembali',
        'Siswa menekan tombol Kembali (Back) pada browser saat ujian'
      );
    };

    const handleKeyDown = (e) => {
      if (e.isComposing || isLeavingSafelyRef.current || isBlockedRef.current || isSubmittingRef.current) return;
      const curSettings = settingsUjianRef.current;
      if (curSettings && curSettings.blokir_tekan_tombol === false) return;

      const key = e.key || '';
      const keyLower = key.toLowerCase();
      const hasMod = e.ctrlKey || e.metaKey;
      let violationReason = '';

      if (key === 'F12') {
        violationReason = 'Siswa menekan tombol F12 (Developer Tools)';
      } else if (key === 'F5') {
        violationReason = 'Siswa menekan tombol F5 (Muat Ulang Halaman)';
      } else if (key === 'PrintScreen') {
        violationReason = 'Siswa menekan tombol PrintScreen (Tangkapan Layar)';
      } else if (e.altKey && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        violationReason = 'Siswa menekan pintasan navigasi browser (Alt + Panah)';
      } else if (hasMod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(keyLower)) {
        violationReason = `Siswa menekan pintasan Developer Tools (Ctrl+Shift+${keyLower.toUpperCase()})`;
      } else if (hasMod && ['u', 'c', 'v', 'x', 'p', 's', 't', 'n', 'w', 'r', 'l'].includes(keyLower)) {
        violationReason = `Siswa menekan pintasan keyboard terlarang (Ctrl+${keyLower.toUpperCase()})`;
      }

      if (violationReason) {
        e.preventDefault();
        e.stopPropagation();
        triggerStrictKeyViolationRef.current?.('tekan_tombol_terlarang', violationReason);
      }
    };

    const handleContextMenu = (e) => {
      if (isLeavingSafelyRef.current || isBlockedRef.current || isSubmittingRef.current) return;
      const curSettings = settingsUjianRef.current;
      if (curSettings && curSettings.blokir_tekan_tombol === false) return;
      e.preventDefault();
      triggerStrictKeyViolationRef.current?.(
        'klik_kanan',
        'Siswa membuka menu klik kanan (Context Menu) saat ujian'
      );
    };

    const handleClipboardEvent = (e) => {
      if (isLeavingSafelyRef.current || isBlockedRef.current || isSubmittingRef.current) return;
      const curSettings = settingsUjianRef.current;
      if (curSettings && curSettings.blokir_tekan_tombol === false) return;
      e.preventDefault();
      triggerStrictKeyViolationRef.current?.(
        'copy_paste',
        `Siswa mencoba aksi ${String(e.type || 'clipboard').toUpperCase()} saat ujian`
      );
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleClipboardEvent);
    document.addEventListener('cut', handleClipboardEvent);
    document.addEventListener('paste', handleClipboardEvent);

    return () => {
      if (blurTimer) clearTimeout(blurTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleClipboardEvent);
      document.removeEventListener('cut', handleClipboardEvent);
      document.removeEventListener('paste', handleClipboardEvent);
    };
  }, [currentStep, isBlocked]);

  // Realtime Subscription: Mendengarkan perubahan status sesi siswa secara realtime (Blokir, Buka Blokir, Jeda, Tambah Waktu)
  useEffect(() => {
    if (!sesiSiswa?.id) return;

    const channelName = `cbt_sesi_live_${sesiSiswa.id}_${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'cbt_sesi_siswa',
          filter: `id=eq.${sesiSiswa.id}`,
        },
        (payload) => {
          const updatedSesi = payload.new;
          if (!updatedSesi) return;

          setSesiSiswa((prev) => ({ ...prev, ...updatedSesi }));

          if (updatedSesi.status === 'selesai') {
            handleProctorFinishRedirect();
            return;
          } else if (updatedSesi.status === 'diblokir') {
            if (!isBlockedRef.current) {
              loadLatestBlockMeta(updatedSesi.id).then((meta) => {
                if (meta.count >= 4) {
                  handleAutoFinishOnFourthBlock(updatedSesi, meta.reason || 'Diblokir oleh Pengawas Ruang');
                } else {
                  setBlockCount(Math.max(1, meta.count));
                  setBlockReason(meta.reason || 'Diblokir oleh Pengawas Ruang');
                  setBlockedAtMs(meta.blockedAtMs || Date.now());
                  setIsBlocked(true);
                  try { Swal.close(); } catch (_) {}
                }
              });
            }
          } else if (updatedSesi.status === 'mengerjakan') {
            if (pendingBlockSyncRef.current) {
              // Blokir lokal belum sempat tersinkron ke DB — jangan pernah membuka blokir dari status lama DB!
              flushPendingBlockSyncRef.current?.();
            } else if (isBlockedRef.current || isPausedRef.current) {
              setIsBlocked(false);
              isBlockedRef.current = false;
              setIsPaused(false);
              setBlockedAtMs(null);
              setBlockCountdownSec(null);
              try { Swal.close(); } catch (_) {}
            }
          } else if (updatedSesi.status === 'dijeda') {
            handlePauseRedirect();
          }

          // Hanya sinkron sisa_detik jika nilai DB benar-benar berubah (mis. pengawas Tambah Waktu / Mulai Lagi),
          // JANGAN pernah menimpa timer berjalan dengan nilai DB lama saat status/pelanggaran diperbarui.
          if (
            typeof updatedSesi.sisa_detik === 'number' &&
            updatedSesi.sisa_detik !== lastDbSisaDetikRef.current &&
            Math.abs(updatedSesi.sisa_detik - sisaDetikRef.current) > 15
          ) {
            lastDbSisaDetikRef.current = updatedSesi.sisa_detik;
            sisaDetikRef.current = updatedSesi.sisa_detik;
            lastTickMsRef.current = Date.now();
            setSisaDetik(updatedSesi.sisa_detik);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'cbt_log_pelanggaran',
          filter: `sesi_id=eq.${sesiSiswa.id}`,
        },
        (payload) => {
          const row = payload.new;
          if (row?.jenis_pelanggaran === 'pesan_pengawas' && row?.keterangan) {
            showProctorMessagePopup(row.keterangan, row.id);
          }
        }
      )
      .subscribe();

    // Broadcast Listener untuk respon instan dari pengawas (0ms latency)
    let examCmdChannel = null;
    if (jadwalId) {
      examCmdChannel = supabase
        .channel(`cbt_exam_cmd_${jadwalId}`)
        .on('broadcast', { event: 'student_block_status' }, ({ payload }) => {
          const matchSesi = payload?.sesiId && String(payload.sesiId) === String(sesiSiswa.id);
          const matchSiswa = payload?.siswaId && String(payload.siswaId) === String(currentSiswa?.id);
          if (matchSesi || matchSiswa) {
            if (payload.status === 'selesai') {
              handleProctorFinishRedirect();
              return;
            } else if (payload.status === 'diblokir') {
              const rsn = payload.reason || 'Diblokir oleh Pengawas Ruang';
              if (!isBlockedRef.current) {
                loadLatestBlockMeta(sesiSiswa.id).then((meta) => {
                  const nextNum = meta.count + (payload.reason ? 0 : 1);
                  if (nextNum >= 4) {
                    handleAutoFinishOnFourthBlock(sesiSiswaRef.current, rsn);
                  } else {
                    setBlockCount(Math.max(1, nextNum));
                    setBlockReason(rsn);
                    setBlockedAtMs(Date.now());
                    setIsBlocked(true);
                    setSesiSiswa((prev) => ({ ...prev, status: 'diblokir' }));
                    try { Swal.close(); } catch (_) {}
                  }
                });
              }
            } else if (payload.status === 'mengerjakan') {
              // Sinyal eksplisit Buka Blokir dari Pengawas -> bersihkan pending block lokal juga
              pendingBlockSyncRef.current = null;
              clearPendingBlockLocal(sesiSiswa.id);
              if (isBlockedRef.current || isPausedRef.current) {
                setIsBlocked(false);
                isBlockedRef.current = false;
                setIsPaused(false);
                setBlockedAtMs(null);
                setBlockCountdownSec(null);
                try { Swal.close(); } catch (_) {}
              }
              setSesiSiswa((prev) => ({ ...prev, status: 'mengerjakan' }));
            } else if (payload.status === 'dijeda') {
              handlePauseRedirect();
            }
          }
        })
        .on('broadcast', { event: 'dispensasi_revoked' }, ({ payload }) => {
          const matchSiswa = payload?.siswaId && String(payload.siswaId) === String(currentSiswa?.id);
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
        .on('broadcast', { event: 'add_extra_time' }, ({ payload }) => {
          const matchSesi = payload?.sesiId && String(payload.sesiId) === String(sesiSiswa.id);
          const matchSiswa = payload?.siswaId && String(payload.siswaId) === String(currentSiswa?.id);
          if ((matchSesi || matchSiswa) && typeof payload?.newSisa === 'number') {
            lastDbSisaDetikRef.current = payload.newSisa;
            sisaDetikRef.current = payload.newSisa;
            lastTickMsRef.current = Date.now();
            setSisaDetik(payload.newSisa);
          }
        })
        .on('broadcast', { event: 'proctor_message' }, ({ payload }) => {
          const matchSesi = payload?.sesiId && String(payload.sesiId) === String(sesiSiswa.id);
          const matchSiswa = payload?.siswaId && String(payload.siswaId) === String(currentSiswa?.id);
          if (matchSesi || matchSiswa) {
            if (payload.message) {
              showProctorMessagePopup(payload.message, null);
            }
          }
        })
        .subscribe();
    }

    // Inisialisasi ID pesan terakhir yang sudah ada sebelumnya agar pesan lama tidak terulang
    supabase
      .from('cbt_log_pelanggaran')
      .select('id')
      .eq('sesi_id', sesiSiswa.id)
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
            .eq('id', sesiSiswa.id)
            .maybeSingle(),
          supabase
            .from('cbt_log_pelanggaran')
            .select('id, keterangan')
            .eq('sesi_id', sesiSiswa.id)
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
            setSesiSiswa((prev) => ({ ...prev, ...latestSesi }));
            try { Swal.close(); } catch (_) {}
          } else if (latestSesi.status === 'mengerjakan' && isBlocked) {
            if (pendingBlockSyncRef.current) {
              // Blokir lokal masih menunggu sinkronisasi ke DB -> ulangi sinkron, jangan buka blokir
              flushPendingBlockSyncRef.current?.();
            } else {
              setIsBlocked(false);
              isBlockedRef.current = false;
              setIsPaused(false);
              setBlockedAtMs(null);
              setBlockCountdownSec(null);
              setSesiSiswa((prev) => ({ ...prev, ...latestSesi }));
              try { Swal.close(); } catch (_) {}
            }
          } else if (latestSesi.status === 'dijeda') {
            handlePauseRedirect();
          }

          if (
            typeof latestSesi.sisa_detik === 'number' &&
            latestSesi.sisa_detik !== lastDbSisaDetikRef.current &&
            Math.abs(latestSesi.sisa_detik - sisaDetikRef.current) > 15
          ) {
            lastDbSisaDetikRef.current = latestSesi.sisa_detik;
            sisaDetikRef.current = latestSesi.sisa_detik;
            lastTickMsRef.current = Date.now();
            setSisaDetik(latestSesi.sisa_detik);
          }
        }
      } catch (_e) {}
    }, pollDelayMs);

    return () => {
      supabase.removeChannel(channel);
      if (examCmdChannel) supabase.removeChannel(examCmdChannel);
      clearInterval(pollInterval);
    };
  }, [sesiSiswa?.id, jadwalId, currentSiswa?.id, isBlocked, isPaused]);

  // Inisialisasi Data Ujian & Pengaturan
  useEffect(() => {
    initExamSession();
  }, [jadwalId]);

  const initExamSession = async () => {
    try {
      let storedSiswa = JSON.parse(
        localStorage.getItem('user_siswa') || localStorage.getItem('siswa_user') || '{}'
      );
      if (!storedSiswa.id && !storedSiswa.nisn && !storedSiswa.nipd) {
        Swal.fire('Belum Login', 'Silakan login terlebih dahulu sebagai Siswa.', 'warning')
          .then(() => navigate('/login-siswa'));
        return;
      }
      setCurrentSiswa(storedSiswa);

      // Resolusi data siswa segar dari Supabase (dengan retry & auto-heal fallback via NISN/NIPD)
      const resolved = await resolveFreshSiswaSession(storedSiswa);
      if (resolved.status === 'network_error') {
        Swal.fire({
          icon: 'warning',
          title: 'Koneksi Tidak Stabil',
          text:
            resolved.errorMessage ||
            'Gagal memeriksa status akun siswa karena koneksi internet tidak stabil.',
          showCancelButton: true,
          confirmButtonText: 'Coba Lagi',
          cancelButtonText: 'Kembali ke Jadwal',
          confirmButtonColor: '#2a2c87',
          allowOutsideClick: false,
        }).then((res) => {
          if (res.isConfirmed) {
            initExamSession();
          } else {
            navigate('/cbt/jadwal-siswa');
          }
        });
        return;
      }

      if (resolved.status !== 'active') {
        Swal.fire({
          icon: 'error',
          title: 'Akses Ujian Ditolak',
          text: `Akun siswa kamu saat ini berstatus "${resolved.statusKeaktifan || 'Nonaktif'}". Sesuai ketentuan, hanya siswa berstatus "Aktif" yang berhak mengakses dan mengerjakan ujian CBT.`,
          confirmButtonText: 'Kembali ke Dashboard',
          confirmButtonColor: '#2a2c87',
          allowOutsideClick: false,
        }).then(() => navigate('/dashboard-siswa'));
        return;
      }

      storedSiswa = resolved.siswa;
      const dbSiswa = resolved.dbSiswa;
      setCurrentSiswa(storedSiswa);

      // Validasi kewajiban administrasi keuangan (Syarat Mutlak Mengikuti Ujian CBT)
      // Sistem otomatis menolak hak akses bagi siswa yang belum melunasi, KECUALI ada izin Kepala Sekolah
      const finCheck = await checkSiswaCbtExamEligibility(storedSiswa.id, { jadwalId });
      if (finCheck?.reason && finCheck.reason !== 'CHECK_ERROR') {
        eligibilityReasonRef.current = finCheck.reason;
      }
      if (!finCheck.isEligible) {
        if (finCheck.reason === 'CHECK_ERROR') {
          Swal.fire({
            icon: 'warning',
            title: 'Gagal Memverifikasi Akses',
            text: finCheck.errorMessage || 'Tidak dapat memverifikasi status administrasi keuangan. Periksa koneksi internet kamu dan coba lagi.',
            confirmButtonText: 'Kembali ke Jadwal Ujian',
            confirmButtonColor: '#2a2c87',
            allowOutsideClick: false,
          }).then(() => navigate('/cbt/jadwal-siswa', { replace: true }));
          return;
        }
        Swal.fire({
          icon: 'error',
          title: 'Akses Ujian Ditolak',
          html: `
            <div class="text-left text-sm space-y-3">
              <p class="text-gray-700 leading-relaxed">
                Mohon maaf, kamu belum dapat mengikuti ujian CBT karena <strong>pelunasan administrasi keuangan merupakan syarat mutlak untuk mengikuti ujian</strong>.
              </p>
              <div class="bg-red-50 border border-red-200 p-3 rounded-xl text-red-900">
                <div class="flex justify-between text-xs">
                  <span>Kewajiban Pembayaran:</span>
                  <span class="font-bold">Rp ${(finCheck.targetWajib || 0).toLocaleString('id-ID')}</span>
                </div>
                <div class="flex justify-between text-xs mt-1">
                  <span>Telah Diterima:</span>
                  <span class="font-bold text-emerald-700">Rp ${(finCheck.totalSudahBayar || 0).toLocaleString('id-ID')}</span>
                </div>
                <div class="flex justify-between text-xs mt-1.5 pt-1.5 border-t border-red-200 font-bold text-red-700 text-sm">
                  <span>Sisa Tunggakan:</span>
                  <span>Rp ${(finCheck.sisaTunggakan || 0).toLocaleString('id-ID')}</span>
                </div>
              </div>
              <p class="text-xs text-gray-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200 leading-relaxed">
                ⚠️ <em>Sistem otomatis menolak hak akses ujian bagi siswa yang belum melunasi kewajiban, <strong>kecuali ada persetujuan resmi dari Kepala Sekolah</strong>.</em>
              </p>
              <p class="text-xs text-gray-500">
                Silakan segera hubungi <strong>Bendahara Sekolah</strong> atau menghadap <strong>Kepala Sekolah</strong>.
              </p>
            </div>
          `,
          confirmButtonText: 'Kembali ke Jadwal Ujian',
          confirmButtonColor: '#dc2626',
          allowOutsideClick: false,
        }).then(() => navigate('/cbt/jadwal-siswa'));
        return;
      }

      const kelasSiswa = dbSiswa?.kelas || storedSiswa.kelas || '';
      let tingkatSiswa = null;

      // Jalankan query pemuatan awal (kelas, jadwal, sesi siswa, & pengaturan ujian) secara PARALEL
      const [kRes, jRes, sesiRes, setQueryRes] = await Promise.all([
        kelasSiswa
          ? supabase
              .from('data_kelas')
              .select('tingkat')
              .ilike('nama_kelas', kelasSiswa.trim())
              .maybeSingle()
          : Promise.resolve({ data: null }),
        supabase
          .from('cbt_jadwal_ujian')
          .select(`
            *,
            data_mapel(nama_mapel),
            data_ruang(nama_ruang),
            pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama),
            cbt_bank_soal(id, total_soal, tingkat_kelas, acak_soal, acak_opsi, wajib_dijawab, mode_berkelanjutan, skema_konversi, deskripsi)
          `)
          .eq('id', jadwalId)
          .single(),
        supabase
          .from('cbt_sesi_siswa')
          .select('*')
          .eq('jadwal_id', jadwalId)
          .eq('siswa_id', storedSiswa.id)
          .maybeSingle(),
        supabase
          .from('cbt_pengaturan_ujian')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (kRes?.data?.tingkat) {
        tingkatSiswa = String(kRes.data.tingkat);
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

      const jData = jRes?.data;
      const jErr = jRes?.error;
      if (jErr || !jData) throw new Error('Jadwal ujian tidak ditemukan.');
      setJadwal(jData);
      const mapelKkm = jData.mapel_id
        ? await fetchMapelKkm(supabase, jData.mapel_id, DEFAULT_CBT_KKM)
        : DEFAULT_CBT_KKM;
      activeMapelKkmRef.current = mapelKkm;

      const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(jData);

      // Gunakan Pengaturan Ujian Global terlebih dahulu agar sesi kedaluwarsa langsung terdeteksi sebelum resume
      const setRes = setQueryRes?.data || null;
      const loadedSettings = mergeExamTimeSettings(DEFAULT_PENGATURAN_UJIAN, setRes);
      setSettingsUjian(loadedSettings);
      settingsUjianRef.current = loadedSettings;

      // 1. Cek Sesi Siswa terlebih dahulu agar jika statusnya 'diblokir', UI langsung render Halaman Terblokir seketika
      let sesi = sesiRes?.data || null;
      let isEnteringRemedialFresh = false;
      pendingRemedialSesiRef.current = null;

      if (sesi) {
        if (sesi.status === 'selesai') {
          const prevNilai = sesi.nilai_akhir !== null && sesi.nilai_akhir !== undefined ? Number(sesi.nilai_akhir) : null;
          if (examMode === 'remedial' && bukaRemedial && prevNilai !== null && !Number.isNaN(prevNilai) && prevNilai < mapelKkm) {
            // Mode Remedial sah: tunda reset DB hingga siswa verifikasi kartu & klik Mulai Remedial di Beranda
            isEnteringRemedialFresh = true;
            pendingRemedialSesiRef.current = sesi;
            setSesiSiswa(null);
            const initialSeconds = (jData.durasi_menit || 90) * 60;
            lastDbSisaDetikRef.current = initialSeconds;
            sisaDetikRef.current = initialSeconds;
            setSisaDetik(initialSeconds);
            isResumingRef.current = false;
            setCurrentStep('scan');
          } else {
            isLeavingSafelyRef.current = true;
            Swal.fire({
              icon: 'info',
              title: examMode === 'remedial' ? 'Remedial Tidak Tersedia' : 'Ujian Sudah Selesai',
              text:
                examMode === 'remedial'
                  ? 'Sesi remedial belum dibuka oleh guru atau nilai kamu sudah mencapai KKM.'
                  : 'Status ujian kamu sudah selesai. Mengarahkan ke halaman Jadwal Ujian...',
              timer: 1800,
              showConfirmButton: false,
            }).finally(() => navigate('/cbt/jadwal-siswa', { replace: true }));
            return;
          }
        }

        if (!isEnteringRemedialFresh) {
        // Cek apakah sesi yang sedang berjalan/diblokir/dijeda sudah melewati batas penyelesaian (18.00 WIB fleksibel / jam_selesai ketat)
        const existingDeadline = resolveSessionFinishDeadline(sesi, jData, loadedSettings);
        if (existingDeadline.isExpired) {
          isLeavingSafelyRef.current = true;
          await autoFinalizeExpiredCbtSessions(supabase, {
            jadwalId: jData.id,
            siswaId: storedSiswa.id,
            settingsUjian: loadedSettings,
            force: true,
          });
          Swal.fire({
            icon: 'info',
            title: 'Waktu Ujian Telah Berakhir',
            text: existingDeadline.waktuSelesaiFleksibel
              ? 'Batas pergantian hari ujian (18.00 WIB) telah terlewati. Jawaban yang tersimpan otomatis dikumpulkan.'
              : `Waktu ujian berakhir pada pukul ${String(jData.jam_selesai || '').slice(0, 5)} WIB. Jawaban yang tersimpan otomatis dikumpulkan.`,
            confirmButtonColor: '#2a2c87',
          }).finally(() => navigate('/cbt/jadwal-siswa', { replace: true }));
          return;
        }
        setSesiSiswa(sesi);
        const loadedRem =
          typeof sesi.sisa_detik === 'number' && sesi.sisa_detik > 0
            ? sesi.sisa_detik
            : (jData.durasi_menit || 90) * 60;
        lastDbSisaDetikRef.current = loadedRem;
        sisaDetikRef.current = loadedRem;
        setSisaDetik(loadedRem);
        if (sesi.status === 'diblokir') {
          clearPendingBlockLocal(sesi.id);
          setIsBlocked(true);
          isBlockedRef.current = true;
          loadLatestBlockMeta(sesi.id).then((meta) => {
            const cnt = Math.max(1, meta.count);
            blockCountRef.current = cnt;
            setBlockCount(cnt);
            setBlockReason(meta.reason || 'Diblokir oleh sistem keamanan / Pengawas Ruang');
            setBlockedAtMs(meta.blockedAtMs || Date.now());
          });
        } else {
          // Cek apakah ada blokir lokal tertunda (mis. siswa me-refresh halaman tepat setelah pindah tab saat jaringan terputus)
          let restoredPendingBlock = null;
          try {
            const rawPending = localStorage.getItem(getPendingBlockStorageKey(sesi.id));
            if (rawPending) {
              const parsedPending = JSON.parse(rawPending);
              if (parsedPending?.sesiId && String(parsedPending.sesiId) === String(sesi.id)) {
                restoredPendingBlock = parsedPending;
              }
            }
          } catch (_e) {}

          if (restoredPendingBlock) {
            pendingBlockSyncRef.current = restoredPendingBlock;
            const cnt = Math.max(1, Number(restoredPendingBlock.optimisticBlockNum) || 1);
            blockCountRef.current = cnt;
            setBlockCount(cnt);
            setBlockReason(restoredPendingBlock.reason || 'Pelanggaran keamanan pengawasan ujian');
            setBlockedAtMs(restoredPendingBlock.blockedAtMs || Date.now());
            setIsBlocked(true);
            isBlockedRef.current = true;
            setSesiSiswa({ ...sesi, status: 'diblokir' });
            flushPendingBlockSyncRef.current?.();
          } else {
            // Muat jumlah riwayat blokir sebelumnya di latar belakang agar hitungan 1..4 akurat
            loadLatestBlockMeta(sesi.id).then((meta) => {
              blockCountRef.current = meta.count || 0;
              setBlockCount(meta.count || 0);
            });
            if (sesi.status === 'dijeda') {
              // Item 4: Siswa yang dijeda bisa melanjutkan kapan pun saat membuka kembali ujian
              await supabase
                .from('cbt_sesi_siswa')
                .update({ status: 'mengerjakan' })
                .eq('id', sesi.id);
              sesi.status = 'mengerjakan';
              setSesiSiswa({ ...sesi });
              setIsPaused(false);
            }
          }
        }
        // Tandai apakah siswa sedang melanjutkan sesi yang sedang berjalan
        if (sesi.status === 'mengerjakan' || sesi.status === 'dijeda') {
          isResumingRef.current = true;
        } else {
          isResumingRef.current = false;
        }
        setCurrentStep('scan');
        }
      } else {
        if (examMode === 'susulan' && !bukaSusulan) {
          isLeavingSafelyRef.current = true;
          Swal.fire({
            icon: 'info',
            title: 'Susulan Belum Dibuka',
            text: 'Akses ujian susulan untuk jadwal ini belum diaktifkan oleh guru atau panitia.',
            confirmButtonColor: '#2a2c87',
          }).finally(() => navigate('/cbt/jadwal-siswa', { replace: true }));
          return;
        }
        const initialSeconds = (jData.durasi_menit || 90) * 60;
        lastDbSisaDetikRef.current = initialSeconds;
        sisaDetikRef.current = initialSeconds;
        setSisaDetik(initialSeconds);
        isResumingRef.current = false;
        setCurrentStep('scan');
      }

      // Validasi Tanggal Operasional (pergantian hari pukul 18.00 WIB) & Waktu Pelaksanaan Ujian (jika sesi baru dimulai & bukan mode Remedial/Susulan)
      const bypassScheduleWindow =
        isEnteringRemedialFresh || (examMode === 'susulan' && bukaSusulan);
      if (!bypassScheduleWindow && (!sesi || (sesi.status !== 'mengerjakan' && sesi.status !== 'diblokir' && sesi.status !== 'dijeda'))) {
        const timeEval = evaluateExamScheduleWindow(jData, loadedSettings);

        if (!timeEval.isOperationalDayMatch) {
          Swal.fire({
            icon: 'warning',
            title: 'Bukan Waktu Ujian',
            text: `Ujian ini dijadwalkan pada tanggal ${jData.tanggal_ujian}. Hari operasional ujian saat ini adalah ${timeEval.operationalTodayStr} (pergantian hari pukul 18.00 WIB).`,
            confirmButtonColor: '#2a2c87',
          }).then(() => navigate('/cbt/jadwal-siswa'));
          return;
        }

        if (timeEval.isBeforeStart) {
          Swal.fire({
            icon: 'info',
            title: 'Ujian Belum Dimulai',
            text: `Ujian ini baru dapat diakses pada tanggal ${jData.tanggal_ujian} pukul ${timeEval.jamMulaiLabel} WIB.`,
            confirmButtonColor: '#2a2c87',
          }).then(() => navigate('/cbt/jadwal-siswa'));
          return;
        }

        if (timeEval.isAfterEnd) {
          Swal.fire({
            icon: 'error',
            title: 'Waktu Ujian Berakhir',
            text: `Akses masuk ujian ini telah ditutup pada pukul ${timeEval.jamSelesaiLabel} WIB.`,
            confirmButtonColor: '#2a2c87',
          }).then(() => navigate('/cbt/jadwal-siswa'));
          return;
        }
      }

      // Ambil Butir Soal dengan pencocokan kelas ketat
      let targetBank = null;
      if (jData.cbt_bank_soal?.id) {
        const bTingkat = String(jData.cbt_bank_soal.tingkat_kelas || '');
        if (!bTingkat || bTingkat === 'Semua' || (tingkatSiswa && bTingkat === tingkatSiswa)) {
          targetBank = jData.cbt_bank_soal;
        }
      }

      // Jika bank soal bawaan tidak sesuai tingkat kelas siswa, cari bank soal mapel ini yang sesuai kelas siswa
      if (!targetBank && jData.mapel_id && tingkatSiswa) {
        const { data: matchedBank } = await supabase
          .from('cbt_bank_soal')
          .select('id, tingkat_kelas, acak_soal, acak_opsi, wajib_dijawab, mode_berkelanjutan, skema_konversi, deskripsi')
          .eq('mapel_id', jData.mapel_id)
          .or(`tingkat_kelas.eq.${tingkatSiswa},tingkat_kelas.eq.Semua`)
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (matchedBank?.id) {
          targetBank = matchedBank;
        }
      }

      // Jika tidak ditemukan bank soal untuk tingkat kelas siswa, tolak akses
      if (!targetBank) {
        const kelasLabel = tingkatSiswa ? `Kelas ${tingkatSiswa}` : (kelasSiswa || 'kelas kamu');
        Swal.fire({
          icon: 'warning',
          title: 'Akses Ujian Ditolak',
          text: `Paket soal untuk tingkat ${kelasLabel} belum tersedia pada ujian ini.`,
          confirmButtonColor: '#2a2c87',
        }).then(() => navigate('/cbt/jadwal-siswa'));
        return;
      }

      const targetBankId = targetBank.id;
      activeBankSkemaRef.current = targetBank?.skema_konversi || null;
      const targetBankMeta = parseBankDeskripsiMeta(targetBank.deskripsi);
      setActiveBankKeyboardAman(Boolean(targetBankMeta.keyboardAman));
      if (targetBankMeta?.paketPolicy) {
        const pol = targetBankMeta.paketPolicy;
        const jList = Array.isArray(pol.jenisSoal) ? pol.jenisSoal : ['pilihan_ganda', 'isian_singkat', 'esai'];
        const policyPatch = {
          izinkan_soal_pg: jList.includes('pilihan_ganda'),
          izinkan_soal_isian: jList.includes('isian_singkat'),
          izinkan_soal_esai: jList.includes('esai'),
          minimal_kata_esai: Number(pol.minEsaiWords ?? 5) || 5,
        };
        settingsUjianRef.current = { ...(settingsUjianRef.current || {}), ...policyPatch };
        setSettingsUjian((prev) => ({ ...(prev || {}), ...policyPatch }));
      }
      const isWajibDijawab = typeof targetBank?.wajib_dijawab === 'boolean'
        ? targetBank.wajib_dijawab
        : Boolean(jData?.wajib_dijawab);
      const isModeBerkelanjutan = typeof targetBank?.mode_berkelanjutan === 'boolean'
        ? targetBank.mode_berkelanjutan
        : (typeof jData?.mode_berkelanjutan === 'boolean' ? jData.mode_berkelanjutan : true);
      activeBankWajibDijawabRef.current = isWajibDijawab;
      setActiveBankWajibDijawab(isWajibDijawab);
      activeBankModeBerkelanjutanRef.current = isModeBerkelanjutan;
      setActiveBankModeBerkelanjutan(isModeBerkelanjutan);

      const { data: sData } = await supabase
        .from('cbt_soal')
        .select('*')
        .eq('bank_soal_id', targetBankId)
        .order('nomor_urut', { ascending: true });

      // Tentukan apakah acak soal dan acak opsi aktif berdasarkan pengaturan soal
      let isAcakSoal = false;
      if (targetBank && targetBank.acak_soal !== null && targetBank.acak_soal !== undefined) {
        isAcakSoal = Boolean(targetBank.acak_soal);
      } else if (jData && jData.acak_soal !== null && jData.acak_soal !== undefined) {
        isAcakSoal = Boolean(jData.acak_soal);
      }

      let isAcakOpsi = false;
      if (targetBank && targetBank.acak_opsi !== null && targetBank.acak_opsi !== undefined) {
        isAcakOpsi = Boolean(targetBank.acak_opsi);
      } else if (jData && jData.acak_opsi !== null && jData.acak_opsi !== undefined) {
        isAcakOpsi = Boolean(jData.acak_opsi);
      }

      const policyFilteredSoals = filterExamQuestionsByPolicy(sData || [], loadedSettings);
      const finalSoals = processExamQuestions(policyFilteredSoals, isAcakSoal, isAcakOpsi, storedSiswa.id, jadwalId);
      setSoalList(finalSoals);

      // Ambil Jawaban Tersimpan (DB + merge antrean offline yang cocok dengan waktu_mulai sesi ini)
      // Jangan muat jawaban lama bila siswa baru akan memulai ulang dalam mode Remedial
      if (sesi?.id && !isEnteringRemedialFresh) {
        const answersKey = `cbt_answers_web_${sesi.id}`;
        const unsyncedKey = `cbt_unsynced_answers_web_${sesi.id}`;

        if (!isModeBerkelanjutan) {
          try {
            localStorage.removeItem(answersKey);
            localStorage.removeItem(unsyncedKey);
          } catch (_e) {}
          failedAnswerQueueRef.current = {};
          setUnsyncedAnswerCount(0);
          setJawabanState({});
        } else {
          const { data: storedAnswers } = await supabase
            .from('cbt_jawaban_siswa')
            .select('soal_id, jawaban_siswa, is_ragu')
            .eq('sesi_id', sesi.id);

          const loadedMap = {};
          (storedAnswers || []).forEach((a) => {
            loadedMap[a.soal_id] = {
              jawaban: a.jawaban_siswa || '',
              isRagu: !!a.is_ragu,
            };
          });

          let restoredUnsynced = {};
          try {
            const rawQ = localStorage.getItem(unsyncedKey);
            if (rawQ) {
              const parsedQ = JSON.parse(rawQ);
              if (
                parsedQ &&
                parsedQ.sessionStartIso &&
                parsedQ.sessionStartIso === sesi.waktu_mulai &&
                parsedQ.items &&
                typeof parsedQ.items === 'object'
              ) {
                restoredUnsynced = parsedQ.items;
              } else {
                localStorage.removeItem(unsyncedKey);
              }
            }
          } catch (_e) {}

          const hasRemote = Boolean(storedAnswers && storedAnswers.length > 0);
          const hasMatchingUnsynced = Object.keys(restoredUnsynced).length > 0;

          if (hasRemote || hasMatchingUnsynced) {
            try {
              const localRaw = localStorage.getItem(answersKey);
              if (localRaw) {
                const localParsed = JSON.parse(localRaw);
                if (localParsed && typeof localParsed === 'object') {
                  Object.entries(localParsed).forEach(([sId, entry]) => {
                    const dbVal = loadedMap[sId]?.jawaban || '';
                    const locVal = entry?.jawaban || '';
                    if (!dbVal && locVal) {
                      loadedMap[sId] = {
                        jawaban: locVal,
                        isRagu: Boolean(entry?.isRagu),
                      };
                    }
                  });
                }
              }
            } catch (_e) {}

            Object.values(restoredUnsynced).forEach((item) => {
              if (item?.soal_id) {
                loadedMap[item.soal_id] = {
                  jawaban: item.jawaban_siswa || '',
                  isRagu: Boolean(item.is_ragu),
                };
              }
            });
          } else {
            // DB jawaban kosong dan tidak ada antrean offline sesi aktif (mis. habis di-reset Mulai Lagi)
            try {
              localStorage.removeItem(answersKey);
            } catch (_e) {}
          }

          failedAnswerQueueRef.current = restoredUnsynced;
          setUnsyncedAnswerCount(Object.keys(restoredUnsynced).length);
          setJawabanState(loadedMap);
          if (Object.keys(restoredUnsynced).length > 0) {
            setTimeout(() => {
              flushFailedAnswerQueue();
            }, 600);
          }
        }
      }
    } catch (err) {
      console.error(err);
      Swal.fire('Pemberitahuan', err.message || 'Gagal memuat ujian.', 'error');
    }
  };

  // Timer Countdown Loop
  const strictEndTriggeredRef = useRef(false);
  const handleSubmitUjianRef = useRef(null);

  // Sinkronisasi realtime perubahan cbt_pengaturan_ujian (mis. waktu_mulai_fleksibel & waktu_selesai_fleksibel)
  useEffect(() => {
    const settingsChannel = supabase
      .channel('cbt_pengaturan_ujian_live_web')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cbt_pengaturan_ujian' },
        (payload) => {
          if (payload?.new) {
            setSettingsUjian((prev) => {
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
    if (currentStep !== 'soal' || !jadwal || isSubmitting) return;

    const checkFinishDeadline = () => {
      if (strictEndTriggeredRef.current || isLeavingSafelyRef.current) return;
      const deadlineEval = resolveSessionFinishDeadline(
        sesiSiswaRef.current || sesiSiswa,
        jadwal,
        settingsUjianRef.current
      );
      if (deadlineEval.isExpired) {
        strictEndTriggeredRef.current = true;
        handleSubmitUjianRef.current?.(true);
      }
    };

    checkFinishDeadline();
    const deadlineTimer = setInterval(checkFinishDeadline, 1000);
    return () => clearInterval(deadlineTimer);
  }, [currentStep, jadwal, sesiSiswa, isSubmitting, settingsUjian]);

  // Countdown Timer Stabil Berbasis Timestamp (tidak ter-reset setiap detik / refresh, auto-save ke DB setiap 10 detik)
  useEffect(() => {
    const isGlobalTimerPaused = Boolean(settingsUjian?.hentikan_timer);
    if (currentStep !== 'soal' || isPaused || isBlocked || isGlobalTimerPaused || !sesiSiswa?.id) {
      lastTickMsRef.current = null;
      return;
    }

    lastTickMsRef.current = Date.now();
    lastSavedTickAtRef.current = Date.now();

    const timer = setInterval(() => {
      if (
        settingsUjianRef.current?.hentikan_timer ||
        isBlockedRef.current ||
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
        clearInterval(timer);
        return;
      }

      const nextSec = Math.max(0, currentSec - elapsedSec);
      sisaDetikRef.current = nextSec;
      setSisaDetik(nextSec);

      if (nextSec <= 0) {
        clearInterval(timer);
        handleSubmitUjianRef.current?.(true); // Auto-submit waktu habis
        return;
      }

      // Auto-save sisa_detik berkala setiap 60-70 detik (dengan jitter acak agar tidak menembak DB serentak)
      const curSesiId = sesiSiswaRef.current?.id;
      if (curSesiId && now - lastSavedTickAtRef.current >= timerSaveIntervalMsRef.current) {
        lastSavedTickAtRef.current = now;
        syncSisaDetikToDb(curSesiId, nextSec);
      }
    }, 1000);

    return () => {
      clearInterval(timer);
      // Simpan sisa waktu terakhir saat cleanup (kecuali sudah selesai)
      const curSesiId = sesiSiswaRef.current?.id;
      if (curSesiId && sisaDetikRef.current > 0 && !proctorFinishHandledRef.current && !isSubmittingRef.current) {
        syncSisaDetikToDb(curSesiId, sisaDetikRef.current);
      }
    };
  }, [currentStep, isPaused, isBlocked, settingsUjian?.hentikan_timer, sesiSiswa?.id]);

  // Format Timer mm:ss
  const formatTimer = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Effect Scanner Kartu Pelajar (Html5Qrcode)
  useEffect(() => {
    if (currentStep !== 'scan' || isCardVerified || isBlocked || sesiSiswa?.status === 'diblokir') {
      if (scannerRef.current) {
        try {
          if (scannerRef.current.isScanning || scannerRef.current.getState() === 2) {
            scannerRef.current.stop().then(() => scannerRef.current.clear()).catch(() => {});
          } else {
            scannerRef.current.clear();
          }
        } catch (_e) {}
        scannerRef.current = null;
      }
      return;
    }

    let isMounted = true;
    setScannerError('');

    const startScanner = async () => {
      try {
        const el = document.getElementById('cbt-card-scanner-box');
        if (!el || !isMounted) return;

        // Bersihkan scanner sebelumnya
        if (scannerRef.current) {
          try {
            if (scannerRef.current.isScanning || scannerRef.current.getState() === 2) {
              await scannerRef.current.stop();
            }
            scannerRef.current.clear();
          } catch (_e) {}
          scannerRef.current = null;
        }

        el.innerHTML = '';

        const html5QrCode = new Html5Qrcode('cbt-card-scanner-box');
        scannerRef.current = html5QrCode;

        // Ambil daftar kamera (hanya untuk dropdown pilihan manual)
        // Catatan: getCameras() bisa gagal atau mengembalikan label kosong sebelum izin diberikan.
        // Kita tetap lakukan tapi tidak bergantung padanya untuk start scanner awal.
        try {
          const devices = await Html5Qrcode.getCameras();
          if (devices && devices.length > 0 && isMounted) {
            setCameraList(devices);
          }
        } catch (_camErr) {
          console.warn('Could not list cameras:', _camErr);
        }

        const config = {
          fps: 10,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const edgeSize = Math.floor(minEdge * 0.72);
            return { width: Math.max(edgeSize, 220), height: Math.max(edgeSize, 220) };
          },
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE]
        };

        // === STRATEGI PEMILIHAN KAMERA ===
        // Prioritas:
        // 1. Jika user memilih kamera spesifik dari dropdown → gunakan deviceId itu
        // 2. Jika tidak, gunakan { facingMode } string — paling kompatibel di semua perangkat
        //    (desktop webcam, laptop, HP Android/iOS, tablet)
        let cameraTarget;
        if (selectedCameraId) {
          cameraTarget = { deviceId: { exact: selectedCameraId } };
        } else {
          cameraTarget = { facingMode: cameraFacing };
        }

        const onScan = (decodedText) => {
          if (isMounted && !isVerifyingCardRef.current && !isCardVerifiedRef.current) {
            handleCardScanned(decodedText);
          }
        };

        try {
          await html5QrCode.start(cameraTarget, config, onScan, () => {});
        } catch (firstErr) {
          console.warn('Camera start failed, trying without constraint:', firstErr);
          // Fallback terakhir: tanpa constraint facingMode sama sekali (buka kamera apapun yang tersedia)
          try {
            await html5QrCode.start({ facingMode: 'user' }, config, onScan, () => {});
          } catch (secondErr) {
            console.warn('All camera targets failed:', secondErr);
            throw secondErr;
          }
        }
      } catch (err) {
        console.warn('Scanner camera error:', err);
        if (isMounted) {
          setScannerError(
            err?.name === 'NotAllowedError'
              ? 'Akses kamera diblokir. Izinkan kamera di pengaturan browser kamu.'
              : err?.name === 'NotFoundError'
              ? 'Kamera tidak ditemukan. Pastikan perangkat memiliki kamera aktif.'
              : err?.name === 'NotReadableError'
              ? 'Kamera sedang digunakan oleh aplikasi lain. Tutup aplikasi lain yang menggunakan kamera.'
              : err?.message || 'Tidak dapat mengakses kamera. Pastikan izin kamera browser telah diaktifkan.'
          );
        }
      }
    };

    const timer = setTimeout(startScanner, 300);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      if (scannerRef.current) {
        try {
          if (scannerRef.current.isScanning || scannerRef.current.getState() === 2) {
            scannerRef.current.stop().then(() => scannerRef.current?.clear()).catch(() => {});
          } else {
            scannerRef.current.clear();
          }
        } catch (_e) {}
        scannerRef.current = null;
      }
    };
  }, [currentStep, isCardVerified, selectedCameraId, cameraFacing, isBlocked, sesiSiswa?.status]);

  // Handler Pemindaian & Verifikasi Kartu Siswa
  const handleCardScanned = async (decodedText) => {
    if (isVerifyingCardRef.current || isCardVerifiedRef.current) return;
    setIsVerifyingCard(true);

    try {
      const rawData = String(decodedText || '').trim();
      let extractedId = '';

      // 1. Coba dekripsi AES menggunakan SECRET_KEY (format resmi Kartu Pelajar SMP IT HM)
      try {
        const bytes = CryptoJS.AES.decrypt(rawData, SECRET_KEY);
        const decrypted = bytes.toString(CryptoJS.enc.Utf8);
        if (decrypted && decrypted !== 'NO-DATA') {
          extractedId = decrypted.trim();
        }
      } catch (_e) {}

      // 2. Coba parse JSON jika kartu menyimpan objek data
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
      const currentNipd = String(currentSiswa?.nipd || '').trim();
      const currentNisn = String(currentSiswa?.nisn || '').trim();
      const currentId = String(currentSiswa?.id || '').trim();

      const isOwner = Boolean(
        (currentNipd && extractedId === currentNipd) ||
        (currentNisn && extractedId === currentNisn) ||
        (currentId && extractedId === currentId)
      );

      if (isOwner) {
        // Cek ulang kelayakan keuangan & izin Kepala Sekolah tepat setelah kartu terverifikasi
        if (currentSiswa?.id) {
          const eligAfterScan = await checkSiswaCbtExamEligibility(currentSiswa.id, {
            jadwalId: jadwal?.id || jadwalId,
            namaUjian: jadwal?.nama_ujian,
            jenisUjian: jadwal?.jenis_ujian,
            tanggalUjian: jadwal?.tanggal_ujian,
          });
          if (!eligAfterScan.isEligible) {
            setIsVerifyingCard(false);
            await Swal.fire({
              icon: eligAfterScan.reason === 'CHECK_ERROR' ? 'warning' : 'error',
              title: eligAfterScan.reason === 'CHECK_ERROR' ? 'Gagal Memverifikasi Akses' : 'Akses Ujian Ditolak',
              text:
                eligAfterScan.reason === 'CHECK_ERROR'
                  ? eligAfterScan.errorMessage || 'Tidak dapat memverifikasi status keuangan. Periksa koneksi internet dan coba lagi.'
                  : `Kartu pelajar terverifikasi, namun administrasi keuangan kamu belum lunas (Sisa tunggakan: Rp ${(eligAfterScan.sisaTunggakan || 0).toLocaleString('id-ID')}) dan tidak ada izin aktif Kepala Sekolah.`,
              confirmButtonText: 'Kembali ke Jadwal Ujian',
              confirmButtonColor: '#dc2626',
              allowOutsideClick: false,
            });
            if (eligAfterScan.reason !== 'CHECK_ERROR') {
              isLeavingSafelyRef.current = true;
              navigate('/cbt/jadwal-siswa', { replace: true });
            }
            return;
          }
        }

        setIsCardVerified(true);

        // Hentikan kamera scanner sebelum berpindah
        if (scannerRef.current) {
          try {
            if (scannerRef.current.isScanning || scannerRef.current.getState() === 2) {
              await scannerRef.current.stop();
            }
            scannerRef.current.clear();
          } catch (_e) {}
          scannerRef.current = null;
        }

        await Swal.fire({
          icon: 'success',
          title: 'Identitas Terverifikasi!',
          html: `
            <div class="text-left space-y-2 mt-2">
              <p class="text-sm font-bold text-gray-800">Kartu Pelajar valid terkonfirmasi atas nama:</p>
              <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs space-y-1">
                <div class="font-black text-emerald-900 text-sm">${currentSiswa?.nama || currentSiswa?.nama_lengkap || 'Siswa'}</div>
                <div class="text-emerald-700">NISN: ${currentSiswa?.nisn || '-'} | NIPD: ${currentSiswa?.nipd || '-'}</div>
                <div class="text-emerald-700">Kelas: ${currentSiswa?.kelas || '-'}</div>
              </div>
              ${
                isResumingRef.current
                  ? '<p class="text-xs font-semibold text-blue-700 mt-2">Sesi ujian kamu yang sedang berlangsung akan langsung dilanjutkan.</p>'
                  : '<p class="text-xs text-gray-500 mt-2">Silakan melanjutkan ke halaman konfirmasi kepesertaan ujian.</p>'
              }
            </div>
          `,
          confirmButtonText: isResumingRef.current ? 'Lanjutkan Mengerjakan Soal' : 'Lanjut ke Beranda Ujian',
          confirmButtonColor: '#2a2c87',
          allowOutsideClick: false,
        });

        setIsVerifyingCard(false);

        if (isResumingRef.current) {
          if (sesiSiswa?.id && sesiSiswa.status === 'dijeda') {
            await supabase
              .from('cbt_sesi_siswa')
              .update({ status: 'mengerjakan' })
              .eq('id', sesiSiswa.id);
            setSesiSiswa(prev => ({ ...prev, status: 'mengerjakan' }));
            setIsPaused(false);
          }
          setCurrentStep('soal');
        } else {
          // Masuk ke beranda konfirmasi peserta
          setCurrentStep('beranda');
        }
      } else {
        await Swal.fire({
          icon: 'error',
          title: 'Verifikasi Gagal!',
          html: `
            <div class="text-left space-y-2 mt-2">
              <p class="text-sm text-gray-800">Kartu yang dipindai <b>BUKAN milik akun kamu</b> (${currentSiswa?.nama || currentSiswa?.nama_lengkap || 'Siswa'}).</p>
              <div class="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
                Kamu tidak diperkenankan mengerjakan ujian dengan kartu pelajar milik peserta lain.
              </div>
            </div>
          `,
          confirmButtonText: 'Pindai Ulang',
          confirmButtonColor: '#d33',
          allowOutsideClick: false,
        });
        setIsVerifyingCard(false);
      }
    } catch (err) {
      console.error('Scan verification error:', err);
      setIsVerifyingCard(false);
    }
  };

  // Alur 2: Klik Tombol "Mulai Ujian" di Beranda Ujian
  const handleStartExam = async () => {
    try {
      // Pastikan kartu telah terverifikasi sah
      if (!isCardVerified) {
        Swal.fire({
          icon: 'warning',
          title: 'Verifikasi Diperlukan',
          text: 'Kamu harus memverifikasi kartu pelajar terlebih dahulu sebelum memulai ujian.',
          confirmButtonColor: '#2a2c87',
        });
        setCurrentStep('scan');
        return;
      }

      // Validasi ulang pelunasan keuangan & izin Kepala Sekolah tepat sebelum masuk lembar soal
      if (currentSiswa?.id) {
        const eligStart = await checkSiswaCbtExamEligibility(currentSiswa.id, {
          jadwalId: jadwal?.id || jadwalId,
          namaUjian: jadwal?.nama_ujian,
          jenisUjian: jadwal?.jenis_ujian,
          tanggalUjian: jadwal?.tanggal_ujian,
        });
        if (!eligStart.isEligible) {
          await Swal.fire({
            icon: eligStart.reason === 'CHECK_ERROR' ? 'warning' : 'error',
            title: eligStart.reason === 'CHECK_ERROR' ? 'Gagal Memverifikasi Akses' : 'Akses Ujian Ditolak',
            text:
              eligStart.reason === 'CHECK_ERROR'
                ? eligStart.errorMessage || 'Tidak dapat memverifikasi status keuangan. Periksa koneksi internet dan coba lagi.'
                : `Administrasi keuangan kamu belum lunas (Sisa tunggakan: Rp ${(eligStart.sisaTunggakan || 0).toLocaleString('id-ID')}) dan tidak terdapat izin aktif dari Kepala Sekolah.`,
            confirmButtonText: 'Kembali ke Jadwal Ujian',
            confirmButtonColor: '#dc2626',
            allowOutsideClick: false,
          });
          if (eligStart.reason !== 'CHECK_ERROR') {
            isLeavingSafelyRef.current = true;
            navigate('/cbt/jadwal-siswa', { replace: true });
          }
          return;
        }
      }

      // Cek Status Terblokir & status jadwal terkini dari Database Realtime
      const [{ data: checkSesi }, { data: freshJadwalRow }] = await Promise.all([
        supabase
          .from('cbt_sesi_siswa')
          .select('*')
          .eq('jadwal_id', jadwalId)
          .eq('siswa_id', currentSiswa.id)
          .maybeSingle(),
        supabase
          .from('cbt_jadwal_ujian')
          .select('id, status, durasi_menit, mapel_id, tanggal_ujian, jam_mulai, jam_selesai')
          .eq('id', jadwalId)
          .maybeSingle(),
      ]);

      const activeFlags = resolveJadwalRemedialSusulanFlags(freshJadwalRow || jadwal);
      const mapelKkmStart =
        activeMapelKkmRef.current ??
        (await fetchMapelKkm(supabase, (freshJadwalRow || jadwal)?.mapel_id, DEFAULT_CBT_KKM));
      activeMapelKkmRef.current = mapelKkmStart;

      if (checkSesi && checkSesi.status === 'selesai') {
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
          isLeavingSafelyRef.current = true;
          Swal.fire({
            icon: 'info',
            title: examMode === 'remedial' ? 'Remedial Ditutup / Sudah Lulus' : 'Ujian Sudah Selesai',
            text:
              examMode === 'remedial'
                ? 'Akses remedial sudah ditutup oleh guru atau nilai kamu telah mencapai KKM.'
                : 'Status ujian kamu sudah selesai.',
            timer: 1800,
            showConfirmButton: false,
          }).finally(() => navigate('/cbt/jadwal-siswa', { replace: true }));
          return;
        }

        // Mulai Ujian Remedial: simpan nilai awal di catatan_pengawas, bersihkan jawaban & pelanggaran lama, lalu buka kembali sesi
        const initialSeconds = ((freshJadwalRow || jadwal)?.durasi_menit || 90) * 60;
        const nextCatatan = upsertRemedialBaseScoreTag(checkSesi.catatan_pengawas, prevNilai);

        await Promise.all([
          supabase.from('cbt_jawaban_siswa').delete().eq('sesi_id', checkSesi.id),
          supabase.from('cbt_log_pelanggaran').delete().eq('sesi_id', checkSesi.id),
        ]);
        try {
          localStorage.removeItem(`cbt_answers_web_${checkSesi.id}`);
          localStorage.removeItem(`cbt_unsynced_answers_web_${checkSesi.id}`);
          clearPendingBlockLocal(checkSesi.id);
        } catch (_e) {}

        const { data: reopenedSesi, error: reopenErr } = await supabase
          .from('cbt_sesi_siswa')
          .update({
            status: 'mengerjakan',
            is_remedial: true,
            catatan_pengawas: nextCatatan,
            waktu_mulai: new Date().toISOString(),
            waktu_selesai: null,
            sisa_detik: initialSeconds,
            total_pelanggaran: 0,
          })
          .eq('id', checkSesi.id)
          .select()
          .single();

        if (reopenErr) throw reopenErr;
        pendingRemedialSesiRef.current = null;
        failedAnswerQueueRef.current = {};
        setUnsyncedAnswerCount(0);
        setJawabanState({});
        setCurrentIndex(0);
        setBlockCount(0);
        blockCountRef.current = 0;
        lastDbSisaDetikRef.current = initialSeconds;
        sisaDetikRef.current = initialSeconds;
        setSisaDetik(initialSeconds);
        setSesiSiswa(reopenedSesi);
        sesiSiswaRef.current = reopenedSesi;
        setCurrentStep('soal');
        return;
      }

      if (checkSesi && checkSesi.status === 'diblokir') {
        setIsBlocked(true);
        Swal.fire({
          icon: 'error',
          title: 'Kamu Terblokir',
          text: 'Kamu terblokir, silahkan hubungi pengawas.',
          confirmButtonColor: '#d33',
        });
        return;
      }

      // Jika belum ada sesi, buat sesi baru (termasuk flag is_susulan bila mode susulan aktif)
      if (!checkSesi) {
        if (examMode === 'susulan' && !activeFlags.bukaSusulan) {
          isLeavingSafelyRef.current = true;
          Swal.fire({
            icon: 'info',
            title: 'Susulan Ditutup',
            text: 'Akses ujian susulan untuk jadwal ini sudah ditutup oleh guru atau panitia.',
            confirmButtonColor: '#2a2c87',
          }).finally(() => navigate('/cbt/jadwal-siswa', { replace: true }));
          return;
        }
        const initialSeconds = ((freshJadwalRow || jadwal)?.durasi_menit || 90) * 60;
        const { data: newSesi, error: createErr } = await supabase
          .from('cbt_sesi_siswa')
          .insert([
            {
              jadwal_id: jadwalId,
              siswa_id: currentSiswa.id,
              status: 'mengerjakan',
              is_susulan: examMode === 'susulan' && activeFlags.bukaSusulan,
              waktu_mulai: new Date().toISOString(),
              sisa_detik: initialSeconds,
            },
          ])
          .select()
          .single();

        if (createErr) throw createErr;
        lastDbSisaDetikRef.current = initialSeconds;
        sisaDetikRef.current = initialSeconds;
        setSisaDetik(initialSeconds);
        setSesiSiswa(newSesi);
      } else {
        const initialSeconds =
          typeof checkSesi.sisa_detik === 'number' && checkSesi.sisa_detik > 0
            ? checkSesi.sisa_detik
            : ((freshJadwalRow || jadwal)?.durasi_menit || 90) * 60;
        if (checkSesi.status === 'belum_mulai') {
          const isSusulanFlag = Boolean(checkSesi.is_susulan || (examMode === 'susulan' && activeFlags.bukaSusulan));
          await supabase
            .from('cbt_sesi_siswa')
            .update({
              status: 'mengerjakan',
              is_susulan: isSusulanFlag,
              waktu_mulai: checkSesi.waktu_mulai || new Date().toISOString(),
              sisa_detik: initialSeconds,
            })
            .eq('id', checkSesi.id);
          checkSesi.status = 'mengerjakan';
          checkSesi.is_susulan = isSusulanFlag;
          checkSesi.sisa_detik = initialSeconds;
        }
        lastDbSisaDetikRef.current = initialSeconds;
        sisaDetikRef.current = initialSeconds;
        setSisaDetik(initialSeconds);
        setSesiSiswa(checkSesi);
      }

      // Langsung mengarah ke Halaman Soal
      setCurrentStep('soal');
    } catch (err) {
      Swal.fire('Error', err.message || 'Gagal memulai sesi ujian.', 'error');
    }
  };

  // Tampilkan peringatan anti-terjemahan/tempel dan catat ke log pengawas (throttled 6 detik)
  const triggerInputSecurityWarning = (reason, jenisLog = 'terjemahan_keyboard') => {
    setInputSecurityWarning(reason);
    if (inputSecurityTimerRef.current) {
      clearTimeout(inputSecurityTimerRef.current);
    }
    inputSecurityTimerRef.current = setTimeout(() => {
      setInputSecurityWarning('');
    }, 6500);

    const now = Date.now();
    const curSesi = sesiSiswaRef.current;
    if (curSesi?.id && now - lastInputViolationLogAtRef.current >= 6000) {
      lastInputViolationLogAtRef.current = now;
      supabase
        .from('cbt_log_pelanggaran')
        .insert([
          {
            sesi_id: curSesi.id,
            jenis_pelanggaran: jenisLog,
            durasi_detik: 0,
            keterangan: reason,
          },
        ])
        .then(() => {})
        .catch(() => {});
    }
  };

  // Deteksi paksa fitur Terjemahan Otomatis Browser (Google Translate / Edge Translate) saat ujian berlangsung
  useEffect(() => {
    if (currentStep !== 'soal' || isBlocked) return;

    const checkBrowserTranslation = () => {
      const htmlEl = document.documentElement;
      const isHtmlTranslated =
        htmlEl.classList.contains('translated-ltr') ||
        htmlEl.classList.contains('translated-rtl');
      const cardEl = questionCardRef.current;
      const hasInjectedFont = Boolean(cardEl && cardEl.querySelector('font'));

      if (isHtmlTranslated || hasInjectedFont) {
        triggerInputSecurityWarning(
          'Terdeteksi fitur terjemahan otomatis browser aktif! Matikan fitur terjemahan halaman browser kamu selama ujian berlangsung.',
          'terjemahan_browser'
        );
      }
    };

    checkBrowserTranslation();

    const observer = new MutationObserver(() => {
      checkBrowserTranslation();
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'lang'],
    });
    if (questionCardRef.current) {
      observer.observe(questionCardRef.current, {
        childList: true,
        subtree: true,
      });
    }

    return () => {
      observer.disconnect();
    };
  }, [currentStep, isBlocked, currentIndex]);

  const persistUnsyncedAnswerQueue = () => {
    const activeSesi = sesiSiswaRef.current;
    if (!activeSesi?.id) return;
    const key = `cbt_unsynced_answers_web_${activeSesi.id}`;
    const items = failedAnswerQueueRef.current || {};
    const count = Object.keys(items).length;
    setUnsyncedAnswerCount(count);
    try {
      if (count === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(
          key,
          JSON.stringify({
            sessionStartIso: activeSesi.waktu_mulai || '',
            items,
          })
        );
      }
    } catch (_e) {}
  };

  const syncAnswerPayloadsToDb = async (payloads) => {
    if (!Array.isArray(payloads) || payloads.length === 0 || isSubmittingRef.current) return;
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

      payloads.forEach((p) => {
        const k = String(p.soal_id);
        const queued = failedAnswerQueueRef.current[k];
        if (queued && queued.updated_at === p.updated_at) {
          delete failedAnswerQueueRef.current[k];
        }
      });
      persistUnsyncedAnswerQueue();
    } catch (_err) {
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
        queuedList.forEach((p) => {
          const k = String(p.soal_id);
          const current = failedAnswerQueueRef.current[k];
          if (current && current.updated_at === p.updated_at) {
            delete failedAnswerQueueRef.current[k];
          }
        });
        persistUnsyncedAnswerQueue();
      }
    } catch (_e) {
      // Dicoba ulang otomatis pada siklus berikut atau saat event online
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

  // Auto-retry berkala tiap 8 detik + langsung kirim ulang begitu koneksi browser kembali online
  useEffect(() => {
    if (currentStep !== 'soal' || !sesiSiswa?.id) return;
    const handleOnline = () => {
      flushFailedAnswerQueue();
    };
    window.addEventListener('online', handleOnline);
    const retryInterval = setInterval(() => {
      if (Object.keys(failedAnswerQueueRef.current || {}).length > 0) {
        flushFailedAnswerQueue();
      }
    }, 8000);
    return () => {
      window.removeEventListener('online', handleOnline);
      clearInterval(retryInterval);
    };
  }, [currentStep, sesiSiswa?.id]);

  // Flush sisa ketikan teks tertunda saat berpindah nomor soal & bersihkan timer saat unmount
  useEffect(() => {
    flushPendingAnswerSyncs();
  }, [currentIndex]);

  useEffect(() => {
    return () => {
      flushPendingAnswerSyncs();
      if (inputSecurityTimerRef.current) {
        clearTimeout(inputSecurityTimerRef.current);
      }
    };
  }, []);

  // Pilih Jawaban (PG langsung sync; ketikan Isian/Esai di-debounce 800ms agar hemat >90% request DB)
  const handleSelectAnswer = (soalId, value, options = {}) => {
    const useDebounce = Boolean(options?.debounce);
    const activeSesiId = sesiSiswaRef.current?.id || sesiSiswa?.id;

    setJawabanState((prev) => {
      const updated = {
        ...prev,
        [soalId]: {
          ...(prev[soalId] || {}),
          jawaban: value,
        },
      };

      // 1. Backup lokal instan (0ms) & auto-sync DB hanya jika Mode Berkelanjutan aktif
      if (activeSesiId && activeBankModeBerkelanjutanRef.current) {
        try {
          localStorage.setItem(`cbt_answers_web_${activeSesiId}`, JSON.stringify(updated));
        } catch (_e) {}

        const rowPayload = {
          sesi_id: activeSesiId,
          soal_id: soalId,
          jawaban_siswa: value,
          is_ragu: updated[soalId]?.isRagu || false,
          updated_at: new Date().toISOString(),
        };

        // 2. Sync ke DB dengan antrean retry otomatis (Debounce 800ms untuk ketikan teks, langsung untuk PG)
        if (useDebounce) {
          pendingAnswerSyncRef.current[soalId] = rowPayload;
          if (answerSyncTimersRef.current[soalId]) {
            clearTimeout(answerSyncTimersRef.current[soalId]);
          }
          answerSyncTimersRef.current[soalId] = setTimeout(() => {
            const payloadToSend = pendingAnswerSyncRef.current[soalId];
            delete pendingAnswerSyncRef.current[soalId];
            delete answerSyncTimersRef.current[soalId];
            if (payloadToSend && !isSubmittingRef.current) {
              syncAnswerPayloadsToDb([payloadToSend]);
            }
          }, 800);
        } else {
          if (answerSyncTimersRef.current[soalId]) {
            clearTimeout(answerSyncTimersRef.current[soalId]);
            delete answerSyncTimersRef.current[soalId];
            delete pendingAnswerSyncRef.current[soalId];
          }
          syncAnswerPayloadsToDb([rowPayload]);
        }
      }
      return updated;
    });
  };

  // Handler teks jawaban dengan proteksi deteksi suntikan terjemahan / clipboard burst + batas kata Jawaban Singkat + debounce DB 800ms
  const handleGuardedTextAnswer = (soalId, nextValue) => {
    const prevValue = jawabanState[soalId]?.jawaban || '';
    const check = evaluateTextInputBurst(prevValue, nextValue);
    if (check.blocked) {
      triggerInputSecurityWarning(check.reason, 'terjemahan_keyboard');
      return;
    }
    const targetSoal = soalList.find((s) => String(s.id) === String(soalId));
    let finalText = nextValue;
    if (targetSoal?.jenis_soal === 'isian') {
      const policy = resolveSoalPolicySettings(settingsUjianRef.current || settingsUjian);
      const limited = enforceMaxWordsInput(nextValue, policy.maxIsianWords);
      finalText = limited.text;
    }
    handleSelectAnswer(soalId, finalText, { debounce: true });
  };

  // Handler tombol dari Keyboard Aman internal aplikasi (terpercaya, sadar posisi kursor, batas kata Jawaban Singkat, & debounce DB 800ms)
  const handleSecureKeyboardAction = (action) => {
    const soal = soalList[currentIndex];
    if (!soal) return;
    const prevValue = jawabanState[soal.id]?.jawaban || '';
    const inputEl = answerInputRef.current;
    const selection =
      inputEl && typeof inputEl.selectionStart === 'number'
        ? {
            start: inputEl.selectionStart,
            end: typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : inputEl.selectionStart,
          }
        : null;

    const { nextText, nextSelection } = applySecureKeyAction(
      prevValue,
      selection,
      action,
      soal.jenis_soal === 'esai'
    );
    let finalText = nextText;
    let finalSel = nextSelection;
    if (soal.jenis_soal === 'isian') {
      const policy = resolveSoalPolicySettings(settingsUjianRef.current || settingsUjian);
      const limited = enforceMaxWordsInput(nextText, policy.maxIsianWords);
      if (limited.exceeded) {
        finalText = limited.text;
        finalSel = { start: finalText.length, end: finalText.length };
      }
    }
    handleSelectAnswer(soal.id, finalText, { debounce: true });

    if (inputEl && typeof inputEl.setSelectionRange === 'function') {
      requestAnimationFrame(() => {
        try {
          inputEl.focus();
          inputEl.setSelectionRange(finalSel.start, finalSel.end);
        } catch (_e) {}
      });
    }
  };

  // Toggle Ragu-ragu
  const handleToggleRagu = (soalId) => {
    setJawabanState((prev) => {
      const current = prev[soalId] || { jawaban: '', isRagu: false };
      const updated = {
        ...prev,
        [soalId]: {
          ...current,
          isRagu: !current.isRagu,
        },
      };

      if (sesiSiswa?.id && activeBankModeBerkelanjutanRef.current) {
        syncAnswerPayloadsToDb([
          {
            sesi_id: sesiSiswa.id,
            soal_id: soalId,
            jawaban_siswa: current.jawaban,
            is_ragu: !current.isRagu,
            updated_at: new Date().toISOString(),
          },
        ]);
      }
      return updated;
    });
  };

  // Toggle Jeda Ujian oleh Siswa (jika diizinkan)
  const handleTogglePause = async () => {
    const nextPause = !isPaused;
    setIsPaused(nextPause);
    if (sesiSiswa?.id) {
      const currentRem = Math.max(0, Math.floor(sisaDetikRef.current || 0));
      lastDbSisaDetikRef.current = currentRem;
      await supabase
        .from('cbt_sesi_siswa')
        .update({ status: nextPause ? 'dijeda' : 'mengerjakan', sisa_detik: currentRem })
        .eq('id', sesiSiswa.id);
    }
  };

  // Submit Ujian
  const handleSubmitUjian = async (isAuto = false, confirmedWithSignature = false) => {
    if (!isAuto) {
      // Periksa apakah masih ada soal yang ditandai ragu-ragu
      const hasRagu = Object.values(jawabanState).some(item => item?.isRagu);
      if (hasRagu) {
        Swal.fire({
          icon: 'warning',
          title: 'Masih Ada Soal Ragu-Ragu!',
          text: 'Kamu masih memiliki butir soal yang ditandai ragu-ragu. Harap periksa dan hilangkan tanda centang ragu-ragu sebelum mengumpulkan ujian.',
          confirmButtonColor: '#d97706',
        });
        return;
      }

      // Validasi waktu kemunculan tombol selesai (tampilkan_tombol_selesai_menit: N menit terakhir; 0 = selalu aktif)
      const batasMenitTerakhir = Number(settingsUjianRef.current?.tampilkan_tombol_selesai_menit ?? 15);
      if (batasMenitTerakhir > 0 && sisaDetik > batasMenitTerakhir * 60) {
        const sisaTungguMenit = Math.max(1, Math.ceil((sisaDetik - batasMenitTerakhir * 60) / 60));
        Swal.fire({
          title: 'Belum Waktunya Selesai',
          text: `Tombol selesai baru diizinkan aktif pada ${batasMenitTerakhir} menit terakhir ujian (sekitar ${sisaTungguMenit} menit lagi).`,
          icon: 'info',
          confirmButtonColor: '#2a2c87',
        });
        return;
      }

      const totalSoal = soalList.length;
      const terisiCount = soalList.filter(s => {
        const j = jawabanState[s.id]?.jawaban;
        return j !== undefined && j !== null && String(j).trim().length > 0;
      }).length;
      const belumTerisi = totalSoal - terisiCount;


      if (activeBankWajibDijawabRef.current && belumTerisi > 0) {
        Swal.fire({
          title: 'Soal Belum Selesai!',
          html: `
            <div style="font-size: 13.5px; color: #475569; margin-top: 8px; line-height: 1.5;">
              <div style="color: #e11d48; font-weight: bold; font-size: 15px; margin-bottom: 8px;">
                Masih ada ${belumTerisi} dari ${totalSoal} butir soal yang belum kamu kerjakan!
              </div>
              <div>Kamu <b>wajib menjawab seluruh butir soal</b> sebelum dapat mengumpulkan ujian ini. Silakan periksa kembali lembar ujian kamu.</div>
            </div>
          `,
          icon: 'warning',
          confirmButtonText: 'Lanjutkan Mengerjakan',
          confirmButtonColor: '#2a2c87',
        });
        return;
      }

      // Item 3: Semua soal sudah dijawab & tidak ada ragu -> Buka Pop-up Pernyataan & Tanda Tangan Siswa
      if (!isAuto && !confirmedWithSignature) {
        setStudentStatementChecked(false);
        setStudentSignDataUrl('');
        setIsFinishSignModalOpen(true);
        return;
      }
    }

    if (isSubmittingRef.current) return;
    const activeSesi = sesiSiswaRef.current || sesiSiswa;
    if (!activeSesi?.id) return;

    // Batalkan seluruh antrean auto-save ketikan agar tidak menimpa hasil koreksi final
    clearPendingAnswerSyncs();

    setIsFinishSignModalOpen(false);
    isLeavingSafelyRef.current = true;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    Swal.fire({
      title: 'Menyimpan & Mengoreksi...',
      text: 'Sistem sedang memproses hasil penilaian otomatis & daftar hadir...',
      allowOutsideClick: false,
      didOpen: () => Swal.showLoading(),
    });

    try {
      // Jeda acak ringan (0 - 2,8 detik) khusus auto-submit serentak agar 113+ siswa tidak menembak DB di milidetik sama
      if (isAuto) {
        const jitterMs = Math.floor(Math.random() * 2800);
        await new Promise((r) => setTimeout(r, jitterMs));
      }

      // Simpan Tanda Tangan Daftar Hadir Siswa jika tersedia (dengan retry)
      if (activeSesi.id && studentSignDataUrl) {
        try {
          await runSupabaseMutationWithRetry(
            () =>
              supabase.from('cbt_log_pelanggaran').insert([
                {
                  sesi_id: activeSesi.id,
                  jenis_pelanggaran: 'tanda_tangan_hadir_siswa',
                  durasi_detik: 0,
                  keterangan: studentSignDataUrl,
                },
              ]),
            2
          );
        } catch (_signErr) {}
      }

      let totalSkorPG = 0;
      let maxBobotPG = 0;
      let countPG = 0;

      let totalSkorIsian = 0;
      let maxBobotIsian = 0;
      let countIsian = 0;

      let totalSkorEsai = 0;
      let maxBobotEsai = 0;
      let countEsai = 0;
      const wrongNumbers = [];
      const upsertRows = [];
      const nowIso = new Date().toISOString();

      // Kumpulkan seluruh butir Jawaban Singkat ('isian') & Esai ('esai') untuk 1x batch koreksi AI Semantik
      const aiBatchItems = [];
      for (const soal of soalList) {
        if (soal.jenis_soal === 'isian' || soal.jenis_soal === 'esai') {
          aiBatchItems.push({
            itemId: String(soal.id),
            soalId: soal.id,
            jenisSoal: soal.jenis_soal,
            questionText: soal.pertanyaan || '',
            keyAnswer: soal.kunci_jawaban || '',
            rubricText: soal.rubrik_esai || '',
            studentAnswer: jawabanState[soal.id]?.jawaban || '',
            maxScore: parseFloat(soal.bobot_nilai || 1),
          });
        }
      }

      const aiBatchRes =
        aiBatchItems.length > 0
          ? await evaluateAnswersBatchWithAI(aiBatchItems, {
              timeoutMs: 12000,
              subjectName: jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || '',
            })
          : null;

      for (let idx = 0; idx < soalList.length; idx++) {
        const soal = soalList[idx];
        const displayNomor = idx + 1;
        const userAns = jawabanState[soal.id]?.jawaban || '';
        const bobot = parseFloat(soal.bobot_nilai || 1);

        if (soal.jenis_soal === 'pg') {
          countPG++;
          maxBobotPG += bobot;
          const isBenar =
            String(userAns).trim() !== '' &&
            String(userAns).trim().toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
          const skor = isBenar ? bobot : 0;
          totalSkorPG += skor;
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
          maxBobotIsian += bobot;
          const evalRes =
            aiBatchRes?.resultsMap?.get(String(soal.id)) ||
            evaluateShortAnswer(userAns, soal.kunci_jawaban, bobot);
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
          maxBobotEsai += bobot;
          const evalRes =
            aiBatchRes?.resultsMap?.get(String(soal.id)) ||
            evaluateEssayLocalFallback({
              rubricText: soal.rubrik_esai,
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

      // Hitung nilai akhir dengan pemisahan jenis soal dan skema konversi (prioritas Bank Soal siswa)
      const skema = resolveCbtSkemaKonversi({
        bankSkema: activeBankSkemaRef.current,
        jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
        jadwalSkema: jadwal?.skema_konversi,
      });
      const mapelKkm =
        activeMapelKkmRef.current ??
        (await fetchMapelKkm(supabase, jadwal?.mapel_id, DEFAULT_CBT_KKM));
      activeMapelKkmRef.current = mapelKkm;
      const scoreResult = calculateCbtFinalScore({
        skorPg: totalSkorPG,
        maxBobotPg: maxBobotPG,
        countPg: countPG,

        skorIsian: totalSkorIsian,
        maxBobotIsian: maxBobotIsian,
        countIsian: countIsian,

        skorEsai: totalSkorEsai,
        maxBobotEsai: maxBobotEsai,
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
          jadwalId: jadwal?.id || jadwalId,
          siswaId: activeSesi?.siswa_id || currentSiswa?.id,
          siswaKelas: currentSiswa?.kelas || '',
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

      // Update status sesi selesai dengan Auto-Retry 3x
      await runSupabaseMutationWithRetry(
        () =>
          supabase
            .from('cbt_sesi_siswa')
            .update({
              status: 'selesai',
              waktu_selesai: new Date().toISOString(),
              sisa_detik: 0,
              skor_pg: totalSkorPG,
              skor_isian: totalSkorIsian,
              skor_esai: totalSkorEsai,
              nilai_akhir: finalNilai,
              ...(isRemedialSession ? { is_remedial: true } : {}),
              ...(isSusulanSession ? { is_susulan: true } : {}),
            })
            .eq('id', activeSesi.id),
        3
      );

      // Bersihkan backup lokal HANYA setelah server memastikan status selesai tersimpan
      try {
        localStorage.removeItem(`cbt_answers_web_${activeSesi.id}`);
        localStorage.removeItem(`cbt_unsynced_answers_web_${activeSesi.id}`);
      } catch (_e) {}
      failedAnswerQueueRef.current = {};
      setUnsyncedAnswerCount(0);

      const curSet = settingsUjianRef.current || settingsUjian || DEFAULT_PENGATURAN_UJIAN;
      let rankSummary = null;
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
          const pIds = Array.from(new Set(rows.map((r) => r.siswa_id).filter(Boolean)));
          const participantMetaMap = new Map();
          if (pIds.length > 0) {
            const { data: pSiswa } = await supabase
              .from('data_siswa')
              .select('id, kelas, status_keaktifan')
              .in('id', pIds);
            (pSiswa || []).forEach((s) =>
              participantMetaMap.set(String(s.id), {
                kelas: (s.kelas || '').trim(),
                aktif: isActiveStudentRow(s),
              })
            );
          }
          rankSummary = computeStudentExamRanks({
            mySiswaId: currentSiswa?.id,
            myScore: Number(finalNilai ?? 0),
            myKelasNama: currentSiswa?.kelas,
            jadwalKelasId: jadwal?.kelas_id ?? null,
            finishedRows: rows,
            participantMetaMap,
            allKelasRows: allKelasRows || [],
          });
        } catch (_rankErr) {}
      }

      const summaryBlocks = [];
      if (curSet.tampilkan_hasil) {
        const isLulus = Number(finalNilai) >= mapelKkm;
        const modeTitleLabel = isRemedialSession
          ? 'Nilai Akhir Remedial'
          : isSusulanSession
          ? 'Nilai Akhir Susulan'
          : 'Nilai Akhir Kamu';
        const specialNoteHtml = specialScoreInfo?.zeroAnswersFallback
          ? `<div style="margin-top:8px;font-size:11px;font-weight:700;color:#9f1239;background:#fff1f2;border:1px solid #fda4af;border-radius:10px;padding:6px 10px;">Tidak ada jawaban yang diisi.${isRemedialSession && specialScoreInfo.baseScore !== null ? ` Nilai awal (${specialScoreInfo.baseScore.toFixed(1)}) tetap dipertahankan.` : ''}</div>`
          : specialScoreInfo?.appliedCompression && specialScoreInfo.lowerBound !== null && specialScoreInfo.upperBound !== null
          ? `<div style="margin-top:8px;font-size:11px;font-weight:700;color:#92400e;background:#fef3c7;border:1px solid #fcd34d;border-radius:10px;padding:6px 10px;">Nilai ${isRemedialSession ? 'remedial' : 'susulan'} disesuaikan pada rentang ${specialScoreInfo.lowerBound.toFixed(2)} – ${specialScoreInfo.upperBound.toFixed(2)} (di atas KKM dan tidak melebihi nilai terkecil siswa lulus reguler).</div>`
          : '';
        summaryBlocks.push(`
          <div style="background:${isLulus ? '#ecfdf5' : '#fff1f2'};border:1.5px solid ${isLulus ? '#6ee7b7' : '#fda4af'};border-radius:14px;padding:12px 16px;margin-top:10px;">
            <div style="font-size:11px;font-weight:800;color:${isLulus ? '#065f46' : '#9f1239'};text-transform:uppercase;">${modeTitleLabel}</div>
            <div style="font-size:28px;font-weight:900;color:${isLulus ? '#064e3b' : '#881337'};line-height:1.2;margin-top:2px;">${Number(finalNilai).toFixed(1)}</div>
            <div style="display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:8px;">
              <span style="font-size:11px;font-weight:700;color:#334155;background:#ffffff;border:1px solid #cbd5e1;padding:2px 8px;border-radius:8px;">KKM: ${mapelKkm}</span>
              <span style="font-size:11px;font-weight:800;color:#ffffff;background:${isLulus ? '#059669' : '#e11d48'};border:1px solid ${isLulus ? '#047857' : '#be123c'};padding:2px 9px;border-radius:8px;letter-spacing:0.04em;">${isLulus ? '✓ LULUS' : '✕ BELUM TUNTAS'}</span>
            </div>
            ${specialNoteHtml}
          </div>
        `);
      }
      if (curSet.tampilkan_ranking && rankSummary) {
        summaryBlocks.push(`
          <div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:14px;padding:10px 14px;margin-top:8px;">
            <div style="font-size:11px;font-weight:800;color:#b45309;text-transform:uppercase;">Peringkat Rombel (${rankSummary.rombelLabel})</div>
            <div style="font-size:16px;font-weight:900;color:#78350f;margin-top:2px;">Peringkat #${rankSummary.rombelRank} dari ${rankSummary.rombelTotal} siswa</div>
          </div>
        `);
        if (rankSummary.angkatanRank !== null) {
          summaryBlocks.push(`
            <div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:14px;padding:10px 14px;margin-top:8px;">
              <div style="font-size:11px;font-weight:800;color:#3730a3;text-transform:uppercase;">Peringkat ${rankSummary.angkatanLabel}</div>
              <div style="font-size:16px;font-weight:900;color:#1e1b4b;margin-top:2px;">Peringkat #${rankSummary.angkatanRank} dari ${rankSummary.angkatanTotal} siswa</div>
            </div>
          `);
        }
      }
      if (curSet.tampilkan_kesalahan) {
        const salahHtml =
          wrongNumbers.length > 0
            ? `<div style="font-size:12px;font-weight:700;color:#991b1b;margin-top:4px;">Nomor Soal Salah (${wrongNumbers.length} butir): No. ${wrongNumbers.join(', ')}</div>`
            : `<div style="font-size:12px;font-weight:700;color:#15803d;margin-top:4px;">Tidak ada jawaban yang salah (Sempurna!).</div>`;
        summaryBlocks.push(`
          <div style="background:${wrongNumbers.length > 0 ? '#fef2f2' : '#ecfdf5'};border:1px solid ${wrongNumbers.length > 0 ? '#fecaca' : '#a7f3d0'};border-radius:14px;padding:10px 14px;margin-top:8px;text-align:left;">
            <div style="font-size:11px;font-weight:800;color:${wrongNumbers.length > 0 ? '#b91c1c' : '#15803d'};text-transform:uppercase;">Evaluasi Butir Soal</div>
            ${salahHtml}
          </div>
        `);
      }

      Swal.fire({
        icon: 'success',
        title: 'Ujian Berhasil Dikumpulkan',
        html: `
          <div style="font-size:13px;color:#475569;">
            Jawaban Kamu telah tersimpan dengan aman di server sekolah.
            ${summaryBlocks.join('')}
          </div>
        `,
        confirmButtonText: 'Kembali ke Jadwal',
        confirmButtonColor: '#2a2c87',
        allowOutsideClick: false,
      }).then(() => {
        navigate('/cbt/jadwal-siswa');
      });
    } catch (e) {
      console.error(e);
      isLeavingSafelyRef.current = false;
      isSubmittingRef.current = false;
      Swal.fire(
        'Koneksi Padat / Terputus',
        'Gagal mengirim jawaban ke server setelah 3 kali percobaan. Jangan khawatir, seluruh jawaban kamu tetap aman tersimpan di perangkat ini. Tunggu beberapa detik lalu tekan Kumpulkan Ujian kembali atau hubungi pengawas.',
        'error'
      );
    } finally {
      setIsSubmitting(false);
    }
  };
  handleSubmitUjianRef.current = handleSubmitUjian;

  // Periksa Status Blokir Secara Manual dari Server
  const handleCheckBlockStatus = async () => {
    const curSesi = sesiSiswaRef.current;
    if (!curSesi?.id) return;
    try {
      // Jika pemblokiran lokal belum sempat tersinkron ke DB, tuntaskan sinkron dulu agar status lama DB tidak membuka blokir
      if (pendingBlockSyncRef.current) {
        await flushPendingBlockSyncRef.current?.();
        if (pendingBlockSyncRef.current || isBlockedRef.current) {
          Swal.fire({
            icon: 'warning',
            title: 'Status Masih Terblokir',
            text: 'Akses ujian kamu saat ini masih diblokir oleh sistem/pengawas. Silakan hubungi pengawas ruang.',
            confirmButtonColor: '#e11d48',
          });
          return;
        }
      }

      const { data: latestSesi, error } = await supabase
        .from('cbt_sesi_siswa')
        .select('*')
        .eq('id', curSesi.id)
        .maybeSingle();

      if (error) throw error;

      if (latestSesi) {
        setSesiSiswa(latestSesi);
        if (latestSesi.status === 'selesai') {
          handleProctorFinishRedirect();
          return;
        } else if (latestSesi.status === 'mengerjakan') {
          pendingBlockSyncRef.current = null;
          clearPendingBlockLocal(curSesi.id);
          setIsBlocked(false);
          isBlockedRef.current = false;
          setIsPaused(false);
          setBlockedAtMs(null);
          setBlockCountdownSec(null);
          Swal.fire({
            icon: 'success',
            title: 'Blokir Telah Dibuka!',
            text: 'Pengawas telah membuka akses ujian kamu. Silakan lanjutkan pengerjaan.',
            timer: 2000,
            showConfirmButton: false,
          });
        } else {
          Swal.fire({
            icon: 'warning',
            title: 'Status Masih Terblokir',
            text: 'Akses ujian kamu saat ini masih diblokir oleh pengawas. Silakan hubungi pengawas ruang.',
            confirmButtonColor: '#e11d48',
          });
        }
      }
    } catch (err) {
      console.warn('Gagal cek status sesi:', err);
    }
  };

  // =========================================================================
  // HALAMAN TERBLOKIR: TAMPIL SEGERA JIKA STATUS SESI DIBLOKIR ATAU ISBLOCKED
  // =========================================================================
  if (isBlocked || sesiSiswa?.status === 'diblokir') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-rose-950/30 to-slate-950 text-white flex flex-col justify-between p-4 sm:p-8 font-sans select-none">
        {/* Top Navbar */}
        <div className="max-w-3xl mx-auto w-full flex items-center justify-between py-2 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center font-black text-lg shadow-lg shadow-rose-900/40">
              HM
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white tracking-wide">
                Ruang Ujian CBT Siswa
              </h1>
              <p className="text-[11px] text-slate-400">SMP IT Hidayatul Mubtadi-ien</p>
            </div>
          </div>
          <button
            onClick={() => navigate('/cbt/jadwal-siswa')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 hover:text-white text-xs font-semibold transition"
          >
            <LogOut size={14} />
            <span>Keluar ke Jadwal</span>
          </button>
        </div>

        {/* Center Card Halaman Terblokir */}
        <div className="max-w-lg mx-auto w-full my-auto py-8">
          <div className="bg-slate-900/90 backdrop-blur-xl rounded-3xl p-6 sm:p-8 border-2 border-rose-500/40 shadow-2xl shadow-rose-950/60 text-center relative overflow-hidden">
            {/* Background Glow */}
            <div className="absolute -top-24 -left-24 w-48 h-48 bg-rose-600/20 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-rose-600/20 rounded-full blur-3xl pointer-events-none" />

            {/* Icon Alert Besar */}
            <div className="w-20 h-20 mx-auto rounded-3xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center mb-5 text-rose-500 shadow-inner">
              <ShieldAlert size={44} className="animate-pulse" />
            </div>

            {/* Badge Terblokir */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-black uppercase tracking-widest bg-rose-500/20 border border-rose-500/50 text-rose-400 mb-3">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
              AKSES UJIAN DIBLOKIR
            </div>

            {/* Judul & Deskripsi Sesuai Permintaan */}
            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mb-2">
              Kamu Terblokir
            </h2>
            <p className="text-sm font-semibold text-rose-300 mb-4 leading-relaxed">
              Kamu terblokir, silahkan hubungi pengawas.
            </p>

            {/* Info Penyebab Pemblokiran & Hitungan Blokir (1 & 2) */}
            <div className="bg-rose-950/70 border border-rose-500/40 rounded-2xl p-3.5 text-left mb-5 space-y-1.5">
              <p className="text-[11px] font-black uppercase tracking-wider text-rose-300">
                Penyebab Pemblokiran:
              </p>
              <p className="text-xs font-semibold text-white leading-relaxed">
                {blockReason || 'Terdeteksi pelanggaran keamanan ujian atau diblokir oleh Pengawas Ruang.'}
              </p>
              <p className="text-[11px] text-amber-300 font-bold pt-1 border-t border-rose-500/20">
                Riwayat Pemblokiran: ke-{Math.max(1, blockCount)} dari 3 (Pemblokiran ke-4 akan langsung menyelesaikan ujian kamu).
              </p>
            </div>

            {/* Card Info Siswa & Ujian */}
            <div className="bg-slate-950/70 rounded-2xl p-4 border border-white/10 text-left space-y-2 mb-6">
              <div className="flex items-center justify-between text-xs border-b border-white/5 pb-2">
                <span className="text-slate-400">Nama Peserta</span>
                <span className="font-bold text-white font-mono">{currentSiswa?.nama || currentSiswa?.nama_lengkap || 'Siswa'}</span>
              </div>
              <div className="flex items-center justify-between text-xs border-b border-white/5 pb-2">
                <span className="text-slate-400">Kelas / NISN</span>
                <span className="font-semibold text-slate-200">{currentSiswa?.kelas || '-'} • {currentSiswa?.nisn || '-'}</span>
              </div>
              <div className="flex items-center justify-between text-xs border-b border-white/5 pb-2">
                <span className="text-slate-400">Mata Pelajaran</span>
                <span className="font-semibold text-slate-200">{jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || 'Ujian CBT'}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Total Pelanggaran</span>
                <span className="font-black text-rose-400">{sesiSiswa?.total_pelanggaran || 0} Pelanggaran</span>
              </div>
            </div>

            {/* Hitung Mundur Buka Blokir Otomatis (durasi_blokir_menit) */}
            {Number(settingsUjian?.durasi_blokir_menit ?? 5) > 0 && blockCountdownSec !== null && blockCount < 4 && (
              <div className="bg-amber-500/15 border border-amber-400/40 rounded-2xl px-4 py-3 mb-5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  Pembukaan Blokir Otomatis Dalam
                </p>
                <p className="text-2xl font-black font-mono text-amber-200 tracking-wider mt-0.5">
                  {formatTimer(blockCountdownSec)}
                </p>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Atau hubungi pengawas ruang untuk pembukaan lebih cepat.
                </p>
              </div>
            )}

            {/* Live Polling / Realtime Indicator */}
            <div className="bg-slate-800/60 rounded-xl px-4 py-2.5 border border-white/5 flex items-center justify-center gap-2.5 text-xs text-slate-300 mb-5">
              <RefreshCw size={13} className="animate-spin text-rose-400" />
              <span>Menunggu pengawas membuka blokir secara realtime...</span>
            </div>

            {/* Tombol Aksi */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleCheckBlockStatus}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition flex items-center justify-center gap-2 shadow-lg shadow-rose-900/40"
              >
                <RefreshCw size={14} />
                <span>Periksa Status Buka Blokir</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  isLeavingSafelyRef.current = true;
                  navigate('/cbt/jadwal-siswa');
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-bold transition flex items-center justify-center gap-2 border border-white/10"
              >
                <LogOut size={14} />
                <span>Kembali ke Halaman Jadwal</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="max-w-3xl mx-auto w-full text-center py-2 border-t border-white/5 text-[11px] text-slate-500">
          Sistem Pengawasan Keamanan Ujian CBT • SMP IT Hidayatul Mubtadi-ien
        </div>
      </div>
    );
  }

  if (!jadwal || soalList.length === 0) {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center">
        <div className="text-center space-y-3">
          <RefreshCw className="w-8 h-8 animate-spin text-secondary mx-auto" />
          <p className="text-sm font-semibold">Menyiapkan Ruang CBT Siswa...</p>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STEP 1: SCAN KARTU PELAJAR (WAJIB UNTUK MULAI AWAL ATAU MELANJUTKAN)
  // =========================================================================
  if (currentStep === 'scan') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white flex flex-col justify-between p-4 sm:p-6 select-none font-sans">
        {/* Top Navbar */}
        <div className="max-w-4xl mx-auto w-full flex items-center justify-between py-2 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-primary text-white flex items-center justify-center font-black text-lg shadow-md shadow-primary/40">
              HM
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white tracking-wide">
                Verifikasi Kartu Pelajar Peserta CBT
              </h1>
              <p className="text-[11px] text-slate-400">SMP IT Hidayatul Mubtadi-ien</p>
            </div>
          </div>
          <button
            onClick={() => navigate('/cbt/jadwal-siswa')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 hover:text-white text-xs font-semibold transition"
          >
            <LogOut size={14} />
            <span>Keluar</span>
          </button>
        </div>

        {/* Content Body Grid */}
        <div className="max-w-4xl mx-auto w-full my-auto py-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          {/* Kolom Kiri: Informasi Peserta & Petunjuk */}
          <div className="space-y-4">
            {/* Status Sesi Badge */}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-[#85c226]/20 border border-[#85c226]/50 text-[#85c226]">
              <Sparkles size={13} />
              {isResumingRef.current ? 'Melanjutkan Ujian CBT' : 'Memulai Ujian CBT Baru'}
            </div>

            {/* Info Ujian */}
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-white leading-tight">
                {jadwal?.nama_ujian || 'Ujian CBT'}
              </h2>
              <p className="text-xs text-indigo-300 font-medium mt-1">
                {jadwal?.data_mapel?.nama_mapel || 'Mata Pelajaran'} • {jadwal?.durasi_menit || 90} Menit
              </p>
            </div>

            {/* Card Data Siswa */}
            <div className="bg-slate-900/80 backdrop-blur-md rounded-2xl p-4 border border-white/10 shadow-xl space-y-3">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <User size={13} className="text-[#85c226]" /> Data Peserta yang Sedang Login
              </div>
              <div className="space-y-1.5">
                <div className="text-base font-extrabold text-white">
                  {currentSiswa?.nama || currentSiswa?.nama_lengkap || 'Peserta Ujian'}
                </div>
                <div className="text-xs text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                  <span>NISN: <b className="text-white font-mono">{currentSiswa?.nisn || '-'}</b></span>
                  <span>NIPD: <b className="text-white font-mono">{currentSiswa?.nipd || '-'}</b></span>
                  <span>Kelas: <b className="text-white">{currentSiswa?.kelas || '-'}</b></span>
                </div>
              </div>
            </div>

            {/* Petunjuk Pemindaian */}
            <div className="bg-indigo-950/40 rounded-2xl p-4 border border-indigo-500/20 text-xs text-slate-300 space-y-2">
              <div className="font-bold text-white flex items-center gap-1.5 text-xs">
                <ShieldCheck size={14} className="text-[#85c226]" />
                Ketentuan Verifikasi Kartu Pelajar:
              </div>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-300 leading-relaxed">
                <li>Tunjukkan barcode / QR Code pada <b>Kartu Pelajar Fisik</b> kamu ke depan kamera.</li>
                <li>Posisikan kartu agar tidak terkena pantulan cahaya lampu atau silau.</li>
                <li>Sistem mencocokkan identitas kartu secara otomatis demi memastikan integritas ujian.</li>
                <li><b className="text-red-400">Dilarang menggunakan kartu pelajar milik peserta lain.</b></li>
              </ul>
            </div>
          </div>

          {/* Kolom Kanan: Kamera Scanner */}
          <div className="flex flex-col items-center">
            <div className="w-full max-w-sm bg-slate-900/90 backdrop-blur-md p-4 rounded-3xl border border-white/10 shadow-2xl relative">
              {/* Header Box Scanner with Kamera Depan / Belakang Switch */}
              <div className="flex flex-col gap-2 mb-3 px-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <Camera size={14} className="text-[#85c226]" />
                    Pemindai Kamera
                  </span>
                  <div className="flex items-center gap-1 bg-slate-800/80 p-0.5 rounded-xl border border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCameraId('');
                        setCameraFacing('user');
                      }}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold transition flex items-center gap-1 ${
                        cameraFacing === 'user'
                          ? 'bg-[#85c226] text-gray-950 shadow-xs'
                          : 'text-slate-400 hover:text-white'
                      }`}
                      title="Gunakan Kamera Depan"
                    >
                      <User size={10} /> Depan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCameraId('');
                        setCameraFacing('environment');
                      }}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold transition flex items-center gap-1 ${
                        cameraFacing === 'environment'
                          ? 'bg-[#85c226] text-gray-950 shadow-xs'
                          : 'text-slate-400 hover:text-white'
                      }`}
                      title="Gunakan Kamera Belakang"
                    >
                      <Camera size={10} /> Belakang
                    </button>
                  </div>
                </div>

                {/* Optional Device Select Dropdown if Multiple Cameras are Available */}
                {cameraList.length > 1 && (
                  <select
                    value={selectedCameraId}
                    onChange={(e) => setSelectedCameraId(e.target.value)}
                    className="w-full bg-slate-800/90 text-slate-200 border border-white/15 rounded-xl px-2.5 py-1 text-[10.5px] font-medium focus:outline-none focus:ring-1 focus:ring-[#85c226]"
                  >
                    <option value="">Otomatis ({cameraFacing === 'user' ? 'Kamera Depan' : 'Kamera Belakang'})</option>
                    {cameraList.map((cam, idx) => (
                      <option key={cam.id || idx} value={cam.id}>
                        {cam.label || `Kamera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Viewport Frame */}
              <div className="relative w-full aspect-[4/3] bg-black rounded-2xl overflow-hidden border-2 border-emerald-500/40 shadow-inner flex items-center justify-center">
                {/* Container target Html5Qrcode */}
                <div
                  id="cbt-card-scanner-box"
                  className="w-full h-full [&_video]:w-full [&_video]:h-full [&_video]:object-cover"
                />

                {/* Laser Scanning Animation Overlay */}
                {!scannerError && (
                  <div className="pointer-events-none absolute inset-x-6 top-0 bottom-0 flex flex-col justify-center">
                    <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-[#85c226] to-transparent animate-pulse shadow-[0_0_12px_#85c226]" />
                  </div>
                )}

                {/* Loading / Error Overlay */}
                {scannerError ? (
                  <div className="absolute inset-0 bg-slate-950/90 p-4 flex flex-col items-center justify-center text-center">
                    <AlertTriangle size={32} className="text-amber-400 mb-2" />
                    <p className="text-xs font-semibold text-white mb-1">Akses Kamera Bermasalah</p>
                    <p className="text-[11px] text-slate-400 mb-3">{scannerError}</p>
                    <button
                      onClick={() => {
                        setScannerError('');
                        setSelectedCameraId('');
                      }}
                      className="px-3 py-1.5 bg-[#85c226] text-gray-950 font-bold text-xs rounded-xl hover:bg-[#97dd2d] transition"
                    >
                      Coba Muat Ulang Kamera
                    </button>
                    <p className="text-[10px] text-slate-500 mt-2">
                      Jika masih blank hitam, coba tombol Depan / Belakang di atas
                    </p>
                  </div>
                ) : null}
              </div>

              {/* Status Indicator Bar */}
              <div className="mt-3 text-center">
                {isVerifyingCard ? (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold bg-amber-500/20 border border-amber-500/50 text-amber-300">
                    <RefreshCw size={12} className="animate-spin" />
                    <span>Sedang memverifikasi data kartu...</span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 border border-emerald-500/50 text-emerald-300">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    <span>Arahkan QR Kartu Pelajar ke Area Kotak</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="max-w-4xl mx-auto w-full text-center py-2 border-t border-white/5 text-[11px] text-slate-500">
          Sistem Ujian Online CBT & Verifikasi Kartu Siswa • SMP IT Hidayatul Mubtadi-ien
        </div>
      </div>
    );
  }

  // =========================================================================
  // STEP 2: BERANDA UJIAN SISWA (CARD IDENTITAS PESERTA & SOAL)
  // =========================================================================
  if (currentStep === 'beranda') {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col justify-between p-4 sm:p-8 font-sans select-none">
        <div className="max-w-3xl mx-auto w-full space-y-6">
          {/* Header Beranda */}
          <div className="bg-white p-6 rounded-3xl border border-gray-200 shadow-sm flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-primary text-white flex items-center justify-center font-black">
                HM
              </div>
              <div>
                <h1 className="text-base font-black text-gray-900">Beranda Ujian CBT</h1>
                <p className="text-xs text-gray-500">Konfirmasi data kepesertaan sebelum mulai</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {examMode === 'remedial' && (
                <span className="px-3 py-1 bg-amber-100 text-amber-800 border border-amber-300 text-xs font-black rounded-full uppercase">
                  Mode Remedial
                </span>
              )}
              {examMode === 'susulan' && (
                <span className="px-3 py-1 bg-rose-100 text-rose-800 border border-rose-300 text-xs font-black rounded-full uppercase">
                  Mode Susulan
                </span>
              )}
              <span className="px-3 py-1 bg-blue-50 text-primary text-xs font-black rounded-full uppercase">
                {jadwal?.jenis_ujian}
              </span>
            </div>
          </div>

          {examMode === 'remedial' && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-xs text-amber-900 leading-relaxed">
              <strong className="font-extrabold">Informasi Ujian Remedial:</strong> Nilai akhir remedial berada di atas{' '}
              <strong>KKM ({activeMapelKkmRef.current ?? DEFAULT_CBT_KKM})</strong> dan tidak melebihi nilai terkecil siswa yang lulus ujian reguler di kelasmu.
            </div>
          )}
          {examMode === 'susulan' && (
            <div className="bg-rose-50 border border-rose-300 rounded-2xl p-4 text-xs text-rose-900 leading-relaxed">
              <strong className="font-extrabold">Informasi Ujian Susulan:</strong> Kamu mengikuti ujian susulan yang dibuka oleh guru/panitia (berlaku hingga pukul 18.00 WIB hari ini). Nilai akhir susulan berada di atas <strong>KKM ({activeMapelKkmRef.current ?? DEFAULT_CBT_KKM})</strong> dan tidak melebihi nilai terkecil siswa yang lulus ujian reguler di kelasmu.
            </div>
          )}

          {/* CARD 1: IDENTITAS PESERTA */}
          <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
            <h2 className="text-xs font-black uppercase tracking-wider text-gray-400 flex items-center gap-2">
              <User size={15} className="text-primary" /> Identitas Peserta Ujian
            </h2>

            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 pt-2">
              <div className="w-24 h-28 rounded-2xl bg-slate-100 border-2 border-gray-200 overflow-hidden flex items-center justify-center shrink-0">
                {currentSiswa?.foto_url ? (
                  <img
                    src={currentSiswa.foto_url}
                    alt={currentSiswa.nama_lengkap}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User size={40} className="text-gray-400" />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full text-xs">
                <div>
                  <span className="text-gray-400 block text-[11px]">Nama Lengkap Siswa</span>
                  <span className="font-bold text-gray-900 text-sm">{currentSiswa?.nama || currentSiswa?.nama_lengkap || '-'}</span>
                </div>
                <div>
                  <span className="text-gray-400 block text-[11px]">NISN / NIPD</span>
                  <span className="font-bold font-mono text-gray-800">
                    {currentSiswa?.nisn || '-'} / {currentSiswa?.nipd || '-'}
                  </span>
                </div>
                <div>
                  <span className="text-gray-400 block text-[11px]">Kelas & Rombel</span>
                  <span className="font-bold text-gray-800">{jadwal?.data_kelas?.nama_kelas || '-'}</span>
                </div>
                <div>
                  <span className="text-gray-400 block text-[11px]">Ruang Pelaksanaan</span>
                  <span className="font-bold text-gray-800">{jadwal?.data_ruang?.nama_ruang || 'Lab CBT'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* CARD 2: IDENTITAS SOAL UJIAN */}
          <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
            <h2 className="text-xs font-black uppercase tracking-wider text-gray-400 flex items-center gap-2">
              <BookOpen size={15} className="text-primary" /> Identitas Soal & Ketentuan Ujian
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs pt-2">
              <div>
                <span className="text-gray-400 block text-[11px]">Nama Ujian</span>
                <span className="font-bold text-gray-900">{jadwal?.nama_ujian}</span>
              </div>
              <div>
                <span className="text-gray-400 block text-[11px]">Mata Pelajaran</span>
                <span className="font-bold text-primary">{jadwal?.data_mapel?.nama_mapel}</span>
              </div>
              <div>
                <span className="text-gray-400 block text-[11px]">Jumlah Butir Soal</span>
                <span className="font-bold text-gray-900">{soalList.length} Butir</span>
              </div>
              <div>
                <span className="text-gray-400 block text-[11px]">Durasi Pengerjaan</span>
                <span className="font-bold text-gray-900">{jadwal?.durasi_menit} Menit</span>
              </div>
              <div>
                <span className="text-gray-400 block text-[11px]">Pengawas Ruang</span>
                <span className="font-bold text-gray-900">{jadwal?.pengawas?.nama || jadwal?.pengawas?.nama_guru || '-'}</span>
              </div>
              <div>
                <span className="text-gray-400 block text-[11px]">Metode Pengawasan</span>
                <span className="font-bold text-emerald-700">Edge AI Face Tracking</span>
              </div>
            </div>
          </div>

          {/* Tombol Mulai Ujian */}
          <div className="pt-2">
            <button
              onClick={handleStartExam}
              className={`w-full py-4 text-white font-black text-sm rounded-2xl shadow-xl hover:shadow-2xl transition transform hover:-translate-y-0.5 flex items-center justify-center gap-2 ${
                examMode === 'remedial'
                  ? 'bg-amber-500 hover:bg-amber-600'
                  : examMode === 'susulan'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-primary hover:bg-blue-900'
              }`}
            >
              <PlayCircle size={20} />
              <span>
                {examMode === 'remedial'
                  ? 'Mulai Mengerjakan Ujian Remedial'
                  : examMode === 'susulan'
                  ? 'Mulai Mengerjakan Ujian Susulan'
                  : 'Mulai Mengerjakan Ujian Sekarang'}
              </span>
            </button>
          </div>
        </div>

        <div className="text-center text-xs text-gray-400 py-4">
          SMP IT Hidayatul Mubtadi-ien CBT System
        </div>
      </div>
    );
  }

  // =========================================================================
  // STEP 3: HALAMAN SOAL SISWA
  // =========================================================================
  const currentSoal = soalList[currentIndex];
  const currentAnswer = jawabanState[currentSoal?.id]?.jawaban || '';
  const currentIsRagu = jawabanState[currentSoal?.id]?.isRagu || false;

  // Cek apakah tombol selesai diizinkan aktif (tampilkan_tombol_selesai_menit: N menit terakhir; 0 = selalu aktif)
  const batasMenitTombolSelesai = Number(settingsUjian?.tampilkan_tombol_selesai_menit ?? 15);
  const isTombolSelesaiAktif = batasMenitTombolSelesai <= 0 || sisaDetik <= batasMenitTombolSelesai * 60;
  const isTimerPausedGlobal = Boolean(settingsUjian?.hentikan_timer);
  const isSecureKeyboardActive = Boolean(
    settingsUjian?.gunakan_keyboard_aman || activeBankKeyboardAman
  );
  const mapelNameForKeyboard = String(jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || '');
  const defaultSecureKeyboardLang = /bahasa\s*arab|b\.\s*arab|nahwu|shorof|sharaf|tahsin/i.test(
    mapelNameForKeyboard
  )
    ? 'arabic'
    : 'latin';

  const isSecureKeyboardVisibleForCurrentSoal = Boolean(
    isSecureKeyboardActive &&
      currentSoal &&
      (currentSoal.jenis_soal === 'isian' || currentSoal.jenis_soal === 'esai')
  );

  return (
    <div
      translate="no"
      className="notranslate cbt-exam-shell bg-slate-100 font-sans select-none relative"
    >
      {/* Pop-up Pesan dari Pengawas Ruang (Tengah Layar, Tombol Mengerti di Bawah, Auto-Tutup 10 Detik) */}
      {proctorMessage && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white border-2 border-amber-400 rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95">
            <div className="bg-amber-500 text-white px-5 py-3.5 flex items-center gap-2.5">
              <AlertTriangle size={20} className="shrink-0" />
              <div className="flex-1">
                <p className="text-xs font-black uppercase tracking-wider">
                  Pesan dari Pengawas Ruang
                </p>
                <p className="text-[11px] text-amber-100">
                  Otomatis tertutup dalam {proctorMsgCountdown} detik
                </p>
              </div>
            </div>
            <div className="p-5">
              <p className="text-sm font-semibold text-gray-800 leading-relaxed whitespace-pre-line text-center">
                {proctorMessage}
              </p>
            </div>
            <div className="px-5 pb-4 pt-1">
              <button
                type="button"
                onClick={dismissProctorMessage}
                className="w-full py-2.5 bg-[#1E257F] hover:bg-blue-900 text-white text-xs font-extrabold rounded-xl shadow transition cursor-pointer"
              >
                Mengerti ({proctorMsgCountdown}d)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up Pernyataan Kejujuran & Kanvas Tanda Tangan Siswa (Item 3 — Menjadi Daftar Hadir) */}
      {isFinishSignModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden animate-in zoom-in-95">
            <div className="bg-[#1E257F] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">Pernyataan & Tanda Tangan Daftar Hadir</h3>
                <p className="text-[11px] text-indigo-200 mt-0.5">
                  Tanda tangan kamu otomatis masuk ke Daftar Hadir {jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFinishSignModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/15 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {(() => {
                if (activeBankWajibDijawab) return null;
                const belumTerisiModal = soalList.filter((s) => !String(jawabanState[s.id]?.jawaban || '').trim()).length;
                if (belumTerisiModal === 0) return null;
                return (
                  <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs text-amber-900 leading-relaxed flex items-start gap-2">
                    <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-extrabold">Perhatian: Masih Ada Soal Kosong</p>
                      <p className="mt-0.5">
                        Masih ada <strong>{belumTerisiModal}</strong> dari <strong>{soalList.length}</strong> soal yang belum dijawab. Kamu tetap diperbolehkan mengumpulkan, namun soal kosong akan bernilai 0.
                      </p>
                    </div>
                  </div>
                );
              })()}
              {(() => {
                const activeSoalPolicy = resolveSoalPolicySettings(settingsUjian);
                if (activeSoalPolicy.isEsaiMinRelaxed) return null;
                const shortEssays = soalList.filter((s) => {
                  if (s.jenis_soal !== 'esai') return false;
                  const ans = jawabanState[s.id]?.jawaban || '';
                  return countPlainWords(ans) < activeSoalPolicy.effectiveMinEsaiWords;
                });
                if (shortEssays.length === 0) return null;
                const nums = shortEssays.map((s) => `No. ${s.nomorDalamJenis || s.nomor_urut}`).join(', ');
                return (
                  <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs text-amber-900 leading-relaxed flex items-start gap-2">
                    <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-extrabold">Pengingat Panjang Jawaban Esai:</p>
                      <p className="mt-0.5">
                        Jawaban Esai <strong>{nums}</strong> masih kurang dari minimal{' '}
                        <strong>{activeSoalPolicy.effectiveMinEsaiWords} kata</strong>. Kamu disarankan melengkapi uraian terlebih dahulu (atau tetap kumpulkan jika sudah yakin).
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-gray-800 leading-relaxed">
                <p className="font-extrabold text-emerald-800 mb-1">Pernyataan Peserta Ujian:</p>
                <p>
                  Saya, <strong>{currentSiswa?.nama_lengkap || currentSiswa?.nama}</strong> ({currentSiswa?.kelas || '-'}), menyatakan dengan sungguh-sungguh bahwa seluruh jawaban ujian mata pelajaran <strong>{jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian}</strong> ini saya kerjakan sendiri dengan jujur tanpa kecurangan, dan tanda tangan di bawah ini sah sebagai bukti kehadiran saya pada Daftar Hadir Peserta Ujian.
                </p>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer text-xs font-semibold text-gray-700 bg-gray-50 p-3 rounded-xl border border-gray-200">
                <input
                  type="checkbox"
                  checked={studentStatementChecked}
                  onChange={(e) => setStudentStatementChecked(e.target.checked)}
                  className="mt-0.5 w-4 h-4 text-[#1E257F] rounded cursor-pointer"
                />
                <span>Saya telah memeriksa seluruh jawaban dan menyetujui pernyataan di atas.</span>
              </label>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Tanda Tangan Peserta (Daftar Hadir):
                </label>
                <SignatureCanvas
                  height={145}
                  onChange={(dataUrl) => setStudentSignDataUrl(dataUrl || '')}
                  onClear={() => setStudentSignDataUrl('')}
                />
              </div>

              <div className="flex items-center gap-2.5 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsFinishSignModalOpen(false)}
                  className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Periksa Kembali
                </button>
                <button
                  type="button"
                  disabled={!studentStatementChecked || !studentSignDataUrl || isSubmitting}
                  onClick={() => handleSubmitUjian(false, true)}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white text-xs font-extrabold rounded-xl shadow transition cursor-pointer"
                >
                  Kumpulkan Ujian & Simpan Daftar Hadir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* HEADER FIXED ATAS (2 baris rapi di mobile agar tidak pernah meluber ke kanan/kiri) */}
      <header className="shrink-0 z-30 bg-white border-b border-gray-200 shadow-sm px-3 sm:px-4 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-primary text-white flex items-center justify-center font-black text-xs sm:text-sm">
            HM
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-xs sm:text-sm font-bold text-gray-900 leading-snug">
              {jadwal.nama_ujian}
            </h1>
            <p className="text-[11px] text-gray-500 font-medium leading-tight">
              Peserta: {currentSiswa?.nama_lengkap} (NISN: {currentSiswa?.nisn})
            </p>
          </div>
        </div>

        {/* Kontrol Kanan: Timer, Jeda, Selesai (Dinamis), Daftar Soal */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 min-w-0">
          {/* Indikator jika ada jawaban lokal belum tersinkron ke server */}
          {unsyncedAnswerCount > 0 && (
            <button
              type="button"
              role="status"
              aria-live="polite"
              onClick={flushFailedAnswerQueue}
              title="Klik untuk mencoba mengirim ulang jawaban sekarang"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[11px] font-bold transition cursor-pointer"
            >
              <span>{unsyncedAnswerCount} blm sinkron</span>
            </button>
          )}

          {/* Countdown Timer */}
          <div
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl font-mono text-xs sm:text-sm font-black shadow-inner ${
              isTimerPausedGlobal
                ? 'bg-amber-500 text-white border border-amber-600'
                : sisaDetik < 300
                ? 'bg-red-600 text-white animate-pulse'
                : sisaDetik < 900
                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                : 'bg-slate-100 text-slate-800'
            }`}
          >
            <Clock size={14} className="shrink-0" aria-hidden="true" />
            <span>{formatTimer(sisaDetik)}</span>
            {isTimerPausedGlobal && (
              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-white text-amber-700">
                DIJEDA
              </span>
            )}
            {!resolveExamTimeFlags(settingsUjian).waktuSelesaiFleksibel && jadwal?.jam_selesai && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-600 text-white">
                s.d. {String(jadwal.jam_selesai).slice(0, 5)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Tombol Jeda */}
            <button
              type="button"
              onClick={handleTogglePause}
              aria-label={isPaused ? 'Lanjutkan Ujian' : 'Jeda Ujian'}
              className={`min-h-[36px] min-w-[36px] p-1.5 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
                isPaused
                  ? 'bg-amber-500 text-white border-amber-600'
                  : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border-gray-300'
              }`}
              title={isPaused ? 'Lanjutkan Ujian' : 'Jeda Ujian'}
            >
              {isPaused ? <PlayCircle size={16} aria-hidden="true" /> : <PauseCircle size={16} aria-hidden="true" />}
            </button>

            {/* Tombol Selesai (Dinamis: Diatur berdasarkan Time Picker) */}
            {isTombolSelesaiAktif && (
              <button
                type="button"
                onClick={() => handleSubmitUjian(false)}
                disabled={isSubmitting}
                className="min-h-[36px] px-3 sm:px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-sm transition animate-in fade-in cursor-pointer"
              >
                Selesai
              </button>
            )}

            {/* Tombol Daftar Soal */}
            <button
              type="button"
              onClick={() => setIsDrawerOpen(!isDrawerOpen)}
              className="min-h-[36px] px-3 sm:px-3.5 py-1.5 bg-primary hover:bg-blue-900 text-white text-xs font-bold rounded-xl transition cursor-pointer"
            >
              Daftar Soal
            </button>
          </div>
        </div>
      </header>

      {/* Banner Informasi Hentikan Timer Serentak */}
      {isTimerPausedGlobal && (
        <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-3 sm:px-4 py-2 text-center text-xs font-bold text-amber-900 flex items-center justify-center gap-2">
          <PauseCircle size={15} className="text-amber-600 shrink-0" />
          <span>Timer ujian sedang dihentikan sementara oleh Pengawas/Admin. Kamu tetap dapat mengerjakan soal.</span>
        </div>
      )}

      {/* Region Peringatan Pengawasan Kamera (Pre-mounted Live Region + Inline Banner tanpa mencuri fokus soal) */}
      <div role="region" aria-label="Peringatan Pengawasan Kamera" className="shrink-0">
        <p className="sr-only">Pengumuman pengawasan kamera ujian</p>
        <div aria-live="assertive" className="sr-only">
          {cameraWarning?.text || ''}
        </div>
        {cameraWarning && (
          <div
            role="alert"
            className="bg-red-50 border-b-2 border-red-400 px-4 py-2.5 shadow-sm"
          >
            <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldAlert size={18} className="text-red-600 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[11px] font-black uppercase tracking-wider text-red-700">
                    Peringatan Pengawasan Kamera ({cameraWarning.strike}/3)
                  </p>
                  <p className="text-xs font-bold text-red-900 leading-snug">
                    {cameraWarning.text}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onFocus={() => {
                  isWarningControlFocusedRef.current = true;
                }}
                onBlur={() => {
                  isWarningControlFocusedRef.current = false;
                  if (cameraWarning) scheduleCameraWarningDismiss();
                }}
                onClick={() => {
                  isWarningControlFocusedRef.current = false;
                  if (cameraWarningTimerRef.current) {
                    clearTimeout(cameraWarningTimerRef.current);
                    cameraWarningTimerRef.current = null;
                  }
                  setCameraWarning(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-red-100 hover:bg-red-200 text-red-800 text-[11px] font-extrabold shrink-0 cursor-pointer transition"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </div>

      {/* TAMPILAN SOAL: AREA SCROLL VERTIKAL MANDIRI (SINKRON MOBILE-APP, ANTI-GESER KANAN/KIRI) */}
      <main className="cbt-exam-scroll w-full">
        <div
          className={`max-w-4xl w-full mx-auto p-3 sm:p-6 space-y-3 sm:space-y-4 ${
            isSecureKeyboardVisibleForCurrentSoal ? 'pb-6' : 'pb-24 sm:pb-10'
          }`}
        >
        {(() => {
          const examSectionGroups = buildExamSectionGroups(soalList);
          if (examSectionGroups.length === 0) return null;
          const activeJenis = normalizeJenisSoal(currentSoal.jenis_soal);

          return (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs p-2 flex items-center gap-2 overflow-x-auto">
              {examSectionGroups.map((sec) => {
                const isActive = activeJenis === sec.key;
                const answeredInSec = sec.items.filter((item) => {
                  const st = jawabanState[item.id];
                  return st?.jawaban && st.jawaban.toString().trim().length > 0;
                }).length;
                const activeClasses =
                  sec.key === 'pg'
                    ? 'bg-primary text-white shadow-sm'
                    : sec.key === 'isian'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'bg-purple-600 text-white shadow-sm';

                return (
                  <button
                    key={sec.key}
                    type="button"
                    onClick={() => {
                      const firstUnanswered = sec.items.find((item) => {
                        const st = jawabanState[item.id];
                        return !(st?.jawaban && st.jawaban.toString().trim().length > 0);
                      });
                      const targetItem = firstUnanswered || sec.items[0];
                      if (targetItem && typeof targetItem.globalIndex === 'number') {
                        setCurrentIndex(targetItem.globalIndex);
                      }
                    }}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                      isActive
                        ? activeClasses
                        : 'bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200'
                    }`}
                  >
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                        isActive ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'
                      }`}
                    >
                      Bagian {sec.code}
                    </span>
                    <span>{sec.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : answeredInSec === sec.count
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {answeredInSec}/{sec.count}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}

        <div
          ref={questionCardRef}
          translate="no"
          className="notranslate bg-white rounded-2xl sm:rounded-3xl border border-gray-200 shadow-sm p-4 sm:p-8 space-y-5 sm:space-y-6 min-w-0"
        >
          {/* Header Soal */}
          <div className="flex flex-wrap justify-between items-center gap-2 pb-4 border-b border-gray-100">
            <div className="flex items-center gap-2.5">
              <span
                className={`w-9 h-9 rounded-xl text-white font-black text-sm flex items-center justify-center shadow-xs ${
                  currentSoal.jenis_soal === 'pg'
                    ? 'bg-primary'
                    : currentSoal.jenis_soal === 'isian'
                    ? 'bg-amber-600'
                    : 'bg-purple-600'
                }`}
              >
                {currentSoal.nomorDalamJenis || 1}
              </span>
              <div>
                <p className="text-xs font-extrabold text-gray-800 leading-tight">
                  Bagian {currentSoal.sectionCode || 'A'}:{' '}
                  {currentSoal.sectionLabel ||
                    (currentSoal.jenis_soal === 'pg'
                      ? 'Pilihan Ganda'
                      : currentSoal.jenis_soal === 'isian'
                      ? 'Jawaban Singkat'
                      : 'Esai / Uraian')}
                </p>
                <p className="text-[11px] font-semibold text-gray-400">
                  Soal {currentSoal.nomorDalamJenis || 1} dari {currentSoal.totalDalamJenis || soalList.length}{' '}
                  <span className="text-gray-300">•</span> Urutan {currentIndex + 1}/{soalList.length} total
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                  currentSoal.jenis_soal === 'pg'
                    ? 'bg-blue-50 text-blue-700'
                    : currentSoal.jenis_soal === 'isian'
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-purple-50 text-purple-700'
                }`}
              >
                {currentSoal.sectionLabel ||
                  (currentSoal.jenis_soal === 'pg'
                    ? 'Pilihan Ganda'
                    : currentSoal.jenis_soal === 'isian'
                    ? 'Jawaban Singkat'
                    : 'Esai / Uraian')}
              </span>
              <span className="text-xs text-gray-500 font-bold">
                Bobot: {currentSoal.bobot_nilai} Poin
              </span>
            </div>
          </div>

          {/* Teks Pertanyaan */}
          <div className="text-sm sm:text-lg font-medium text-gray-800 leading-relaxed space-y-4 min-w-0">
            <div
              tabIndex={0}
              role="region"
              aria-label="Teks Pertanyaan Soal"
              className="overflow-x-auto max-w-full text-gray-900 leading-relaxed font-sans"
            >
              <CbtMathRenderer text={currentSoal.pertanyaan} />
            </div>
            {currentSoal.gambar_url && (
              <CbtZoomableImage
                src={currentSoal.gambar_url}
                alt={`Diagram ${currentSoal.sectionLabel || 'Soal'} No ${currentSoal.nomorDalamJenis || 1}`}
                caption={`Gambar ${currentSoal.sectionLabel || 'Soal'} No. ${currentSoal.nomorDalamJenis || 1}`}
                containerClassName="my-2 rounded-2xl"
              />
            )}
          </div>

          {/* Lembar Jawaban */}
          <div className="pt-4 border-t border-gray-100">
            {/* Pilihan Ganda */}
            {currentSoal.jenis_soal === 'pg' && (
              <div className="space-y-3">
                {(currentSoal.opsi_jawaban || []).map((op, idx) => {
                  const isSelected = currentAnswer === op.id;
                  const displayLabel = String.fromCharCode(65 + idx);
                  return (
                    <div
                      key={op.id || idx}
                      onClick={() => handleSelectAnswer(currentSoal.id, op.id)}
                      className={`p-3 sm:p-4 rounded-2xl border-2 flex items-center gap-2.5 sm:gap-3 cursor-pointer transition min-w-0 ${
                        isSelected
                          ? 'bg-blue-50/70 border-primary text-primary font-bold shadow-sm'
                          : 'bg-gray-50/50 border-gray-200 text-gray-700 hover:bg-gray-100 hover:border-gray-300'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center font-black text-xs transition ${
                          isSelected ? 'bg-primary text-white shadow' : 'bg-gray-200 text-gray-700'
                        }`}
                      >
                        {displayLabel}
                      </span>
                      <div className="flex-1 min-w-0 space-y-2">
                        {op.text ? (
                          <div className="text-sm sm:text-base leading-relaxed overflow-x-auto max-w-full">
                            <CbtMathRenderer text={op.text} inline />
                          </div>
                        ) : null}
                        {op.gambar_url && (
                          <CbtZoomableImage
                            src={op.gambar_url}
                            alt={`Opsi ${displayLabel}`}
                            caption={`Gambar Pilihan ${displayLabel} (${currentSoal.sectionLabel || 'Pilihan Ganda'} No. ${currentSoal.nomorDalamJenis || 1})`}
                            maxHeightClass="max-h-[45dvh]"
                            compact
                            containerClassName="mt-1.5"
                          />
                        )}
                      </div>
                      {isSelected && <CheckCircle2 size={18} className="text-primary" />}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Jawaban Singkat */}
            {currentSoal.jenis_soal === 'isian' && (() => {
              const activeSoalPolicy = resolveSoalPolicySettings(settingsUjian);
              const isianWordCount = countPlainWords(currentAnswer);
              const isAtLimit = isianWordCount >= activeSoalPolicy.maxIsianWords;
              return (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="cbt-answer-isian"
                    className="block text-xs font-bold text-gray-700"
                  >
                    Jawaban Singkat:
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                        isAtLimit
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : 'bg-gray-100 text-gray-700 border-gray-200'
                      }`}
                    >
                      {isianWordCount} / maks. {activeSoalPolicy.maxIsianWords} kata
                    </span>
                    <span
                      id="cbt-answer-isian-hint"
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                        isSecureKeyboardActive
                          ? 'bg-indigo-50 text-primary border-indigo-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      <ShieldCheck size={12} aria-hidden="true" />
                      <span>
                        {isSecureKeyboardActive
                          ? 'Mode Keyboard Aman (Anti-Terjemahan)'
                          : 'Proteksi Anti-Tempel & Anti-Terjemahan Aktif'}
                      </span>
                    </span>
                  </div>
                </div>

                {inputSecurityWarning && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900"
                  >
                    <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{inputSecurityWarning}</span>
                  </div>
                )}

                <input
                  ref={answerInputRef}
                  id="cbt-answer-isian"
                  name="cbt_answer_isian"
                  type="text"
                  dir="auto"
                  translate="no"
                  aria-describedby="cbt-answer-isian-hint"
                  inputMode={isSecureKeyboardActive ? 'none' : 'text'}
                  enterKeyHint="done"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={
                    isSecureKeyboardActive
                      ? 'Ketik jawaban menggunakan Keyboard Aman di bawah...'
                      : `Ketikkan jawaban singkat (maks. ${activeSoalPolicy.maxIsianWords} kata)...`
                  }
                  value={currentAnswer}
                  onFocus={() => {
                    if (isSecureKeyboardActive) setSecureKeyboardExpanded(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (e.isComposing || e.keyCode === 229) return;
                      e.preventDefault();
                    }
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    triggerInputSecurityWarning(
                      'Aksi tempel (Paste) diblokir demi integritas ujian. Ketikkan jawaban secara langsung.',
                      'copy_paste'
                    );
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    triggerInputSecurityWarning(
                      'Menyeret teks ke kotak jawaban tidak diperbolehkan saat ujian.',
                      'copy_paste'
                    );
                  }}
                  onCopy={(e) => e.preventDefault()}
                  onCut={(e) => e.preventDefault()}
                  onChange={(e) => handleGuardedTextAnswer(currentSoal.id, e.target.value)}
                  className="notranslate w-full text-base min-h-[48px] font-bold border-2 border-gray-300 rounded-2xl p-3.5 focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition"
                />
                {isAtLimit && (
                  <p className="text-[11px] font-semibold text-amber-700">
                    Batas maksimal Jawaban Singkat ({activeSoalPolicy.maxIsianWords} kata) tercapai.
                  </p>
                )}
              </div>
              );
            })()}

            {/* Essay */}
            {currentSoal.jenis_soal === 'esai' && (() => {
              const activeSoalPolicy = resolveSoalPolicySettings(settingsUjian);
              const reqEsaiWords = activeSoalPolicy.effectiveMinEsaiWords;
              const esaiWordCount = countPlainWords(currentAnswer);
              const isEsaiEnough = esaiWordCount >= reqEsaiWords;
              return (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="cbt-answer-esai"
                    className="block text-xs font-bold text-gray-700"
                  >
                    Jawaban Uraian Kamu:
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                        isEsaiEnough
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : esaiWordCount > 0
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : 'bg-gray-100 text-gray-700 border-gray-200'
                      }`}
                    >
                      {esaiWordCount} / min. {reqEsaiWords} kata
                    </span>
                    <span
                      id="cbt-answer-esai-hint"
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                        isSecureKeyboardActive
                          ? 'bg-indigo-50 text-primary border-indigo-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      <ShieldCheck size={12} aria-hidden="true" />
                      <span>
                        {isSecureKeyboardActive
                          ? 'Mode Keyboard Aman (Anti-Terjemahan)'
                          : 'Proteksi Anti-Tempel & Anti-Terjemahan Aktif'}
                      </span>
                    </span>
                  </div>
                </div>

                {inputSecurityWarning && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-900"
                  >
                    <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{inputSecurityWarning}</span>
                  </div>
                )}

                <textarea
                  ref={answerInputRef}
                  id="cbt-answer-esai"
                  name="cbt_answer_esai"
                  rows={6}
                  dir="auto"
                  translate="no"
                  aria-describedby="cbt-answer-esai-hint"
                  inputMode={isSecureKeyboardActive ? 'none' : 'text'}
                  enterKeyHint="enter"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={
                    isSecureKeyboardActive
                      ? 'Tuliskan uraian jawaban menggunakan Keyboard Aman di bawah...'
                      : reqEsaiWords <= 1
                      ? 'Tuliskan jawaban kamu di sini...'
                      : `Tuliskan jawaban uraian kamu secara lengkap (minimal ${reqEsaiWords} kata)...`
                  }
                  value={currentAnswer}
                  onFocus={() => {
                    if (isSecureKeyboardActive) setSecureKeyboardExpanded(true);
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    triggerInputSecurityWarning(
                      'Aksi tempel (Paste) diblokir demi integritas ujian. Ketikkan uraian jawaban secara langsung.',
                      'copy_paste'
                    );
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    triggerInputSecurityWarning(
                      'Menyeret teks ke kotak jawaban tidak diperbolehkan saat ujian.',
                      'copy_paste'
                    );
                  }}
                  onCopy={(e) => e.preventDefault()}
                  onCut={(e) => e.preventDefault()}
                  onChange={(e) => handleGuardedTextAnswer(currentSoal.id, e.target.value)}
                  className="notranslate w-full text-base border-2 border-gray-300 rounded-2xl p-4 focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition leading-relaxed"
                />
                <p
                  className={`text-[11px] font-semibold ${
                    isEsaiEnough
                      ? 'text-emerald-700'
                      : esaiWordCount > 0
                      ? 'text-amber-700'
                      : 'text-gray-500'
                  }`}
                >
                  {isEsaiEnough
                    ? 'Jawaban uraian memenuhi batas minimal kata.'
                    : reqEsaiWords <= 1
                    ? 'Tuliskan jawaban kamu dengan jelas.'
                    : `Uraikan jawaban secara jelas (minimal ${reqEsaiWords} kata).`}
                </p>
              </div>
              );
            })()}
          </div>
        </div>
        </div>
      </main>

      {/* FLOATING CAMERA PREVIEW (AI DETECTOR) DI SUDUT KANAN BAWAH — OTOMATIS NAIK DI ATAS KEYBOARD AMAN & FOOTER */}
      {/* Hanya di-mount saat pengaturan kamera aktif; saat di-minimize, <video> tetap aktif di balik badge agar AI & live feed ke pengawas tidak terhenti */}
      {isCameraProctoringEnabled && (
        <div
          style={{
            bottom: isSecureKeyboardVisibleForCurrentSoal
              ? secureKeyboardExpanded
                ? 'calc(18.5rem + env(safe-area-inset-bottom, 0px))'
                : 'calc(6.75rem + env(safe-area-inset-bottom, 0px))'
              : 'calc(4.5rem + env(safe-area-inset-bottom, 0px))',
          }}
          className={`fixed right-3 sm:right-4 z-40 transition-all ${
            isCameraMinimized
              ? ''
              : 'bg-white/90 backdrop-blur-md p-1.5 rounded-2xl border border-gray-200 shadow-2xl hover:scale-105'
          }`}
        >
          <div
            className={
              isCameraMinimized
                ? 'pointer-events-none absolute right-1 bottom-1 w-10 h-8 opacity-[0.01] overflow-hidden rounded-lg -z-10'
                : 'relative w-28 h-20 bg-black rounded-xl overflow-hidden'
            }
          >
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover -scale-x-100"
            />
            {!isCameraMinimized && (
              <>
                <div
                  className={`absolute top-1 left-1 px-1.5 py-0.5 rounded-md text-[8px] font-black text-white flex items-center gap-1 ${
                    faceStatus === 'normal' ? 'bg-emerald-600' : 'bg-red-600 animate-pulse'
                  }`}
                >
                  <Video size={10} />
                  <span>{faceStatus === 'normal' ? 'AI OK' : getFaceAnomalyMeta(faceStatus).badge}</span>
                </div>
                {cameraActive && (
                  <div className="absolute bottom-1 left-1 flex items-center gap-1 px-1.5 py-0.5 bg-black/60 rounded text-[7px] text-emerald-400 font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
                    <span>LIVE</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setIsCameraMinimized(true)}
                  title="Minimalkan tampilan kamera (pengawasan AI & live ke pengawas tetap aktif)"
                  className="absolute bottom-1 right-1 p-1 rounded-md bg-black/65 hover:bg-black/85 text-white transition cursor-pointer"
                >
                  <Minimize2 size={11} />
                </button>
              </>
            )}
          </div>

          {isCameraMinimized && (
            <button
              type="button"
              onClick={() => setIsCameraMinimized(false)}
              title="Tampilkan pratinjau kamera (pengawasan AI sedang aktif)"
              className={`relative z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border shadow-lg text-[10px] font-extrabold transition cursor-pointer ${
                faceStatus !== 'normal'
                  ? 'bg-red-50 border-red-400 text-red-700 animate-pulse'
                  : 'bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  faceStatus !== 'normal' ? 'bg-red-600' : 'bg-emerald-500 animate-pulse'
                }`}
              />
              <Camera size={13} className={faceStatus !== 'normal' ? 'text-red-600' : 'text-emerald-600'} />
              <span>{faceStatus === 'normal' ? 'AI Aktif' : getFaceAnomalyMeta(faceStatus).badge}</span>
              <Maximize2 size={11} className="text-gray-500 ml-0.5" />
            </button>
          )}
        </div>
      )}

      {/* AREA DOCKED BAWAH: KEYBOARD AMAN MENEMPEL LANGSUNG DI ATAS NAVIGASI BAWAH (SINKRON MOBILE-APP) */}
      <div className="shrink-0 z-30 w-full">
        {isSecureKeyboardVisibleForCurrentSoal && (
          <CbtSecureKeyboard
            docked
            onKeyAction={handleSecureKeyboardAction}
            multiline={currentSoal.jenis_soal === 'esai'}
            expanded={secureKeyboardExpanded}
            onToggleExpand={() => setSecureKeyboardExpanded((v) => !v)}
            defaultLanguage={defaultSecureKeyboardLang}
          />
        )}

        {/* BOTTOM NAVIGATION BAR: Sebelumnya, Ragu-ragu, Berikutnya / Kumpulkan */}
        <footer className="cbt-exam-footer-safe bg-white border-t border-gray-200 shadow-lg pt-2.5 sm:py-3">
          <div className="max-w-4xl mx-auto grid grid-cols-3 sm:flex sm:items-center sm:justify-between gap-1.5 sm:gap-3">
            {/* Tombol Sebelumnya */}
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
              className="min-w-0 flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-4 py-2 sm:py-2.5 bg-gray-100 hover:bg-gray-200 disabled:opacity-30 disabled:cursor-not-allowed text-gray-700 font-bold text-[11px] sm:text-xs rounded-xl transition cursor-pointer"
            >
              <ChevronLeft size={15} className="shrink-0" aria-hidden="true" />
              <span className="truncate">Sebelumnya</span>
            </button>

            {/* Checkbox Ragu-Ragu */}
            <label className="min-w-0 flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3.5 py-2 bg-amber-50 border border-amber-300 rounded-xl cursor-pointer hover:bg-amber-100 transition">
              <input
                type="checkbox"
                checked={currentIsRagu}
                onChange={() => handleToggleRagu(currentSoal.id)}
                className="w-4 h-4 shrink-0 text-amber-600 rounded border-amber-400 focus:ring-amber-500"
              />
              <span className="text-[11px] sm:text-xs font-bold text-amber-900 truncate">Ragu-ragu</span>
            </label>

            {/* Tombol Selanjutnya atau Kumpulkan Ujian pada soal terakhir */}
            {currentIndex < soalList.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.min(soalList.length - 1, prev + 1))}
                className="min-w-0 flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-5 py-2 sm:py-2.5 bg-primary hover:bg-blue-900 text-white font-bold text-[11px] sm:text-xs rounded-xl shadow-md transition cursor-pointer"
              >
                <span className="truncate">Selanjutnya</span>
                <ChevronRight size={15} className="shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSubmitUjian(false)}
                disabled={isSubmitting}
                className={`min-w-0 flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-5 py-2 sm:py-2.5 font-bold text-[11px] sm:text-xs rounded-xl shadow-md transition animate-in fade-in cursor-pointer ${
                  isTombolSelesaiAktif
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-slate-200 hover:bg-slate-300 text-slate-600'
                }`}
              >
                {isTombolSelesaiAktif ? (
                  <Send size={14} className="shrink-0" aria-hidden="true" />
                ) : (
                  <Lock size={13} className="shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">
                  {isSubmitting
                    ? 'Mengumpulkan...'
                    : isTombolSelesaiAktif
                    ? 'Kumpulkan'
                    : `Selesai (${batasMenitTombolSelesai}m)`}
                </span>
              </button>
            )}
          </div>
        </footer>
      </div>

      {/* POP-UP DRAWER DAFTAR SOAL (HIJAU = DIISI, ABU-ABU = BELUM) */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
          <div className="w-80 max-w-[88vw] bg-white h-full shadow-2xl p-5 sm:p-6 flex flex-col justify-between animate-in slide-in-from-right duration-200">
            <div>
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-sm text-primary">Daftar Nomor Soal</h3>
                <button
                  onClick={() => setIsDrawerOpen(false)}
                  className="text-xs font-semibold text-gray-500 hover:text-gray-900"
                >
                  Tutup
                </button>
              </div>

              {/* Legenda Warna */}
              <div className="grid grid-cols-3 gap-2 text-[10px] text-gray-600 mb-4 pb-3 border-b">
                <div className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded bg-emerald-600 block" /> Diisi
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded bg-amber-400 block" /> Ragu
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded bg-gray-200 block" /> Belum
                </div>
              </div>

              {/* Grid Nomor Soal Dikelompokkan Per Jenis Soal (Nomor Mengulang dari 1) */}
              <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
                {buildExamSectionGroups(soalList).map((sec) => {
                  const answeredInSec = sec.items.filter((item) => {
                    const st = jawabanState[item.id];
                    return st?.jawaban && st.jawaban.toString().trim().length > 0;
                  }).length;
                  const secHeaderClass =
                    sec.key === 'pg'
                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                      : sec.key === 'isian'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-purple-50 text-purple-800 border-purple-200';

                  return (
                    <div key={sec.key} className="space-y-2">
                      <div
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold ${secHeaderClass}`}
                      >
                        <span>
                          Bagian {sec.code}: {sec.label}
                        </span>
                        <span>
                          {answeredInSec}/{sec.count}
                        </span>
                      </div>

                      <div className="grid grid-cols-5 gap-2">
                        {sec.items.map((soal) => {
                          const state = jawabanState[soal.id];
                          const hasAnswer = state?.jawaban && state.jawaban.toString().trim().length > 0;
                          const isRagu = state?.isRagu;
                          const isCurrent = soal.globalIndex === currentIndex;

                          let bgClass = 'bg-gray-100 text-gray-700 border-gray-200'; // Belum Diisi (Abu-abu)
                          if (isRagu) {
                            bgClass = 'bg-amber-400 text-amber-950 font-bold border-amber-500';
                          } else if (hasAnswer) {
                            bgClass = 'bg-emerald-600 text-white font-bold border-emerald-700'; // Diisi (Hijau)
                          }

                          return (
                            <button
                              key={soal.id}
                              onClick={() => {
                                setCurrentIndex(soal.globalIndex);
                                setIsDrawerOpen(false);
                              }}
                              className={`h-10 rounded-xl border text-xs flex items-center justify-center transition cursor-pointer ${bgClass} ${
                                isCurrent ? 'ring-2 ring-offset-1 ring-primary' : ''
                              }`}
                            >
                              {soal.nomorDalamJenis}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Tombol Kumpulkan di dalam Drawer */}
            <button
              onClick={() => {
                setIsDrawerOpen(false);
                handleSubmitUjian(false);
              }}
              disabled={isSubmitting}
              className={`w-full py-3 font-bold text-xs rounded-xl shadow-md transition flex items-center justify-center gap-2 ${
                isTombolSelesaiAktif
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-200 hover:bg-slate-300 text-slate-600'
              }`}
            >
              {isTombolSelesaiAktif ? <Send size={15} /> : <Lock size={14} />}
              <span>
                {isTombolSelesaiAktif
                  ? 'Kumpulkan Ujian Sekarang'
                  : `Aktif ${batasMenitTombolSelesai} Menit Terakhir`}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
