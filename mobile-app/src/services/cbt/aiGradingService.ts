import { supabase } from '../../../services/supabaseClient';
import {
  fetchSchoolGeminiApiKey,
  getSavedGeminiApiKey,
  callGeminiWithSmartFallback,
} from '../cbtAiGenerator';

export interface ShortAnswerLocalResult {
  score: number;
  isCorrect: boolean;
  feedback: string;
  source: 'exact' | 'local_semantic';
  needsAI: boolean;
}

export interface BatchGradingInputItem {
  itemId: string;
  soalId?: string | number;
  jenisSoal: 'isian' | 'esai';
  questionText?: string;
  keyAnswer?: string;
  rubricText?: string;
  studentAnswer?: string;
  maxScore?: number;
}

export interface BatchGradingItemResult {
  score: number;
  isCorrect: boolean;
  feedback: string;
  gradedBy: 'exact' | 'ai_gemini' | 'ai_edge' | 'local_fallback';
}

export interface BatchGradingProgress {
  chunkIndex: number;
  totalChunks: number;
  processedUnique: number;
  totalUnique: number;
}

export interface BatchGradingOptions {
  timeoutMs?: number;
  subjectName?: string;
  requireAI?: boolean;
  onProgress?: (info: BatchGradingProgress) => void;
  onStatusNotice?: (notice: string) => void;
}

export interface BatchGradingResponse {
  resultsMap: Map<string, BatchGradingItemResult>;
  usedAI: boolean;
  aiCount: number;
  exactCount: number;
  fallbackCount: number;
  model: string | null;
  errorMessage: string | null;
}

const AI_GRADING_CHUNK_SIZE = 15;
const API_KEY_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedSchoolApiKey = '';
let cachedSchoolApiKeyAt = 0;

// Circuit-breaker & timeout cepat untuk Edge Function opsional 'cbt-ai-grading'
let edgeGradingSkipUntilMs = 0;
const EDGE_GRADING_TIMEOUT_MS = 3500;
const EDGE_GRADING_COOLDOWN_MS = 15 * 60 * 1000;

const INDONESIAN_FILLER_WORDS = new Set([
  'adalah', 'yaitu', 'yakni', 'merupakan', 'ialah', 'berupa', 'sebuah', 'suatu',
  'proses', 'peristiwa', 'kegiatan', 'terjadinya', 'tanggal', 'tgl', 'tahun', 'thn',
  'surat', 'surah', 'qs', 'kota', 'kabupaten', 'kab', 'provinsi', 'dki', 'daerah',
  'ir', 'dr', 'drs', 'dra', 'prof', 'kh', 'h', 'hj', 'presiden', 'bapak', 'pak',
  'ibu', 'bu', 'nabi', 'rasul', 'sultan', 'pangeran', 'jenderal', 'sang', 'si',
  'yang', 'di', 'ke', 'dari', 'pada', 'oleh', 'untuk', 'sebagai', 'bernama',
  'disebut', 'dinamakan', 'disebutkan', 'terletak', 'berada', 'berasal',
]);

function calculateLevenshteinDistance(a: string, b: string): number {
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

export function normalizeGradingText(text: any): string {
  if (text === null || text === undefined) return '';
  return String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/(\d)([a-zA-Z%°²³]+)/g, '$1 $2')
    .replace(/[.,!?;:'"()[\]{}«»“”‘’`_~*#@\\]/g, ' ')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitKeyAlternatives(keyAnswer: string): string[] {
  const raw = String(keyAnswer || '').trim();
  if (!raw) return [];

  const protectedStr = raw
    .replace(/(\d),(\d)/g, '$1__DEC__$2')
    .replace(/(\d)\s*\/\s*(\d)/g, '$1__FRAC__$2');

  return protectedStr
    .split(/[;|,/]/)
    .map((part) =>
      part
        .replace(/__DEC__/g, ',')
        .replace(/__FRAC__/g, '/')
        .trim()
    )
    .filter(Boolean);
}

function tryParsePureNumeric(rawText: string): { value: number; isPercent: boolean } | null {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^=\s*/, '');
  if (!cleaned) return null;

  const pctMatch = cleaned.match(/^([+-]?\d+(?:[.,]\d+)?)\s*%$/);
  if (pctMatch) {
    const val = parseFloat(pctMatch[1].replace(',', '.'));
    if (!Number.isNaN(val)) return { value: val / 100, isPercent: true };
  }

  const mixedFrac = cleaned.match(/^([+-]?\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixedFrac) {
    const whole = parseFloat(mixedFrac[1]);
    const num = parseFloat(mixedFrac[2]);
    const den = parseFloat(mixedFrac[3]);
    if (den !== 0) {
      const sign = whole < 0 ? -1 : 1;
      return { value: sign * (Math.abs(whole) + num / den), isPercent: false };
    }
  }

  const fracMatch = cleaned.match(/^([+-]?\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)$/);
  if (fracMatch) {
    const num = parseFloat(fracMatch[1].replace(',', '.'));
    const den = parseFloat(fracMatch[2].replace(',', '.'));
    if (!Number.isNaN(num) && !Number.isNaN(den) && den !== 0) {
      return { value: num / den, isPercent: false };
    }
  }

  if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    const val = parseFloat(cleaned.replace(/\./g, ''));
    if (!Number.isNaN(val)) return { value: val, isPercent: false };
  }

  if (/^[+-]?\d+(?:[.,]\d+)?$/.test(cleaned)) {
    const val = parseFloat(cleaned.replace(',', '.'));
    if (!Number.isNaN(val)) return { value: val, isPercent: false };
  }

  return null;
}

function areNumericEquivalent(rawUser: string, rawKey: string): boolean | null {
  const numUser = tryParsePureNumeric(rawUser);
  const numKey = tryParsePureNumeric(rawKey);
  if (!numUser || !numKey) return null;
  const diff = Math.abs(numUser.value - numKey.value);
  const tol = Math.max(1e-6, Math.abs(numKey.value) * 1e-6);
  return diff <= tol;
}

function extractNumbersSignature(text: string): number[] {
  const matches = String(text || '').match(/-?\d+(?:[.,]\d+)?/g) || [];
  return matches.map((m) => parseFloat(m.replace(',', '.'))).filter((n) => !Number.isNaN(n));
}

function hasConflictingNumbers(a: string, b: string): boolean {
  const numsA = extractNumbersSignature(a);
  const numsB = extractNumbersSignature(b);
  if (numsA.length === 0 && numsB.length === 0) return false;
  if (numsA.length !== numsB.length) return true;
  for (let i = 0; i < numsA.length; i++) {
    if (Math.abs(numsA[i] - numsB[i]) > 1e-6) return true;
  }
  return false;
}

function stripIndonesianFillers(normText: string): string {
  const tokens = normText.split(' ').filter(Boolean);
  const core = tokens.filter((t) => !INDONESIAN_FILLER_WORDS.has(t));
  return core.length > 0 ? core.join(' ') : normText;
}

export function roundGradingScore(rawScore: number, maxScore = 1): number {
  const max = Math.max(0, Number(maxScore) || 0);
  const clamped = Math.min(max, Math.max(0, Number(rawScore) || 0));
  if (max === 0) return 0;
  if (max < 1) {
    return parseFloat(clamped.toFixed(2));
  }
  return parseFloat((Math.round(clamped * 2) / 2).toFixed(2));
}

/**
 * Evaluasi Isian Singkat secara deterministik + fallback semantik lokal (sinkron 100% dengan Web-App)
 */
export function evaluateShortAnswer(
  userAnswer: string,
  keyAnswer: string,
  maxScore = 100
): ShortAnswerLocalResult {
  const rawUser = String(userAnswer || '').trim();
  const rawKey = String(keyAnswer || '').trim();
  const normUser = normalizeGradingText(rawUser);
  const normKey = normalizeGradingText(rawKey);
  const bobot = Math.max(0, Number(maxScore) || 0);

  if (!normUser) {
    return {
      score: 0,
      isCorrect: false,
      feedback: 'Siswa tidak memberikan jawaban.',
      source: 'exact',
      needsAI: false,
    };
  }

  if (!normKey) {
    return {
      score: 0,
      isCorrect: false,
      feedback: 'Kunci jawaban belum tersedia untuk soal ini.',
      source: 'local_semantic',
      needsAI: true,
    };
  }

  const keyAlternatives = splitKeyAlternatives(rawKey);
  const normKeyAlternatives = Array.from(
    new Set([normKey, ...keyAlternatives.map((k) => normalizeGradingText(k)).filter(Boolean)])
  );

  // 1. Cocok Eksak
  if (normKeyAlternatives.includes(normUser)) {
    return {
      score: roundGradingScore(bobot, bobot),
      isCorrect: true,
      feedback: 'Tepat sesuai kunci jawaban resmi.',
      source: 'exact',
      needsAI: false,
    };
  }

  // 2. Cocok tanpa spasi (mis. "25cm" vs "25 cm", "ibukota" vs "ibu kota")
  const compactUser = normUser.replace(/\s+/g, '');
  if (normKeyAlternatives.some((k) => k.replace(/\s+/g, '') === compactUser && compactUser.length >= 2)) {
    return {
      score: roundGradingScore(bobot, bobot),
      isCorrect: true,
      feedback: 'Tepat sesuai kunci jawaban resmi (perbedaan spasi/format penulisan).',
      source: 'exact',
      needsAI: false,
    };
  }

  // 3. Ekuivalensi Numerik Murni (mis. "0,5" === "0.5" === "1/2" === "50%")
  for (const altKey of [rawKey, ...keyAlternatives]) {
    const numEq = areNumericEquivalent(rawUser, altKey);
    if (numEq === true) {
      return {
        score: roundGradingScore(bobot, bobot),
        isCorrect: true,
        feedback: 'Nilai numerik tepat dan ekuivalen dengan kunci jawaban resmi.',
        source: 'exact',
        needsAI: false,
      };
    }
  }

  // 4. Fallback lokal: Inti konsep sama setelah mengabaikan kata pengantar/gelar
  const coreUser = stripIndonesianFillers(normUser);
  const coreKeyAlternatives = normKeyAlternatives.map((k) => stripIndonesianFillers(k)).filter(Boolean);

  if (coreUser && coreKeyAlternatives.includes(coreUser) && !hasConflictingNumbers(rawUser, rawKey)) {
    return {
      score: roundGradingScore(bobot, bobot),
      isCorrect: true,
      feedback: 'Inti jawaban sesuai dengan kunci resmi (koreksi otomatis lokal).',
      source: 'local_semantic',
      needsAI: true,
    };
  }

  // 5. Fallback lokal: Cegah typo-matching untuk angka murni yang berbeda
  const bothPureNumbers =
    tryParsePureNumeric(rawUser) !== null &&
    keyAlternatives.every((k) => tryParsePureNumeric(k) !== null);
  if (bothPureNumbers) {
    return {
      score: 0,
      isCorrect: false,
      feedback: 'Nilai angka berbeda dari kunci jawaban resmi.',
      source: 'local_semantic',
      needsAI: true,
    };
  }

  // 6. Fallback lokal: Toleransi salah ketik ringan (ketat) & kecocokan kata kunci multi-kata
  // Ketat agar nama/istilah berbeda yang hurufnya mirip (mis. "Soeharto" vs "Soekarno") TIDAK dianggap benar.
  const candidateTargets = Array.from(new Set([...normKeyAlternatives, ...coreKeyAlternatives])).filter(
    (t) => t.length >= 6 && !hasConflictingNumbers(rawUser, t)
  );

  let bestSimilarity = 0;
  let bestDistance = Infinity;
  let bestTargetLen = 0;
  for (const target of candidateTargets) {
    for (const cand of [normUser, coreUser || normUser]) {
      const dist = calculateLevenshteinDistance(cand, target);
      const maxLen = Math.max(cand.length, target.length);
      const sim = 1 - dist / maxLen;
      if (sim > bestSimilarity) {
        bestSimilarity = sim;
        bestDistance = dist;
        bestTargetLen = maxLen;
      }
    }
  }

  if ((bestDistance <= 1 && bestTargetLen >= 6) || bestSimilarity >= 0.88) {
    return {
      score: roundGradingScore(bobot, bobot),
      isCorrect: true,
      feedback: 'Jawaban dinilai benar dengan toleransi salah ketik ringan (koreksi otomatis lokal).',
      source: 'local_semantic',
      needsAI: true,
    };
  }

  const userTokens = new Set((coreUser || normUser).split(' ').filter((w) => w.length >= 3));
  for (const target of coreKeyAlternatives) {
    if (hasConflictingNumbers(rawUser, target)) continue;
    const keyTokens = target.split(' ').filter((w) => w.length >= 3);
    if (keyTokens.length >= 2) {
      const matched = keyTokens.filter((kt) => userTokens.has(kt)).length;
      const coverage = matched / keyTokens.length;
      if (matched >= 2 && coverage >= 0.65) {
        const partialScore = roundGradingScore(bobot * 0.75, bobot);
        return {
          score: partialScore,
          isCorrect: partialScore >= bobot * 0.6,
          feedback: 'Sebagian besar unsur kunci jawaban sudah tepat (koreksi otomatis lokal).',
          source: 'local_semantic',
          needsAI: true,
        };
      }
    }
  }

  return {
    score: 0,
    isCorrect: false,
    feedback: 'Belum sesuai dengan kunci jawaban resmi (koreksi otomatis lokal).',
    source: 'local_semantic',
    needsAI: true,
  };
}

export function evaluateEssayLocalFallback({
  rubricText = '',
  studentAnswer = '',
  maxScore = 100,
}: {
  rubricText?: string;
  studentAnswer?: string;
  maxScore?: number;
}): { score: number; isCorrect: boolean; feedback: string; source: 'exact' | 'local_semantic' } {
  const bobot = Math.max(0, Number(maxScore) || 0);
  if (!studentAnswer || String(studentAnswer).trim().length === 0) {
    return {
      score: 0,
      isCorrect: false,
      feedback: 'Siswa tidak memberikan jawaban pada soal esai ini.',
      source: 'exact',
    };
  }

  const normAnswer = normalizeGradingText(studentAnswer);
  const rubricKeywords = normalizeGradingText(rubricText)
    .split(' ')
    .filter((w) => w.length > 3 && !INDONESIAN_FILLER_WORDS.has(w));

  let matchedKeywords = 0;
  rubricKeywords.forEach((kw) => {
    if (normAnswer.includes(kw)) {
      matchedKeywords++;
    }
  });

  const keywordCoverage = rubricKeywords.length > 0 ? matchedKeywords / rubricKeywords.length : 0.5;
  const wordCount = String(studentAnswer).trim().split(/\s+/).length;

  let calculatedScore = 0;
  let feedback = '';

  if (keywordCoverage >= 0.7 && wordCount >= 15) {
    calculatedScore = roundGradingScore(bobot * 0.95, bobot);
    feedback = 'Penjelasan komprehensif dan mencakup konsep kunci rubrik (koreksi otomatis lokal).';
  } else if (keywordCoverage >= 0.4 && wordCount >= 8) {
    calculatedScore = roundGradingScore(bobot * 0.75, bobot);
    feedback = 'Konsep dasar terjawab dengan baik, sebagian rincian belum lengkap (koreksi otomatis lokal).';
  } else if (wordCount >= 4 && keywordCoverage >= 0.2) {
    calculatedScore = roundGradingScore(bobot * 0.45, bobot);
    feedback = 'Jawaban cukup relevan namun argumen inti belum terelaborasi lengkap (koreksi otomatis lokal).';
  } else {
    calculatedScore = roundGradingScore(bobot * 0.15, bobot);
    feedback = 'Jawaban terlalu singkat atau belum menyentuh konsep utama rubrik (koreksi otomatis lokal).';
  }

  return {
    score: calculatedScore,
    isCorrect: calculatedScore >= bobot * 0.6,
    feedback,
    source: 'local_semantic',
  };
}

async function resolveSchoolGeminiApiKey(): Promise<string> {
  if (cachedSchoolApiKey && Date.now() - cachedSchoolApiKeyAt < API_KEY_CACHE_TTL_MS) {
    return cachedSchoolApiKey;
  }
  const localKey = await getSavedGeminiApiKey();
  if (localKey) {
    cachedSchoolApiKey = localKey;
    cachedSchoolApiKeyAt = Date.now();
    return localKey;
  }
  try {
    const dbKey = await fetchSchoolGeminiApiKey();
    if (dbKey) {
      cachedSchoolApiKey = dbKey;
      cachedSchoolApiKeyAt = Date.now();
      return dbKey;
    }
  } catch (_e) {
    // ignore
  }
  return '';
}

function cleanPlainTextForPrompt(text: any, maxLen = 700): string {
  const cleaned = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen)}...`;
}

function extractGradingJsonArray(rawText: string): any[] | null {
  if (!rawText || typeof rawText !== 'string') return null;
  let text = rawText.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    text = fenced[1].trim();
  }

  const tryParse = (candidate: string): any[] | null => {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === 'object') {
        const list = parsed.results || parsed.grades || parsed.evaluations || parsed.data || parsed.items;
        if (Array.isArray(list)) return list;
      }
    } catch (_e) {}
    return null;
  };

  let arr = tryParse(text);
  if (arr) return arr;

  const firstBracket = text.indexOf('[');
  const lastBracket = text.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    arr = tryParse(text.slice(firstBracket, lastBracket + 1));
    if (arr) return arr;
  }
  return null;
}

function buildBatchGradingPrompt(chunkItems: BatchGradingInputItem[], subjectName = ''): string {
  const payload = chunkItems.map((it) => ({
    id: String(it.itemId),
    tipe: it.jenisSoal === 'isian' ? 'jawaban_singkat' : 'esai',
    pertanyaan: cleanPlainTextForPrompt(it.questionText, 500),
    kunci_resmi: cleanPlainTextForPrompt(
      it.jenisSoal === 'isian' ? it.keyAnswer : it.rubricText || it.keyAnswer,
      500
    ),
    jawaban_siswa: cleanPlainTextForPrompt(it.studentAnswer, 700),
    bobot_maksimal: Number(it.maxScore) || 1,
  }));

  const mapelInfo = subjectName ? `Mata Pelajaran: ${subjectName}.\n` : '';

  return `Anda adalah guru SMP profesional di Indonesia yang mengoreksi lembar ujian CBT secara adil, objektif, dan memahami makna jawaban siswa.
${mapelInfo}
ATURAN PENILAIAN WAJIB:
1. Untuk tipe "jawaban_singkat":
   - Fokus pada KESAMAAN MAKNA/MAKSUD jawaban siswa terhadap "kunci_resmi" dan konteks "pertanyaan", BUKAN sekadar kesamaan huruf persis.
   - BERI SKOR PENUH (= bobot_maksimal, is_correct = true) jika maksudnya benar dan setara dengan kunci resmi, meskipun penulisan berbeda:
     * Sinonim / nama lain / istilah setara (contoh: "zat hijau daun" = "klorofil", "Bung Karno" = "Ir. Soekarno" = "Soekarno", "ibu kota RI" = "Jakarta" jika relevan dengan soal).
     * Ada tambahan kata pengantar, gelar, atau imbuhan wajar (contoh: "proses fotosintesis" = "fotosintesis", "DKI Jakarta" = "Jakarta", "Surah Al-Baqarah" = "Al-Baqarah", "tanggal 17 Agustus 1945" = "17 Agustus 1945").
     * Format tanggal, angka, pecahan, desimal, atau satuan yang ekuivalen (contoh: "17-08-1945" = "17 Agustus 1945", "0,5" = "1/2", "25cm" = "25 cm", "dua puluh lima" = "25").
     * Salah ketik (typo) ringan yang jelas maksudnya sama dan tidak berubah menjadi istilah/konsep lain (contoh: "potosintesis" = "fotosintesis").
   - BERI SKOR PARSIAL (sekitar 50%–75% bobot_maksimal) hanya jika jawaban siswa baru menyebutkan sebagian unsur kunci namun arahnya benar.
   - BERI SKOR 0 (is_correct = false) jika berbeda makna, salah konsep, salah angka/tahun, atau menyebut tokoh/istilah berbeda meski hurufnya mirip (contoh: "Soeharto" != "Soekarno", "meiosis" != "mitosis", "1946" != "1945", "negatif" != "positif").
2. Untuk tipe "esai":
   - Nilai secara proporsional dari 0 hingga bobot_maksimal berdasarkan ketepatan konsep, kelengkapan argumen, dan kesesuaian terhadap kunci_resmi/rubrik guru.
   - Tetapkan is_correct = true jika score >= 0.6 * bobot_maksimal, selain itu false.
3. Berikan "feedback" berupa alasan koreksi singkat dan jelas (1 kalimat Bahasa Indonesia formal, maks 160 karakter).

KEMBALIKAN HANYA JSON ARRAY VALID (tanpa teks tambahan di luar JSON) dengan format persis:
[
  { "id": "<id item>", "score": <angka 0 s.d. bobot_maksimal>, "is_correct": <true|false>, "feedback": "<alasan singkat>" }
]

DATA JAWABAN YANG HARUS DIKOREKSI:
${JSON.stringify(payload)}`;
}

async function tryOptionalEdgeEssayGrading(rep: {
  questionText?: string;
  rubricText?: string;
  keyAnswer?: string;
  studentAnswer?: string;
  maxScore: number;
}): Promise<{ score: number; feedback?: string } | null> {
  if (Date.now() < edgeGradingSkipUntilMs) return null;
  try {
    const invokePromise = supabase.functions.invoke('cbt-ai-grading', {
      body: {
        question: rep.questionText,
        rubric: rep.rubricText || rep.keyAnswer,
        answer: rep.studentAnswer,
        maxScore: rep.maxScore,
      },
    });
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('edge_grading_timeout')), EDGE_GRADING_TIMEOUT_MS)
    );

    const { data: edgeData, error: edgeErr } = await Promise.race([invokePromise, timeoutPromise]);
    if (!edgeErr && edgeData && typeof edgeData.score === 'number') {
      return edgeData;
    }
    edgeGradingSkipUntilMs = Date.now() + EDGE_GRADING_COOLDOWN_MS;
  } catch (_err) {
    edgeGradingSkipUntilMs = Date.now() + EDGE_GRADING_COOLDOWN_MS;
  }
  return null;
}

/**
 * Evaluasi batch seluruh jawaban Jawaban Singkat ('isian') dan Esai ('esai') menggunakan AI Semantik (Gemini).
 * Sinkron 100% dengan Web-App.
 */
export async function evaluateAnswersBatchWithAI(
  items: BatchGradingInputItem[] = [],
  options: BatchGradingOptions = {}
): Promise<BatchGradingResponse> {
  const {
    timeoutMs = 15000,
    subjectName = '',
    requireAI = false,
    onProgress,
    onStatusNotice,
  } = options;

  const resultsMap = new Map<string, BatchGradingItemResult>();
  let aiCount = 0;
  let exactCount = 0;
  let fallbackCount = 0;
  let usedModel: string | null = null;
  let aiErrorMessage: string | null = null;

  if (!Array.isArray(items) || items.length === 0) {
    return {
      resultsMap,
      usedAI: false,
      aiCount: 0,
      exactCount: 0,
      fallbackCount: 0,
      model: null,
      errorMessage: null,
    };
  }

  const dedupeGroups = new Map<
    string,
    {
      representative: Required<Pick<BatchGradingInputItem, 'itemId' | 'jenisSoal' | 'maxScore' | 'studentAnswer' | 'keyAnswer' | 'rubricText'>> &
        BatchGradingInputItem;
      members: string[];
    }
  >();

  for (const rawItem of items) {
    const itemId = String(rawItem.itemId);
    const jenisSoal: 'isian' | 'esai' = rawItem.jenisSoal === 'isian' ? 'isian' : 'esai';
    const maxScore = Math.max(0, Number(rawItem.maxScore) || 1);
    const studentAnswer = String(rawItem.studentAnswer || '').trim();
    const keyAnswer = String(rawItem.keyAnswer || '').trim();
    const rubricText = String(rawItem.rubricText || '').trim();

    if (!studentAnswer) {
      resultsMap.set(itemId, {
        score: 0,
        isCorrect: false,
        feedback:
          jenisSoal === 'isian'
            ? 'Siswa tidak memberikan jawaban.'
            : 'Siswa tidak memberikan jawaban pada soal esai ini.',
        gradedBy: 'exact',
      });
      exactCount++;
      continue;
    }

    if (jenisSoal === 'isian') {
      const preCheck = evaluateShortAnswer(studentAnswer, keyAnswer, maxScore);
      if (!preCheck.needsAI) {
        resultsMap.set(itemId, {
          score: preCheck.score,
          isCorrect: preCheck.isCorrect,
          feedback: preCheck.feedback,
          gradedBy: 'exact',
        });
        exactCount++;
        continue;
      }
    }

    const dedupeKey = [
      jenisSoal,
      rawItem.soalId ? `soal:${rawItem.soalId}` : normalizeGradingText(rawItem.questionText || ''),
      normalizeGradingText(jenisSoal === 'isian' ? keyAnswer : rubricText || keyAnswer),
      normalizeGradingText(studentAnswer),
      maxScore,
    ].join('||');

    if (!dedupeGroups.has(dedupeKey)) {
      dedupeGroups.set(dedupeKey, {
        representative: {
          ...rawItem,
          itemId,
          jenisSoal,
          maxScore,
          studentAnswer,
          keyAnswer,
          rubricText,
        },
        members: [itemId],
      });
    } else {
      dedupeGroups.get(dedupeKey)!.members.push(itemId);
    }
  }

  const uniquePendingGroups = Array.from(dedupeGroups.values());

  if (uniquePendingGroups.length === 0) {
    return {
      resultsMap,
      usedAI: false,
      aiCount: 0,
      exactCount,
      fallbackCount: 0,
      model: null,
      errorMessage: null,
    };
  }

  const apiKey = await resolveSchoolGeminiApiKey();

  if (apiKey) {
    const totalChunks = Math.ceil(uniquePendingGroups.length / AI_GRADING_CHUNK_SIZE);

    for (let cIdx = 0; cIdx < totalChunks; cIdx++) {
      const sliceGroups = uniquePendingGroups.slice(
        cIdx * AI_GRADING_CHUNK_SIZE,
        (cIdx + 1) * AI_GRADING_CHUNK_SIZE
      );
      const chunkItems = sliceGroups.map((g) => g.representative);

      onProgress?.({
        chunkIndex: cIdx + 1,
        totalChunks,
        processedUnique: cIdx * AI_GRADING_CHUNK_SIZE,
        totalUnique: uniquePendingGroups.length,
      });

      try {
        const promptText = buildBatchGradingPrompt(chunkItems, subjectName);
        const { result: aiRows, model } = await callGeminiWithSmartFallback<any[]>({
          apiKey,
          timeoutMs,
          onStatusNotice,
          body: {
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          },
          validateAndExtract: (textContent) => {
            const arr = extractGradingJsonArray(textContent);
            return arr && arr.length > 0 ? arr : null;
          },
        });

        usedModel = model;
        const aiRowById = new Map<string, any>();
        aiRows.forEach((row) => {
          if (row && row.id !== undefined && row.id !== null) {
            aiRowById.set(String(row.id), row);
          }
        });

        sliceGroups.forEach((group, localIdx) => {
          const rep = group.representative;
          const aiRow = aiRowById.get(String(rep.itemId)) || aiRows[localIdx];
          if (aiRow && typeof aiRow.score === 'number' && !Number.isNaN(aiRow.score)) {
            const finalScore = roundGradingScore(aiRow.score, rep.maxScore);
            const finalCorrect =
              typeof aiRow.is_correct === 'boolean'
                ? aiRow.is_correct && finalScore >= rep.maxScore * 0.5
                : finalScore >= rep.maxScore * 0.6;
            const cleanFb =
              typeof aiRow.feedback === 'string' && aiRow.feedback.trim()
                ? aiRow.feedback.trim()
                : finalCorrect
                ? 'Jawaban dinilai tepat secara makna oleh AI berdasarkan kunci resmi.'
                : 'Jawaban dinilai belum sesuai makna kunci resmi oleh AI.';

            group.members.forEach((memberId) => {
              resultsMap.set(memberId, {
                score: finalScore,
                isCorrect: finalCorrect,
                feedback: cleanFb,
                gradedBy: 'ai_gemini',
              });
              aiCount++;
            });
          }
        });

        if (cIdx < totalChunks - 1) {
          await new Promise((r) => setTimeout(r, 350));
        }
      } catch (err: any) {
        aiErrorMessage = err?.message || 'Gagal menghubungi Google Gemini AI.';
        console.warn('Koreksi AI Gemini batch gagal, menggunakan fallback lokal:', aiErrorMessage);
        if (requireAI) {
          break;
        }
      }
    }
  } else {
    aiErrorMessage = 'Google Gemini API Key sekolah belum diatur di menu Identitas Lembaga.';
  }

  for (const group of uniquePendingGroups) {
    const rep = group.representative;
    const unresolvedMembers = group.members.filter((mId) => !resultsMap.has(mId));
    if (unresolvedMembers.length === 0) continue;

    let fallbackRes: BatchGradingItemResult;
    if (rep.jenisSoal === 'isian') {
      const localEval = evaluateShortAnswer(rep.studentAnswer, rep.keyAnswer, rep.maxScore);
      fallbackRes = {
        score: localEval.score,
        isCorrect: localEval.isCorrect,
        feedback: localEval.feedback,
        gradedBy: 'local_fallback',
      };
    } else {
      const edgeRes = await tryOptionalEdgeEssayGrading(rep);
      if (edgeRes) {
        const finalScore = roundGradingScore(edgeRes.score, rep.maxScore);
        fallbackRes = {
          score: finalScore,
          isCorrect: finalScore >= rep.maxScore * 0.6,
          feedback: edgeRes.feedback || 'Dievaluasi oleh AI Edge Function.',
          gradedBy: 'ai_edge',
        };
      } else {
        const localEval = evaluateEssayLocalFallback({
          rubricText: rep.rubricText || rep.keyAnswer,
          studentAnswer: rep.studentAnswer,
          maxScore: rep.maxScore,
        });
        fallbackRes = {
          score: localEval.score,
          isCorrect: localEval.isCorrect,
          feedback: localEval.feedback,
          gradedBy: 'local_fallback',
        };
      }
    }

    unresolvedMembers.forEach((memberId) => {
      resultsMap.set(memberId, fallbackRes);
      if (fallbackRes.gradedBy === 'ai_edge') {
        aiCount++;
      } else {
        fallbackCount++;
      }
    });
  }

  return {
    resultsMap,
    usedAI: aiCount > 0,
    aiCount,
    exactCount,
    fallbackCount,
    model: usedModel,
    errorMessage: aiCount === 0 ? aiErrorMessage : null,
  };
}

export async function evaluateShortAnswerWithAI({
  questionText = '',
  keyAnswer = '',
  studentAnswer = '',
  maxScore = 100,
  subjectName = '',
  timeoutMs = 12000,
}: {
  questionText?: string;
  keyAnswer?: string;
  studentAnswer?: string;
  maxScore?: number;
  subjectName?: string;
  timeoutMs?: number;
}): Promise<BatchGradingItemResult> {
  const preCheck = evaluateShortAnswer(studentAnswer, keyAnswer, maxScore);
  if (!preCheck.needsAI) {
    return {
      score: preCheck.score,
      isCorrect: preCheck.isCorrect,
      feedback: preCheck.feedback,
      gradedBy: 'exact',
    };
  }

  const batch = await evaluateAnswersBatchWithAI(
    [
      {
        itemId: 'single_isian',
        jenisSoal: 'isian',
        questionText,
        keyAnswer,
        studentAnswer,
        maxScore,
      },
    ],
    { timeoutMs, subjectName }
  );

  return (
    batch.resultsMap.get('single_isian') || {
      score: preCheck.score,
      isCorrect: preCheck.isCorrect,
      feedback: preCheck.feedback,
      gradedBy: 'local_fallback',
    }
  );
}

export async function evaluateEssayWithAI({
  questionText = '',
  rubricText = '',
  studentAnswer = '',
  maxScore = 100,
  subjectName = '',
  timeoutMs = 12000,
}: {
  questionText: string;
  rubricText: string;
  studentAnswer: string;
  maxScore?: number;
  subjectName?: string;
  timeoutMs?: number;
}): Promise<{ score: number; isCorrect: boolean; feedback: string }> {
  if (!studentAnswer || String(studentAnswer).trim().length === 0) {
    return {
      score: 0,
      isCorrect: false,
      feedback: 'Siswa tidak memberikan jawaban pada soal esai ini.',
    };
  }

  const batch = await evaluateAnswersBatchWithAI(
    [
      {
        itemId: 'single_esai',
        jenisSoal: 'esai',
        questionText,
        rubricText,
        studentAnswer,
        maxScore,
      },
    ],
    { timeoutMs, subjectName }
  );

  const res = batch.resultsMap.get('single_esai');
  if (res) {
    return {
      score: res.score,
      isCorrect: res.isCorrect,
      feedback: res.feedback,
    };
  }

  const fallback = evaluateEssayLocalFallback({ rubricText, studentAnswer, maxScore });
  return {
    score: fallback.score,
    isCorrect: fallback.isCorrect,
    feedback: fallback.feedback,
  };
}
