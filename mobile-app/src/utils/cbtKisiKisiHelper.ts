/**
 * Helper terpusat untuk fitur Kisi-Kisi Ujian CBT (Mobile-App & Web-App 100% sinkron).
 *
 * Penyimpanan zero-migration:
 * - Memanfaatkan kolom `deskripsi` (TEXT) pada tabel `cbt_bank_soal` dalam format JSON envelope
 *   `{ __v: 1, __type: 'cbt_bank_meta', catatan: string, kisi_kisi: KisiKisiData | null }`.
 * - 100% kompatibel mundur dengan deskripsi teks biasa lama.
 * - Keamanan anti-bocor: Portal Siswa HANYA membaca `cbt_bank_soal` (tidak pernah query `cbt_soal`).
 */

import {
  getSavedGeminiApiKey,
  fetchSchoolGeminiApiKey,
  callGeminiWithSmartFallback,
} from '../services/cbtAiGenerator';

export const CBT_BANK_META_TYPE = 'cbt_bank_meta';

export type DifficultyLevel = 'Mudah' | 'Menengah' | 'Susah';

export interface SoalDifficultyMeta {
  mode: 'mudah' | 'menengah' | 'susah' | 'kombinasi' | 'campuran' | string;
  allowed_levels: DifficultyLevel[];
  counts: {
    Mudah: number;
    Menengah: number;
    Susah: number;
  };
  last_label: string;
}

export interface KisiKisiItem {
  id: string;
  materi: string;
  indikator: string;
  bentuk_soal: string;
  level_kognitif: DifficultyLevel;
  jumlah_soal: number;
}

export interface KisiKisiKomposisi {
  pg: number;
  isian: number;
  esai: number;
  total: number;
}

export interface KisiKisiData {
  status: 'draft' | 'published';
  published_at: string | null;
  updated_at: string;
  source_soal_count: number;
  source_engine: 'gemini' | 'pollinations' | 'local' | 'manual' | string;
  komposisi: KisiKisiKomposisi;
  ringkasan: string;
  tips_belajar: string[];
  items: KisiKisiItem[];
}

export interface PublishedKisiKisiEntry {
  bankId: number;
  kodeBank: string;
  judul: string;
  mapelId: number;
  namaMapel: string;
  namaGuru: string;
  tingkatKelas: string;
  jenisUjian: string;
  tahunPelajaran: string;
  semester: string;
  totalSoal: number;
  catatanPaket: string;
  kisiKisi: KisiKisiData;
  jadwal: any | null;
  publishedAt: string;
}

const STOP_WORDS_ID = new Set([
  'yang', 'dan', 'atau', 'dari', 'pada', 'dengan', 'untuk', 'dalam', 'adalah', 'ialah',
  'merupakan', 'sebagai', 'oleh', 'akan', 'dapat', 'bisa', 'harus', 'tidak', 'bukan',
  'juga', 'serta', 'karena', 'jika', 'apabila', 'maka', 'agar', 'supaya', 'bahwa',
  'berikut', 'dibawah', 'bawah', 'diatas', 'atas', 'ini', 'itu', 'tersebut', 'yaitu',
  'yakni', 'antara', 'lain', 'seperti', 'contoh', 'perhatikan', 'bacalah', 'simaklah',
  'tentukan', 'sebutkan', 'jelaskan', 'tuliskan', 'hitunglah', 'carilah', 'manakah',
  'apakah', 'mengapa', 'bagaimana', 'siapakah', 'kapankah', 'dimanakah', 'berapa',
  'kecuali', 'benar', 'salah', 'tepat', 'sesuai', 'paling', 'utama', 'pertama', 'kedua',
  'ketiga', 'satu', 'dua', 'tiga', 'empat', 'lima', 'soal', 'pertanyaan', 'jawaban',
  'pernyataan', 'gambar', 'tabel', 'teks', 'kalimat', 'paragraf', 'bacaan', 'cerita',
  'anda', 'kamu', 'kita', 'mereka', 'siswa', 'peserta', 'didik', 'guru', 'saat', 'ketika',
  'ingin', 'memiliki', 'mempunyai', 'menggunakan', 'digunakan', 'disebut', 'dinamakan',
  'termasuk', 'berdasarkan', 'pengertian', 'arti', 'makna', 'fungsi', 'tujuan', 'cara',
  'langkah', 'hasil', 'nilai', 'bentuk', 'jenis', 'macam', 'bagian', 'unsur', 'ciri',
]);

export function normalizeDifficultyLevel(raw: any): DifficultyLevel {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'mudah' || s === 'lots' || s.startsWith('mudah') || s.startsWith('lots')) return 'Mudah';
  if (s === 'susah' || s === 'sulit' || s === 'hots' || s.startsWith('susah') || s.startsWith('sulit') || s.startsWith('hots')) return 'Susah';
  if (s === 'menengah' || s === 'sedang' || s === 'mots' || s.startsWith('menengah') || s.startsWith('sedang') || s.startsWith('mots')) return 'Menengah';
  return 'Menengah';
}

const ALL_DIFFICULTY_LEVELS: DifficultyLevel[] = ['Mudah', 'Menengah', 'Susah'];

export function parseCognitiveLevelSetting(rawCognitiveLevel = ''): {
  mode: string;
  levels: DifficultyLevel[];
} {
  const s = String(rawCognitiveLevel || '').trim().toLowerCase();
  if (!s || s.includes('campuran') || s.includes('proporsional')) {
    return { mode: 'campuran', levels: ['Mudah', 'Menengah', 'Susah'] };
  }
  const levels: DifficultyLevel[] = [];
  if (s.includes('mudah') || s.includes('lots')) levels.push('Mudah');
  if (s.includes('menengah') || s.includes('sedang') || s.includes('mots')) levels.push('Menengah');
  if (s.includes('susah') || s.includes('sulit') || s.includes('hots')) levels.push('Susah');

  if (levels.length === 1) {
    return { mode: levels[0].toLowerCase(), levels };
  }
  if (levels.length === 2) {
    return { mode: 'kombinasi', levels };
  }
  return { mode: 'campuran', levels: ['Mudah', 'Menengah', 'Susah'] };
}

export function normalizeSoalDifficultyMeta(raw: any): SoalDifficultyMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const countsRaw = raw.counts && typeof raw.counts === 'object' ? raw.counts : {};
  const counts = {
    Mudah: Math.max(0, Number(countsRaw.Mudah ?? countsRaw.mudah) || 0),
    Menengah: Math.max(0, Number(countsRaw.Menengah ?? countsRaw.menengah) || 0),
    Susah: Math.max(0, Number(countsRaw.Susah ?? countsRaw.susah) || 0),
  };

  let allowedLevels: DifficultyLevel[] = Array.isArray(raw.allowed_levels)
    ? Array.from(new Set(raw.allowed_levels.map((lv: any) => normalizeDifficultyLevel(lv))))
    : [];

  if (allowedLevels.length === 0) {
    const fromCounts = ALL_DIFFICULTY_LEVELS.filter((lv) => counts[lv] > 0);
    if (fromCounts.length > 0) {
      allowedLevels = fromCounts;
    } else if (raw.mode || raw.last_label) {
      allowedLevels = parseCognitiveLevelSetting(raw.mode || raw.last_label).levels;
    }
  }

  allowedLevels = ALL_DIFFICULTY_LEVELS.filter((lv) => allowedLevels.includes(lv));
  if (allowedLevels.length === 0) return null;

  const mode =
    allowedLevels.length === 1
      ? allowedLevels[0].toLowerCase()
      : allowedLevels.length === 3
      ? 'campuran'
      : 'kombinasi';

  return {
    mode,
    allowed_levels: allowedLevels,
    counts,
    last_label: String(raw.last_label || '').trim(),
  };
}

export function createSoalDifficultyMetaFromChoice(
  choiceKey = 'campuran',
  totalSoal = 0
): SoalDifficultyMeta | null {
  const parsed = parseCognitiveLevelSetting(choiceKey);
  const total = Math.max(0, Number(totalSoal) || 0);
  const counts = { Mudah: 0, Menengah: 0, Susah: 0 };

  if (parsed.levels.length === 1) {
    counts[parsed.levels[0]] = total;
  } else if (total > 0) {
    const mudah = Math.round(total * 0.3);
    const susah = Math.round(total * 0.25);
    const menengah = Math.max(0, total - mudah - susah);
    counts.Mudah = mudah;
    counts.Menengah = menengah;
    counts.Susah = susah;
  }

  const labelMap: Record<string, string> = {
    mudah: 'Mudah - Pemahaman & Ingatan Dasar',
    menengah: 'Menengah - Penerapan & Aplikasi Konsep',
    susah: 'Susah - Penalaran & Analisis Kritis',
    campuran: 'Campuran Proporsional (Mudah, Menengah, Susah)',
  };

  return normalizeSoalDifficultyMeta({
    mode: parsed.mode,
    allowed_levels: parsed.levels,
    counts,
    last_label: labelMap[parsed.mode] || String(choiceKey || ''),
  });
}

export function mergeBankSoalDifficultyMeta(
  prevMeta: SoalDifficultyMeta | null | undefined,
  {
    cognitiveLevel = '',
    addedCount = 0,
    existingTotalBeforeAdd = 0,
  }: { cognitiveLevel?: string; addedCount?: number; existingTotalBeforeAdd?: number } = {}
): SoalDifficultyMeta | null {
  const added = Math.max(0, Number(addedCount) || 0);
  const parsed = parseCognitiveLevelSetting(cognitiveLevel);
  const baseCounts =
    existingTotalBeforeAdd > 0 && prevMeta?.counts
      ? {
          Mudah: Math.max(0, Number(prevMeta.counts.Mudah) || 0),
          Menengah: Math.max(0, Number(prevMeta.counts.Menengah) || 0),
          Susah: Math.max(0, Number(prevMeta.counts.Susah) || 0),
        }
      : { Mudah: 0, Menengah: 0, Susah: 0 };

  if (parsed.levels.length === 1) {
    baseCounts[parsed.levels[0]] += Math.max(1, added);
  } else {
    const n = Math.max(3, added);
    const addMudah = Math.max(1, Math.round(n * 0.3));
    const addSusah = Math.max(1, Math.round(n * 0.25));
    const addMenengah = Math.max(1, n - addMudah - addSusah);
    baseCounts.Mudah += addMudah;
    baseCounts.Menengah += addMenengah;
    baseCounts.Susah += addSusah;
  }

  const allowedLevels = ALL_DIFFICULTY_LEVELS.filter((lv) => baseCounts[lv] > 0);
  return normalizeSoalDifficultyMeta({
    mode:
      allowedLevels.length === 1
        ? allowedLevels[0].toLowerCase()
        : allowedLevels.length === 3
        ? 'campuran'
        : 'kombinasi',
    allowed_levels: allowedLevels.length > 0 ? allowedLevels : parsed.levels,
    counts: baseCounts,
    last_label: String(cognitiveLevel || '').trim(),
  });
}

export function resolveAllowedDifficultyLevels(
  soalDifficulty: SoalDifficultyMeta | null | undefined = null,
  soalList: any[] = []
): DifficultyLevel[] {
  const normMeta = normalizeSoalDifficultyMeta(soalDifficulty);
  if (normMeta && normMeta.allowed_levels.length > 0) {
    return normMeta.allowed_levels;
  }

  const detectedFromSoal = new Set<DifficultyLevel>();
  (soalList || []).forEach((s) => {
    const rawLv = s?.tingkat_kesulitan || s?.level_kognitif || s?.kesulitan;
    if (rawLv) detectedFromSoal.add(normalizeDifficultyLevel(rawLv));
  });
  if (detectedFromSoal.size > 0) {
    return ALL_DIFFICULTY_LEVELS.filter((lv) => detectedFromSoal.has(lv));
  }

  return ['Mudah', 'Menengah', 'Susah'];
}

export function constrainDifficultyLevel(
  rawLevel: any,
  allowedLevels: DifficultyLevel[] = ALL_DIFFICULTY_LEVELS,
  rowIndex = 0
): DifficultyLevel {
  const allowed =
    Array.isArray(allowedLevels) && allowedLevels.length > 0
      ? ALL_DIFFICULTY_LEVELS.filter((lv) => allowedLevels.includes(lv))
      : ALL_DIFFICULTY_LEVELS;
  if (allowed.length === 1) return allowed[0];

  const norm = normalizeDifficultyLevel(rawLevel);
  if (allowed.includes(norm)) return norm;

  const rawIdx = ALL_DIFFICULTY_LEVELS.indexOf(norm);
  let best = allowed[rowIndex % allowed.length];
  let bestDist = Infinity;
  allowed.forEach((lv) => {
    const dist = Math.abs(ALL_DIFFICULTY_LEVELS.indexOf(lv) - rawIdx);
    if (dist < bestDist) {
      bestDist = dist;
      best = lv;
    }
  });
  return best;
}

export function formatSoalDifficultySummary(
  soalDifficulty: SoalDifficultyMeta | null | undefined = null
): string {
  const norm = normalizeSoalDifficultyMeta(soalDifficulty);
  if (!norm) return 'Campuran (Default)';
  if (norm.allowed_levels.length === 1) {
    return `Hanya ${norm.allowed_levels[0]}`;
  }
  if (norm.allowed_levels.length === 2) {
    return `${norm.allowed_levels[0]} & ${norm.allowed_levels[1]}`;
  }
  return 'Campuran (Mudah, Menengah, Susah)';
}

function pickLevelForFallbackRow(
  rowIndex: number,
  totalRows: number,
  allowedLevels: DifficultyLevel[],
  counts?: { Mudah: number; Menengah: number; Susah: number } | null
): DifficultyLevel {
  const allowed =
    Array.isArray(allowedLevels) && allowedLevels.length > 0
      ? allowedLevels
      : ALL_DIFFICULTY_LEVELS;
  if (allowed.length === 1) return allowed[0];

  if (counts && totalRows > 0) {
    const totalCount = allowed.reduce((sum, lv) => sum + (Number(counts[lv]) || 0), 0);
    if (totalCount > 0) {
      const sequence: DifficultyLevel[] = [];
      let remainingRows = totalRows;
      allowed.forEach((lv, idx) => {
        if (idx === allowed.length - 1) {
          for (let k = 0; k < Math.max(0, remainingRows); k++) sequence.push(lv);
        } else {
          const share = Math.max(
            1,
            Math.min(
              remainingRows - (allowed.length - 1 - idx),
              Math.round((totalRows * (Number(counts[lv]) || 0)) / totalCount)
            )
          );
          for (let k = 0; k < share; k++) sequence.push(lv);
          remainingRows -= share;
        }
      });
      if (sequence[rowIndex]) return sequence[rowIndex];
    }
  }

  return allowed[rowIndex % allowed.length];
}

export function normalizeKisiKisi(raw: any): KisiKisiData | null {
  if (!raw || typeof raw !== 'object') return null;

  const komposisiRaw = raw.komposisi && typeof raw.komposisi === 'object' ? raw.komposisi : {};
  const pg = Math.max(0, Number(komposisiRaw.pg) || 0);
  const isian = Math.max(0, Number(komposisiRaw.isian) || 0);
  const esai = Math.max(0, Number(komposisiRaw.esai) || 0);
  const total = Math.max(pg + isian + esai, Number(komposisiRaw.total) || 0);

  const items: KisiKisiItem[] = Array.isArray(raw.items)
    ? raw.items
        .map((it: any, idx: number): KisiKisiItem => ({
          id: String(it?.id || `kk-${idx + 1}`),
          materi: String(it?.materi || '').trim(),
          indikator: String(it?.indikator || '').trim(),
          bentuk_soal: String(it?.bentuk_soal || 'PG').trim() || 'PG',
          level_kognitif: normalizeDifficultyLevel(it?.level_kognitif),
          jumlah_soal: Math.max(0, Number(it?.jumlah_soal) || 0),
        }))
        .filter((it: KisiKisiItem) => Boolean(it.materi || it.indikator))
    : [];

  const tipsBelajar = Array.isArray(raw.tips_belajar)
    ? raw.tips_belajar.map((t: any) => String(t || '').trim()).filter(Boolean)
    : [];

  return {
    status: raw.status === 'published' ? 'published' : 'draft',
    published_at: raw.published_at || null,
    updated_at: raw.updated_at || new Date().toISOString(),
    source_soal_count: Math.max(0, Number(raw.source_soal_count) || total),
    source_engine: raw.source_engine || 'manual',
    komposisi: { pg, isian, esai, total },
    ringkasan: String(raw.ringkasan || '').trim(),
    tips_belajar: tipsBelajar,
    items,
  };
}

export function parseBankDeskripsiMeta(rawDeskripsi: any): {
  catatan: string;
  kisiKisi: KisiKisiData | null;
  keyboardAman: boolean;
  soalDifficulty: SoalDifficultyMeta | null;
} {
  if (rawDeskripsi === null || rawDeskripsi === undefined) {
    return { catatan: '', kisiKisi: null, keyboardAman: false, soalDifficulty: null };
  }
  const str = String(rawDeskripsi).trim();
  if (!str) return { catatan: '', kisiKisi: null, keyboardAman: false, soalDifficulty: null };

  if (str.startsWith('{') && str.endsWith('}')) {
    try {
      const parsed = JSON.parse(str);
      if (
        parsed &&
        typeof parsed === 'object' &&
        (parsed.__type === CBT_BANK_META_TYPE ||
          (parsed.__v === 1 &&
            (Object.prototype.hasOwnProperty.call(parsed, 'kisi_kisi') ||
              Object.prototype.hasOwnProperty.call(parsed, 'keyboard_aman') ||
              Object.prototype.hasOwnProperty.call(parsed, 'soal_difficulty'))))
      ) {
        return {
          catatan: String(parsed.catatan || ''),
          kisiKisi: normalizeKisiKisi(parsed.kisi_kisi),
          keyboardAman: Boolean(parsed.keyboard_aman),
          soalDifficulty: normalizeSoalDifficultyMeta(parsed.soal_difficulty),
        };
      }
    } catch {
      // Bukan JSON envelope
    }
  }

  return { catatan: str, kisiKisi: null, keyboardAman: false, soalDifficulty: null };
}

export function getBankPlainDeskripsi(rawDeskripsi: any): string {
  return parseBankDeskripsiMeta(rawDeskripsi).catatan;
}

export function serializeBankDeskripsiMeta(
  params: {
    catatan?: string;
    kisiKisi?: KisiKisiData | null;
    keyboardAman?: boolean;
    soalDifficulty?: SoalDifficultyMeta | null;
  } = {}
): string {
  const cleanCatatan = String(params.catatan || '').trim();
  const normalized = normalizeKisiKisi(params.kisiKisi);
  const safeKeyboardAman = Boolean(params.keyboardAman);
  const normalizedDifficulty = normalizeSoalDifficultyMeta(params.soalDifficulty);
  if (!normalized && !safeKeyboardAman && !normalizedDifficulty) {
    return cleanCatatan;
  }
  return JSON.stringify({
    __v: 1,
    __type: CBT_BANK_META_TYPE,
    catatan: cleanCatatan,
    kisi_kisi: normalized,
    keyboard_aman: safeKeyboardAman,
    soal_difficulty: normalizedDifficulty,
  });
}

export function computeSoalComposition(soalList: any[] = []): KisiKisiKomposisi {
  let pg = 0;
  let isian = 0;
  let esai = 0;
  (soalList || []).forEach((s) => {
    const j = String(s?.jenis_soal || 'pg').trim().toLowerCase();
    if (j === 'isian') isian += 1;
    else if (j === 'esai') esai += 1;
    else pg += 1;
  });
  return { pg, isian, esai, total: pg + isian + esai };
}

export function isKisiKisiOutdated(kisiKisi: KisiKisiData | null, currentSoalCount: number): boolean {
  if (!kisiKisi) return false;
  const count = Number(currentSoalCount) || 0;
  if (count <= 0) return false;
  return Number(kisiKisi.source_soal_count || 0) !== count;
}

function sanitizeQuestionSnippet(rawText = ''): string {
  return String(rawText || '')
    .replace(/\$\$[\s\S]*?\$\$/g, ' [rumus] ')
    .replace(/\$[^$]*\$/g, ' [rumus] ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function formatBentukLabel(counts: KisiKisiKomposisi): string {
  const parts: string[] = [];
  if (counts.pg > 0) parts.push('PG');
  if (counts.isian > 0) parts.push('Isian');
  if (counts.esai > 0) parts.push('Esai');
  return parts.length > 0 ? parts.join(' & ') : 'PG';
}

function titleCase(str = ''): string {
  return String(str || '')
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function extractTopKeywordsFromSoal(soalList: any[] = [], maxKeywords = 6): string[] {
  const freq = new Map<string, number>();
  (soalList || []).forEach((s) => {
    const clean = sanitizeQuestionSnippet(s?.pertanyaan || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ');
    const words = clean.split(/\s+/).filter((w) => w.length >= 4 && !STOP_WORDS_ID.has(w) && !/^\d+$/.test(w));

    const seenInQuestion = new Set<string>();
    for (let i = 0; i < words.length; i++) {
      const w1 = words[i];
      if (!seenInQuestion.has(w1)) {
        seenInQuestion.add(w1);
        freq.set(w1, (freq.get(w1) || 0) + 1);
      }
      if (i + 1 < words.length) {
        const bi = `${w1} ${words[i + 1]}`;
        if (!seenInQuestion.has(bi)) {
          seenInQuestion.add(bi);
          freq.set(bi, (freq.get(bi) || 0) + 1.6);
        }
      }
    }
  });

  const sorted = Array.from(freq.entries())
    .filter(([, score]) => score >= 1.5)
    .sort((a, b) => b[1] - a[1]);

  const picked: string[] = [];
  for (const [term] of sorted) {
    if (picked.length >= maxKeywords) break;
    const redundant = picked.some((p) => p.includes(term) || term.includes(p));
    if (!redundant) picked.push(term);
  }
  return picked.map(titleCase);
}

export function buildLocalFallbackKisiKisi({
  soalList = [],
  tpList = [],
  namaMapel = 'Mata Pelajaran',
  tingkatKelas = '7',
  jenisUjian = 'PSAS',
  soalDifficulty = null,
}: {
  soalList?: any[];
  tpList?: any[];
  namaMapel?: string;
  tingkatKelas?: string;
  jenisUjian?: string;
  soalDifficulty?: SoalDifficultyMeta | null;
}): KisiKisiData {
  const komposisi = computeSoalComposition(soalList);
  const normDifficulty = normalizeSoalDifficultyMeta(soalDifficulty);
  const allowedLevels = resolveAllowedDifficultyLevels(normDifficulty, soalList);
  const cleanTps = (tpList || [])
    .map((tp) => (typeof tp === 'string' ? tp.trim() : String(tp?.tujuan_pembelajaran || '').trim()))
    .filter(Boolean);

  const items: KisiKisiItem[] = [];
  const bentukUmum = formatBentukLabel(komposisi);

  if (cleanTps.length > 0) {
    const selectedTps = cleanTps.slice(0, 8);
    const baseCount = Math.floor(komposisi.total / selectedTps.length);
    let remainder = komposisi.total - baseCount * selectedTps.length;

    selectedTps.forEach((tpText, idx) => {
      const jml = baseCount + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;

      const level = pickLevelForFallbackRow(idx, selectedTps.length, allowedLevels, normDifficulty?.counts);
      const shortMateri = tpText
        .replace(/^(peserta didik|siswa)\s+(dapat|mampu|diharapkan\s+mampu|diharapkan\s+dapat)\s+/i, '')
        .replace(/\.$/, '')
        .trim();
      const materiTitle = shortMateri.length > 60 ? `${shortMateri.slice(0, 57)}...` : shortMateri;
      const defaultVerb =
        level === 'Mudah'
          ? 'mengenal, mengingat, dan memahami konsep dasar terkait'
          : level === 'Susah'
          ? 'menganalisis dan memecahkan permasalahan kontekstual terkait'
          : 'memahami dan menerapkan konsep terkait';
      const indikator = /^(siswa|peserta didik)/i.test(tpText)
        ? tpText
        : `Siswa mampu ${defaultVerb} ${shortMateri}.`;

      items.push({
        id: `kk-${idx + 1}`,
        materi: titleCase(materiTitle) || `Materi ${idx + 1} ${namaMapel}`,
        indikator,
        bentuk_soal: idx === selectedTps.length - 1 && komposisi.esai > 0 ? 'PG & Esai' : bentukUmum,
        level_kognitif: level,
        jumlah_soal: Math.max(1, jml),
      });
    });
  } else {
    const keywords = extractTopKeywordsFromSoal(soalList, 5);
    const defaultThemes =
      allowedLevels.length === 1 && allowedLevels[0] === 'Mudah'
        ? [
            `Pengertian & Konsep Dasar ${namaMapel}`,
            `Ciri & Pemahaman Inti ${namaMapel}`,
            `Identifikasi Fakta & Istilah ${namaMapel}`,
          ]
        : [
            `Konsep Dasar ${namaMapel}`,
            `Penerapan Materi ${namaMapel}`,
            `Analisis & Pemecahan Masalah ${namaMapel}`,
          ];
    const themes = keywords.length >= 2 ? keywords : defaultThemes;

    const baseCount = Math.floor(komposisi.total / themes.length);
    let remainder = komposisi.total - baseCount * themes.length;

    themes.forEach((topic, idx) => {
      const jml = baseCount + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
      const level = pickLevelForFallbackRow(idx, themes.length, allowedLevels, normDifficulty?.counts);
      const verb =
        level === 'Mudah'
          ? 'mengidentifikasi pengertian, ciri, dan konsep dasar'
          : level === 'Susah'
          ? 'menganalisis dan menyelesaikan permasalahan kontekstual terkait'
          : 'menentukan dan menerapkan aturan/prosedur pada materi';

      items.push({
        id: `kk-${idx + 1}`,
        materi: topic,
        indikator: `Siswa mampu ${verb} ${topic} pada mata pelajaran ${namaMapel} kelas ${tingkatKelas}.`,
        bentuk_soal:
          idx === themes.length - 1 && komposisi.esai > 0
            ? 'PG & Esai'
            : komposisi.isian > 0 && idx % 2 === 1
            ? 'PG & Isian'
            : bentukUmum,
        level_kognitif: level,
        jumlah_soal: Math.max(1, jml),
      });
    });
  }

  const komposisiParts: string[] = [];
  if (komposisi.pg > 0) komposisiParts.push(`${komposisi.pg} Pilihan Ganda`);
  if (komposisi.isian > 0) komposisiParts.push(`${komposisi.isian} Isian Singkat`);
  if (komposisi.esai > 0) komposisiParts.push(`${komposisi.esai} Esai`);

  const difficultyNote =
    allowedLevels.length === 1
      ? ` dengan tingkat kesulitan ${allowedLevels[0]}`
      : allowedLevels.length === 2
      ? ` dengan tingkat kesulitan ${allowedLevels.join(' dan ')}`
      : '';

  const secondTip =
    allowedLevels.length === 1 && allowedLevels[0] === 'Mudah'
      ? 'Fokuskan belajar pada pengertian, ciri utama, dan konsep dasar pada setiap pokok bahasan.'
      : allowedLevels.length === 1 && allowedLevels[0] === 'Susah'
      ? 'Biasakan berlatih soal penalaran dan studi kasus kontekstual agar siap menghadapi soal analisis.'
      : 'Perhatikan kata kunci pada setiap indikator agar terbiasa mengerjakan soal sesuai tingkat kesulitannya.';

  return normalizeKisiKisi({
    status: 'draft',
    published_at: null,
    updated_at: new Date().toISOString(),
    source_soal_count: komposisi.total,
    source_engine: 'local',
    komposisi,
    ringkasan: `Kisi-kisi ${jenisUjian} ${namaMapel} Kelas ${tingkatKelas} mencakup ${items.length} pokok bahasan utama dengan total ${komposisi.total} butir soal (${komposisiParts.join(', ') || '0 soal'})${difficultyNote}.`,
    tips_belajar: [
      `Pelajari kembali catatan dan latihan soal utama pada setiap pokok bahasan ${namaMapel}.`,
      secondTip,
      komposisi.esai > 0
        ? 'Untuk soal esai, biasakan menuliskan langkah penyelesaian atau alasan secara runtut dan jelas.'
        : 'Kerjakan soal dengan teliti dan periksa kembali seluruh jawaban sebelum selesai.',
    ],
    items,
  }) as KisiKisiData;
}

function parseJsonFromLLMText(rawText = ''): any {
  const text = String(rawText || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // continue
      }
    }
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(text.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function generateKisiKisiFromSoal({
  soalList = [],
  tpList = [],
  namaMapel = 'Mata Pelajaran',
  tingkatKelas = '7',
  jenisUjian = 'PSAS',
  soalDifficulty = null,
  onProgress,
}: {
  soalList: any[];
  tpList?: any[];
  namaMapel?: string;
  tingkatKelas?: string;
  jenisUjian?: string;
  soalDifficulty?: SoalDifficultyMeta | null;
  onProgress?: (info: { percent: number; stageText: string }) => void;
}): Promise<KisiKisiData> {
  const komposisi = computeSoalComposition(soalList);
  if (komposisi.total === 0) {
    throw new Error('Paket soal belum memiliki butir soal. Buat minimal 1 soal terlebih dahulu.');
  }

  const normDifficulty = normalizeSoalDifficultyMeta(soalDifficulty);
  const allowedLevels = resolveAllowedDifficultyLevels(normDifficulty, soalList);
  const allowedLevelsStr = allowedLevels.join(' | ');
  const difficultyInstruction =
    allowedLevels.length === 1
      ? `WAJIB: Seluruh soal pada paket ini bertingkat kesulitan "${allowedLevels[0]}". Maka SETIAP baris pada "items" WAJIB mengisi "level_kognitif": "${allowedLevels[0]}" dan menyusun indikator kompetensi yang sesuai dengan level "${allowedLevels[0]}" (DILARANG menggunakan tingkat kesulitan lain).`
      : allowedLevels.length === 2
      ? `WAJIB: Paket soal ini HANYA menggunakan tingkat kesulitan: ${allowedLevels.join(' dan ')}. Setiap baris "items" HANYA boleh menggunakan "level_kognitif" dari daftar tersebut (DILARANG memasukkan tingkat kesulitan lain).`
      : 'Gunakan tingkat kesulitan yang sesuai dengan karakter setiap kelompok soal (Mudah, Menengah, atau Susah).';

  const report = (percent: number, stageText: string) => {
    if (typeof onProgress === 'function') {
      onProgress({ percent, stageText });
    }
  };

  report(15, 'Menganalisis komposisi butir soal & Tujuan Pembelajaran...');

  const soalDigest = (soalList || []).slice(0, 50).map((s, i) => ({
    no: i + 1,
    jenis: String(s?.jenis_soal || 'pg').toUpperCase(),
    topik_soal: sanitizeQuestionSnippet(s?.pertanyaan || ''),
  }));

  const tpDigest = (tpList || [])
    .map((tp) => (typeof tp === 'string' ? tp.trim() : String(tp?.tujuan_pembelajaran || '').trim()))
    .filter(Boolean)
    .slice(0, 15);

  const systemPrompt = `Anda adalah Guru & Ahli Kurikulum Merdeka SMP di Indonesia.
Tugas Anda menyusun KISI-KISI UJIAN resmi untuk dibaca SISWA sebagai panduan belajar persiapan ujian.

ATURAN KEAMANAN MUTLAK (WAJIB DIPATUHI):
1. DILARANG KERAS menyalin kalimat pertanyaan soal asli, angka/data spesifik dari soal, contoh kasus persis dari soal, pilihan jawaban, ataupun kunci jawaban.
2. Kisi-kisi HANYA boleh berisi Materi Pokok (konsep umum), Indikator Kompetensi (diawali "Siswa mampu..."), Bentuk Soal, Tingkat Kesulitan (${allowedLevelsStr}), Perkiraan Jumlah Soal, Ringkasan singkat, dan 3 Tips Belajar.
3. Gabungkan soal-soal yang bertopik sama menjadi 4 sampai 8 baris kisi-kisi yang rapi. Total \`jumlah_soal\` dari seluruh baris harus mendekati atau sama dengan ${komposisi.total}.
4. ATURAN TINGKAT KESULITAN: ${difficultyInstruction}
5. Kembalikan HANYA JSON murni yang valid tanpa teks tambahan di luar JSON dengan struktur:
{
  "ringkasan": "1-2 kalimat ringkasan cakupan ujian...",
  "tips_belajar": ["Tip 1", "Tip 2", "Tip 3"],
  "items": [
    {
      "materi": "Nama Materi Pokok",
      "indikator": "Siswa mampu ...",
      "bentuk_soal": "PG / Isian / Esai / PG & Esai",
      "level_kognitif": "${allowedLevelsStr}",
      "jumlah_soal": 5
    }
  ]
}`;

  const difficultyDetailText = normDifficulty
    ? `${formatSoalDifficultySummary(normDifficulty)}${
        normDifficulty.counts
          ? ` (Perkiraan sebaran: Mudah ${normDifficulty.counts.Mudah}, Menengah ${normDifficulty.counts.Menengah}, Susah ${normDifficulty.counts.Susah})`
          : ''
      }`
    : formatSoalDifficultySummary(null);

  const userPrompt = `Susun kisi-kisi untuk:
- Mata Pelajaran: ${namaMapel}
- Tingkat: Kelas ${tingkatKelas} SMP
- Jenis Ujian: ${jenisUjian}
- Komposisi Aktual: Total ${komposisi.total} soal (PG: ${komposisi.pg}, Isian Singkat: ${komposisi.isian}, Esai: ${komposisi.esai})
- Tingkat Kesulitan Paket Soal (WAJIB DIIKUTI): ${difficultyDetailText}
${tpDigest.length > 0 ? `- Tujuan Pembelajaran (TP):\n${tpDigest.map((t, i) => `  ${i + 1}. ${t}`).join('\n')}` : '- Tujuan Pembelajaran: (belum diisi, rangkum langsung dari topik soal)'}

Daftar inti topik dari ${soalDigest.length} butir soal (JANGAN dibocorkan mentah, rangkum menjadi indikator belajar umum):
${soalDigest.map((s) => `${s.no}. [${s.jenis}] ${s.topik_soal}`).join('\n')}`;

  const buildValidatedResult = (parsed: any, engineName: string): KisiKisiData | null => {
    const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
    if (rawItems.length === 0) return null;
    return normalizeKisiKisi({
      status: 'draft',
      published_at: null,
      updated_at: new Date().toISOString(),
      source_soal_count: komposisi.total,
      source_engine: engineName,
      komposisi,
      ringkasan: parsed?.ringkasan || `Kisi-kisi ${jenisUjian} ${namaMapel} Kelas ${tingkatKelas}.`,
      tips_belajar: Array.isArray(parsed?.tips_belajar) ? parsed.tips_belajar : [],
      items: rawItems.map((it: any, idx: number) => ({
        id: `kk-${idx + 1}`,
        materi: it?.materi || `Materi ${idx + 1}`,
        indikator: it?.indikator || '',
        bentuk_soal: it?.bentuk_soal || formatBentukLabel(komposisi),
        level_kognitif: constrainDifficultyLevel(it?.level_kognitif, allowedLevels, idx),
        jumlah_soal: Number(it?.jumlah_soal) || 1,
      })),
    });
  };

  let geminiKey = '';
  try {
    geminiKey = (await fetchSchoolGeminiApiKey()) || (await getSavedGeminiApiKey()) || '';
  } catch {
    geminiKey = '';
  }

  if (geminiKey) {
    report(40, 'Menyusun kisi-kisi dengan Google Gemini AI...');
    try {
      const { result: validated } = await callGeminiWithSmartFallback<KisiKisiData>({
        apiKey: geminiKey,
        timeoutMs: 35000,
        body: {
          contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
          generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
        },
        validateAndExtract: (txt) => {
          const parsed = parseJsonFromLLMText(txt);
          const resVal = buildValidatedResult(parsed, 'gemini');
          return resVal && resVal.items.length > 0 ? resVal : null;
        },
        onStatusNotice: (msg) => report(48, msg),
      });
      if (validated && validated.items.length > 0) {
        report(100, 'Kisi-kisi berhasil disusun dengan Gemini AI!');
        return validated;
      }
    } catch {
      // Lanjut ke fallback Cloud AI / lokal
    }
  }

  report(60, 'Menyusun kisi-kisi dengan Cloud AI...');
  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 32000);
    const res = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: 'openai',
        temperature: 0.4,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: { type: 'json_object' },
      }),
    });
    clearTimeout(tid);
    if (res.ok) {
      const data = await res.json();
      const rawContent = data?.choices?.[0]?.message?.content || '';
      const parsed = parseJsonFromLLMText(rawContent);
      const validated = buildValidatedResult(parsed, 'pollinations');
      if (validated && validated.items.length > 0) {
        report(100, 'Kisi-kisi berhasil disusun dengan Cloud AI!');
        return validated;
      }
    }
  } catch {
    // Fallback lokal
  }

  report(88, 'Menyusun kisi-kisi otomatis dari TP & topik soal...');
  const localResult = buildLocalFallbackKisiKisi({
    soalList,
    tpList,
    namaMapel,
    tingkatKelas,
    jenisUjian,
    soalDifficulty: normDifficulty,
  });
  report(100, 'Kisi-kisi otomatis siap ditinjau!');
  return localResult;
}

export async function fetchPublishedKisiKisiForSiswa(
  supabase: any,
  { tingkatSiswa, kelasId = null }: { tingkatSiswa?: string | number | null; kelasId?: string | number | null } = {}
): Promise<PublishedKisiKisiEntry[]> {
  const tingkatStr = String(tingkatSiswa || '').trim();

  let bankQuery = supabase
    .from('cbt_bank_soal')
    .select(
      'id, kode_bank, judul, mapel_id, tingkat_kelas, guru_id, total_soal, deskripsi, jenis_ujian, tahun_pelajaran, semester, updated_at, data_mapel(id, nama_mapel), data_guru(id, nama)'
    )
    .gt('total_soal', 0)
    .order('updated_at', { ascending: false });

  if (tingkatStr) {
    bankQuery = bankQuery.or(`tingkat_kelas.eq.${tingkatStr},tingkat_kelas.eq.Semua`);
  }

  let jadwalQuery = supabase
    .from('cbt_jadwal_ujian')
    .select('id, bank_soal_id, mapel_id, kelas_id, nama_ujian, jenis_ujian, tanggal_ujian, jam_mulai, jam_selesai, durasi_menit, status')
    .order('tanggal_ujian', { ascending: true });

  if (kelasId) {
    jadwalQuery = jadwalQuery.or(`kelas_id.eq.${kelasId},kelas_id.is.null`);
  }

  const [bankRes, jadwalRes] = await Promise.all([bankQuery, jadwalQuery]);
  if (bankRes.error) throw bankRes.error;

  const banks = bankRes.data || [];
  const jadwals = jadwalRes.data || [];

  const publishedList: PublishedKisiKisiEntry[] = [];

  banks.forEach((bank: any) => {
    const bankTingkat = String(bank.tingkat_kelas || '').trim();
    if (
      tingkatStr &&
      bankTingkat &&
      bankTingkat.toLowerCase() !== 'semua' &&
      bankTingkat !== tingkatStr
    ) {
      return;
    }

    const { catatan, kisiKisi } = parseBankDeskripsiMeta(bank.deskripsi);
    if (!kisiKisi || kisiKisi.status !== 'published') return;
    if ((kisiKisi.items || []).length === 0 && !kisiKisi.ringkasan) return;

    const matchedJadwal =
      jadwals.find((j: any) => Number(j.bank_soal_id) === Number(bank.id)) ||
      jadwals.find(
        (j: any) =>
          Number(j.mapel_id) === Number(bank.mapel_id) &&
          (!bank.jenis_ujian ||
            !j.jenis_ujian ||
            String(j.jenis_ujian).trim().toLowerCase() === String(bank.jenis_ujian).trim().toLowerCase())
      ) ||
      null;

    publishedList.push({
      bankId: bank.id,
      kodeBank: bank.kode_bank,
      judul: bank.judul,
      mapelId: bank.mapel_id,
      namaMapel: bank.data_mapel?.nama_mapel || bank.judul || 'Mata Pelajaran',
      namaGuru: bank.data_guru?.nama || '-',
      tingkatKelas: bank.tingkat_kelas || tingkatStr || '-',
      jenisUjian: bank.jenis_ujian || matchedJadwal?.jenis_ujian || 'Ujian CBT',
      tahunPelajaran: bank.tahun_pelajaran || '',
      semester: bank.semester || '',
      totalSoal: Number(bank.total_soal) || kisiKisi.komposisi.total,
      catatanPaket: catatan,
      kisiKisi,
      jadwal: matchedJadwal,
      publishedAt: kisiKisi.published_at || kisiKisi.updated_at || bank.updated_at,
    });
  });

  publishedList.sort((a, b) => {
    const dateA = a.jadwal?.tanggal_ujian || '9999-12-31';
    const dateB = b.jadwal?.tanggal_ujian || '9999-12-31';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
  });

  return publishedList;
}
