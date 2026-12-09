/**
 * Helper terpusat untuk pengelompokan jenis soal CBT (Pilihan Ganda, Jawaban Singkat, Esai),
 * kebijakan jenis soal aktif dari Pengaturan Ujian, aturan batas jumlah kata
 * (Jawaban Singkat maks. N-1 kata vs Esai min. N kata), dan penomoran ulang otomatis 1..N per jenis soal.
 * Sinkron 100% antara Mobile-App dan Web-App.
 */

export type CbtJenisSoalKey = 'pg' | 'isian' | 'esai';

export interface CbtSoalSectionDef {
  key: CbtJenisSoalKey;
  code: 'A' | 'B' | 'C';
  label: string;
  shortLabel: string;
}

export interface CbtSoalPolicyResolved {
  izinkan_soal_pg: boolean;
  izinkan_soal_isian: boolean;
  izinkan_soal_esai: boolean;
  minimal_kata_esai: number;
  allowPg: boolean;
  allowIsian: boolean;
  allowEsai: boolean;
  allowedTypes: CbtJenisSoalKey[];
  minEsaiWords: number;
  effectiveMinEsaiWords: number;
  isEsaiMinRelaxed: boolean;
  maxIsianWords: number;
}

export interface CbtWordPolicyValidationResult {
  valid: boolean;
  reason?: 'ISIAN_EMPTY' | 'ISIAN_TOO_LONG' | 'ESAI_TOO_SHORT';
  wordCount: number;
  offendingText?: string;
  maxIsianWords: number;
  minEsaiWords: number;
  message?: string;
}

export const CBT_SOAL_SECTIONS: CbtSoalSectionDef[] = [
  { key: 'pg', code: 'A', label: 'Pilihan Ganda', shortLabel: 'PG' },
  { key: 'isian', code: 'B', label: 'Jawaban Singkat', shortLabel: 'Isian' },
  { key: 'esai', code: 'C', label: 'Esai / Uraian', shortLabel: 'Esai' },
];

export const DEFAULT_CBT_SOAL_POLICY = {
  izinkan_soal_pg: true,
  izinkan_soal_isian: true,
  izinkan_soal_esai: true,
  minimal_kata_esai: 5,
};

const SECTION_LETTERS: Array<'A' | 'B' | 'C'> = ['A', 'B', 'C'];

export function normalizeJenisSoal(rawJenis: any): CbtJenisSoalKey {
  const val = String(rawJenis || 'pg').trim().toLowerCase();
  if (val === 'pg' || val.includes('pilihan') || val.includes('ganda')) return 'pg';
  if (val === 'isian' || val.includes('singkat') || val.includes('isian')) return 'isian';
  if (val === 'esai' || val.includes('essay') || val.includes('uraian')) return 'esai';
  return 'pg';
}

export function getSoalSectionMeta(rawJenis: any): CbtSoalSectionDef {
  const key = normalizeJenisSoal(rawJenis);
  return CBT_SOAL_SECTIONS.find((s) => s.key === key) || CBT_SOAL_SECTIONS[0];
}

export function resolveSoalPolicySettings(rawSettings: any): CbtSoalPolicyResolved {
  let allowPg = rawSettings?.izinkan_soal_pg !== false;
  let allowIsian = rawSettings?.izinkan_soal_isian !== false;
  let allowEsai = rawSettings?.izinkan_soal_esai !== false;

  if (!allowPg && !allowIsian && !allowEsai) {
    allowPg = true;
  }

  const parsedMin = parseInt(String(rawSettings?.minimal_kata_esai ?? ''), 10);
  const minEsaiWords = Number.isNaN(parsedMin) ? 5 : Math.max(2, Math.min(50, parsedMin));
  const maxIsianWords = Math.max(1, minEsaiWords - 1);
  // Keringanan otomatis: jika Jawaban Singkat dinonaktifkan panitia, minimal kata Esai dilonggarkan jadi 1 kata
  const isEsaiMinRelaxed = !allowIsian;
  const effectiveMinEsaiWords = isEsaiMinRelaxed ? 1 : minEsaiWords;

  const allowedTypes: CbtJenisSoalKey[] = [];
  if (allowPg) allowedTypes.push('pg');
  if (allowIsian) allowedTypes.push('isian');
  if (allowEsai) allowedTypes.push('esai');

  return {
    izinkan_soal_pg: allowPg,
    izinkan_soal_isian: allowIsian,
    izinkan_soal_esai: allowEsai,
    minimal_kata_esai: minEsaiWords,
    allowPg,
    allowIsian,
    allowEsai,
    allowedTypes,
    minEsaiWords,
    effectiveMinEsaiWords,
    isEsaiMinRelaxed,
    maxIsianWords,
  };
}

export function isJenisSoalAllowed(rawJenis: any, rawPolicy: any): boolean {
  const policy = resolveSoalPolicySettings(rawPolicy);
  const key = normalizeJenisSoal(rawJenis);
  return policy.allowedTypes.includes(key);
}

export function stripHtmlForWordCount(rawText: any): string {
  return String(rawText || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

function isWordToken(token: string): boolean {
  if (!token) return false;
  try {
    return /[\p{L}\p{N}]/u.test(token);
  } catch (_e) {
    return /[A-Za-z0-9\u00C0-\u024F\u0600-\u06FF]/.test(token);
  }
}

export function countPlainWords(rawText: any): number {
  const plain = stripHtmlForWordCount(rawText);
  if (!plain) return 0;
  const tokens = plain.split(/\s+/).filter(Boolean);
  let count = 0;
  for (const tok of tokens) {
    if (isWordToken(tok)) count += 1;
  }
  return count;
}

export function splitIsianAlternatives(rawKunci: any): string[] {
  return String(rawKunci || '')
    .split(/[,;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function validateGuruSoalByWordPolicy(
  jenisSoal: any,
  kunciJawaban: any,
  rubrikEsai: any,
  rawPolicy: any
): CbtWordPolicyValidationResult {
  const policy = resolveSoalPolicySettings(rawPolicy);
  const key = normalizeJenisSoal(jenisSoal);

  if (key === 'pg') {
    return {
      valid: true,
      wordCount: 0,
      maxIsianWords: policy.maxIsianWords,
      minEsaiWords: policy.minEsaiWords,
    };
  }

  if (key === 'isian') {
    const alts = splitIsianAlternatives(kunciJawaban);
    if (alts.length === 0) {
      return {
        valid: false,
        reason: 'ISIAN_EMPTY',
        wordCount: 0,
        maxIsianWords: policy.maxIsianWords,
        minEsaiWords: policy.minEsaiWords,
        message: 'Kunci jawaban singkat wajib diisi.',
      };
    }

    let maxFound = 0;
    for (const alt of alts) {
      const wc = countPlainWords(alt);
      if (wc > maxFound) maxFound = wc;
      if (wc > policy.maxIsianWords) {
        return {
          valid: false,
          reason: 'ISIAN_TOO_LONG',
          wordCount: wc,
          offendingText: alt,
          maxIsianWords: policy.maxIsianWords,
          minEsaiWords: policy.minEsaiWords,
          message: `Kunci jawaban singkat "${alt}" terdiri dari ${wc} kata. Batas maksimal Jawaban Singkat adalah ${policy.maxIsianWords} kata (di bawah minimal Esai ${policy.minEsaiWords} kata). Ringkas jawaban menjadi maks. ${policy.maxIsianWords} kata atau pindahkan soal ini ke kategori Esai / Uraian.`,
        };
      }
    }

    return {
      valid: true,
      wordCount: maxFound,
      maxIsianWords: policy.maxIsianWords,
      minEsaiWords: policy.minEsaiWords,
    };
  }

  const wc = countPlainWords(rubrikEsai);
  const requiredEsaiWords = policy.effectiveMinEsaiWords;
  if (wc < requiredEsaiWords) {
    return {
      valid: false,
      reason: 'ESAI_TOO_SHORT',
      wordCount: wc,
      maxIsianWords: policy.maxIsianWords,
      minEsaiWords: requiredEsaiWords,
      message: policy.isEsaiMinRelaxed
        ? 'Rubrik / pedoman jawaban Esai wajib diisi minimal 1 kata.'
        : `Rubrik / pedoman jawaban Esai baru berisi ${wc} kata (minimal ${requiredEsaiWords} kata agar bukan sekadar jawaban singkat). Lengkapi uraian pedoman jawaban atau pindahkan soal ini ke kategori Jawaban Singkat.`,
    };
  }

  return {
    valid: true,
    wordCount: wc,
    maxIsianWords: policy.maxIsianWords,
    minEsaiWords: requiredEsaiWords,
  };
}

export function enforceMaxWordsInput(
  rawText: any,
  maxWords: number
): { text: string; exceeded: boolean; wordCount: number } {
  const str = String(rawText ?? '');
  const limit = Math.max(1, parseInt(String(maxWords), 10) || 4);
  if (!str) {
    return { text: '', exceeded: false, wordCount: 0 };
  }

  const regex = /\S+/g;
  let match: RegExpExecArray | null;
  let wordCount = 0;
  let lastAllowedEndIdx = 0;

  while ((match = regex.exec(str)) !== null) {
    const tok = match[0];
    if (isWordToken(tok)) {
      if (wordCount >= limit) {
        return {
          text: str.slice(0, lastAllowedEndIdx),
          exceeded: true,
          wordCount: limit,
        };
      }
      wordCount += 1;
      lastAllowedEndIdx = match.index + tok.length;
    } else if (wordCount < limit) {
      lastAllowedEndIdx = match.index + tok.length;
    }
  }

  return {
    text: str,
    exceeded: false,
    wordCount,
  };
}

export function filterExamQuestionsByPolicy(rawSoals: any[] = [], rawPolicy: any): any[] {
  const list = Array.isArray(rawSoals) ? rawSoals : [];
  if (list.length === 0) return list;
  const policy = resolveSoalPolicySettings(rawPolicy);
  const filtered = list.filter((s) => policy.allowedTypes.includes(normalizeJenisSoal(s?.jenis_soal)));
  return filtered.length > 0 ? filtered : list;
}

export function groupAndNormalizeSoalList(rawList: any[] = [], rawPolicy: any = null) {
  const buckets: Record<CbtJenisSoalKey, any[]> = { pg: [], isian: [], esai: [] };
  const policy = rawPolicy ? resolveSoalPolicySettings(rawPolicy) : null;

  (rawList || []).forEach((item) => {
    const key = normalizeJenisSoal(item?.jenis_soal);
    buckets[key].push(item);
  });

  const sortByOrder = (a: any, b: any) => {
    const na = Number(a?.nomor_urut) || 0;
    const nb = Number(b?.nomor_urut) || 0;
    if (na !== nb) return na - nb;
    return (Number(a?.id) || 0) - (Number(b?.id) || 0);
  };

  const dynamicCodeMap: Record<string, 'A' | 'B' | 'C'> = {};
  let letterIdx = 0;
  CBT_SOAL_SECTIONS.forEach((sec) => {
    const hasItems = buckets[sec.key].length > 0;
    const isAllowed = policy ? policy.allowedTypes.includes(sec.key) : true;
    if (hasItems || isAllowed) {
      dynamicCodeMap[sec.key] = SECTION_LETTERS[letterIdx] || sec.code;
      letterIdx += 1;
    } else {
      dynamicCodeMap[sec.key] = sec.code;
    }
  });

  const orderedList: any[] = [];
  const groups: Array<CbtSoalSectionDef & { isAllowed: boolean; items: any[]; count: number }> = [];
  let runningGlobalIdx = 0;

  CBT_SOAL_SECTIONS.forEach((sec) => {
    const dynCode = dynamicCodeMap[sec.key] || sec.code;
    const isAllowed = policy ? policy.allowedTypes.includes(sec.key) : true;
    const sorted = [...buckets[sec.key]].sort(sortByOrder);
    const items = sorted.map((soal, idx) => {
      const normalized = {
        ...soal,
        jenis_soal: sec.key,
        displayNomor: idx + 1,
        nomorDalamJenis: idx + 1,
        totalDalamJenis: sorted.length,
        sectionCode: dynCode,
        sectionLabel: sec.label,
        isPolicyDisabled: !isAllowed,
        globalIndex: runningGlobalIdx++,
      };
      orderedList.push(normalized);
      return normalized;
    });

    groups.push({
      ...sec,
      code: dynCode,
      isAllowed,
      items,
      count: items.length,
    });
  });

  return { groups, orderedList };
}

export function annotateExamQuestionsBySection(orderedExamList: any[] = []) {
  const countsByType: Record<CbtJenisSoalKey, number> = { pg: 0, isian: 0, esai: 0 };
  (orderedExamList || []).forEach((s) => {
    const k = normalizeJenisSoal(s?.jenis_soal);
    countsByType[k] += 1;
  });

  const dynamicCodeMap: Record<string, 'A' | 'B' | 'C'> = {};
  let letterIdx = 0;
  CBT_SOAL_SECTIONS.forEach((sec) => {
    if (countsByType[sec.key] > 0) {
      dynamicCodeMap[sec.key] = SECTION_LETTERS[letterIdx] || sec.code;
      letterIdx += 1;
    }
  });

  const runningByType: Record<CbtJenisSoalKey, number> = { pg: 0, isian: 0, esai: 0 };
  return (orderedExamList || []).map((s, globalIdx) => {
    const sec = getSoalSectionMeta(s?.jenis_soal);
    const dynCode = dynamicCodeMap[sec.key] || sec.code;
    runningByType[sec.key] += 1;
    return {
      ...s,
      jenis_soal: sec.key,
      nomorDalamJenis: runningByType[sec.key],
      totalDalamJenis: countsByType[sec.key],
      sectionCode: dynCode,
      sectionLabel: sec.label,
      globalIndex: globalIdx,
    };
  });
}

export function buildExamSectionGroups(annotatedExamList: any[] = []) {
  const byKey: Record<CbtJenisSoalKey, any[]> = { pg: [], isian: [], esai: [] };
  (annotatedExamList || []).forEach((soal, idx) => {
    const key = normalizeJenisSoal(soal?.jenis_soal);
    byKey[key].push({
      ...soal,
      globalIndex: typeof soal.globalIndex === 'number' ? soal.globalIndex : idx,
      nomorDalamJenis: soal.nomorDalamJenis || byKey[key].length + 1,
    });
  });

  const nonEmpty = CBT_SOAL_SECTIONS.filter((sec) => byKey[sec.key].length > 0);
  return nonEmpty.map((sec, secIdx) => {
    const dynCode = SECTION_LETTERS[secIdx] || sec.code;
    const items = byKey[sec.key].map((item, idx) => ({
      ...item,
      nomorDalamJenis: item.nomorDalamJenis || idx + 1,
      totalDalamJenis: byKey[sec.key].length,
      sectionCode: dynCode,
      sectionLabel: sec.label,
    }));
    return {
      ...sec,
      code: dynCode,
      items,
      count: items.length,
      firstGlobalIndex: items.length > 0 ? items[0].globalIndex : -1,
    };
  });
}

export function getNextNomorUrutForJenis(soalList: any[] = [], jenisSoal: any = 'pg'): number {
  const targetKey = normalizeJenisSoal(jenisSoal);
  const count = (soalList || []).filter((s) => normalizeJenisSoal(s?.jenis_soal) === targetKey).length;
  return count + 1;
}

export async function renumberBankSoalByType(
  supabase: any,
  bankId: number | string | null | undefined,
  targetMove: { id?: number | string | null; desiredNomor: number } | null = null
): Promise<void> {
  if (!bankId) return;
  try {
    const { data: allSoal, error } = await supabase
      .from('cbt_soal')
      .select('id, jenis_soal, nomor_urut')
      .eq('bank_soal_id', bankId)
      .order('nomor_urut', { ascending: true })
      .order('id', { ascending: true });

    if (error || !allSoal || allSoal.length === 0) return;

    const buckets: Record<CbtJenisSoalKey, any[]> = { pg: [], isian: [], esai: [] };
    allSoal.forEach((row: any) => {
      const k = normalizeJenisSoal(row.jenis_soal);
      buckets[k].push(row);
    });

    const updates: Array<{ id: any; nomor_urut: number }> = [];

    CBT_SOAL_SECTIONS.forEach(({ key }) => {
      const list = [...buckets[key]].sort((a, b) => {
        const na = Number(a.nomor_urut) || 0;
        const nb = Number(b.nomor_urut) || 0;
        if (na !== nb) return na - nb;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
      });

      if (targetMove?.id && targetMove.desiredNomor > 0) {
        const moveIdx = list.findIndex((r) => String(r.id) === String(targetMove.id));
        if (moveIdx !== -1) {
          const [moved] = list.splice(moveIdx, 1);
          const insertAt = Math.max(0, Math.min(list.length, Number(targetMove.desiredNomor) - 1));
          list.splice(insertAt, 0, moved);
        }
      }

      list.forEach((row, idx) => {
        const expectedNo = idx + 1;
        if (Number(row.nomor_urut) !== expectedNo) {
          updates.push({ id: row.id, nomor_urut: expectedNo });
        }
      });
    });

    if (updates.length === 0) return;

    const BATCH_SIZE = 12;
    for (let i = 0; i < updates.length; i += BATCH_SIZE) {
      const batch = updates.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map((u) =>
          supabase.from('cbt_soal').update({ nomor_urut: u.nomor_urut }).eq('id', u.id)
        )
      );
    }
  } catch (err) {
    console.error('Error renumberBankSoalByType:', err);
  }
}
