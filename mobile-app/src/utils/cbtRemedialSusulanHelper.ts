import { DEFAULT_CBT_KKM, normalizeCbtKkm } from '../services/cbt/scoringService';

const REMEDIAL_BASE_TAG_REGEX = /\[REMEDIAL_BASE:([0-9]+(?:\.[0-9]+)?)\]/i;

const round2 = (num: number): number => Math.round((Number(num) || 0) * 100) / 100;

export interface JadwalRemedialSusulanFlags {
  bukaRemedial: boolean;
  bukaSusulan: boolean;
}

export type MinPassingScope = 'rombel' | 'angkatan' | 'jadwal' | 'none';

export interface MinRegularPassingResult {
  minPassingScore: number | null;
  scope: MinPassingScope;
  sampleCount: number;
}

export interface RemedialSusulanScoreResult {
  finalScore: number;
  rawAverage: number;
  lowerBound: number | null;
  upperBound: number | null;
  minPassingScore: number | null;
  minPassingScope: MinPassingScope;
  kkm: number;
  baseScore: number | null;
  zeroAnswersFallback: boolean;
  keptBaseScore: boolean;
  appliedCompression: boolean;
}

export interface RegularPassingBatchContext {
  sesiRowsByJadwal: Map<string, any[]>;
  studentMetaById: Map<string, { kelas: string; tingkat: string; aktif: boolean }>;
  kelasTingkatByName: Map<string, string>;
}

export function resolveJadwalRemedialSusulanFlags(jadwal: any): JadwalRemedialSusulanFlags {
  if (!jadwal || typeof jadwal !== 'object') {
    return { bukaRemedial: false, bukaSusulan: false };
  }

  const rawStatus = String(jadwal.status || '').trim().toLowerCase();
  const statusRemedial = rawStatus === 'remedial' || rawStatus === 'remedial_susulan';
  const statusSusulan = rawStatus === 'susulan' || rawStatus === 'remedial_susulan';

  const bukaRemedial =
    typeof jadwal.buka_remedial === 'boolean'
      ? jadwal.buka_remedial || statusRemedial
      : statusRemedial;
  const bukaSusulan =
    typeof jadwal.buka_susulan === 'boolean'
      ? jadwal.buka_susulan || statusSusulan
      : statusSusulan;

  return { bukaRemedial, bukaSusulan };
}

export function encodeJadwalRemedialSusulanStatus({
  bukaRemedial = false,
  bukaSusulan = false,
}: Partial<JadwalRemedialSusulanFlags> = {}): string {
  if (bukaRemedial && bukaSusulan) return 'remedial_susulan';
  if (bukaRemedial) return 'remedial';
  if (bukaSusulan) return 'susulan';
  return 'terjadwal';
}

export function extractRemedialBaseScore(catatanPengawas?: string | null): number | null {
  if (!catatanPengawas) return null;
  const m = String(catatanPengawas).match(REMEDIAL_BASE_TAG_REGEX);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) ? num : null;
}

export function upsertRemedialBaseScoreTag(
  catatanPengawas: string | null | undefined,
  currentScore: number | string | null | undefined
): string {
  const existingStr = String(catatanPengawas || '');
  const existingBase = extractRemedialBaseScore(existingStr);
  const parsedCurrent = Number(currentScore);
  const safeCurrent = Number.isFinite(parsedCurrent) ? parsedCurrent : 0;
  const bestBase = existingBase !== null ? Math.max(existingBase, safeCurrent) : safeCurrent;
  const tag = `[REMEDIAL_BASE:${Number(bestBase.toFixed(2))}]`;

  if (REMEDIAL_BASE_TAG_REGEX.test(existingStr)) {
    return existingStr.replace(REMEDIAL_BASE_TAG_REGEX, tag);
  }
  const trimmed = existingStr.trim();
  return trimmed ? `${trimmed} ${tag}` : tag;
}

export function stripRemedialBaseScoreTag(catatanPengawas?: string | null): string {
  return String(catatanPengawas || '')
    .replace(REMEDIAL_BASE_TAG_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function resolveTingkatFromKelas(
  kelasNama?: string | null,
  kelasTingkatByName?: Map<string, string> | Record<string, string> | null
): string {
  const norm = String(kelasNama || '').trim().toLowerCase();
  if (!norm) return '';

  if (kelasTingkatByName) {
    const mapped =
      kelasTingkatByName instanceof Map
        ? kelasTingkatByName.get(norm)
        : kelasTingkatByName[norm];
    if (mapped !== undefined && mapped !== null && String(mapped).trim() !== '') {
      const upperMapped = String(mapped).trim().toUpperCase();
      if (upperMapped === 'VII') return '7';
      if (upperMapped === 'VIII') return '8';
      if (upperMapped === 'IX') return '9';
      const digit = upperMapped.match(/([789])/);
      return digit ? digit[1] : upperMapped;
    }
  }

  const upper = norm.toUpperCase();
  if (/\bVIII\b/.test(upper) || upper.startsWith('VIII')) return '8';
  if (/\bVII\b/.test(upper) || upper.startsWith('VII')) return '7';
  if (/\bIX\b/.test(upper) || upper.startsWith('IX')) return '9';
  const m = upper.match(/\b([789])\b/) || upper.match(/^([789])/);
  return m ? m[1] : '';
}

function isActiveStudentMeta(siswa: any): boolean {
  if (!siswa || typeof siswa !== 'object') return true;
  if (typeof siswa.aktif === 'boolean') return siswa.aktif;
  const st = String(siswa.status_keaktifan || '').trim().toLowerCase();
  const kls = String(siswa.kelas || '').trim().toLowerCase();
  return (st === '' || st === 'aktif') && kls !== 'calon siswa';
}

export function countAnsweredQuestions(answersSource: any): number {
  if (!answersSource) return 0;
  if (Array.isArray(answersSource)) {
    let count = 0;
    for (const row of answersSource) {
      const val = String(row?.jawaban_siswa ?? row?.jawaban ?? '').trim();
      if (val !== '') count += 1;
    }
    return count;
  }
  if (answersSource instanceof Map) {
    let count = 0;
    answersSource.forEach((row: any) => {
      const val = String(row?.jawaban_siswa ?? row?.jawaban ?? '').trim();
      if (val !== '') count += 1;
    });
    return count;
  }
  if (typeof answersSource === 'object') {
    let count = 0;
    Object.values(answersSource).forEach((entry: any) => {
      const val =
        typeof entry === 'string'
          ? entry.trim()
          : String(entry?.jawaban_siswa ?? entry?.jawaban ?? '').trim();
      if (val !== '') count += 1;
    });
    return count;
  }
  return 0;
}

export function computeMinRegularPassingScoreFromRows({
  sesiRows = [],
  studentMetaById = null,
  kelasTingkatByName = null,
  targetKelas = '',
  targetTingkat = '',
  kkm = DEFAULT_CBT_KKM,
}: {
  sesiRows?: any[];
  studentMetaById?: Map<string, any> | Record<string, any> | null;
  kelasTingkatByName?: Map<string, string> | Record<string, string> | null;
  targetKelas?: string | null;
  targetTingkat?: string | null;
  kkm?: number;
} = {}): MinRegularPassingResult {
  const safeKkm = normalizeCbtKkm(kkm, DEFAULT_CBT_KKM);
  const normTargetKelas = String(targetKelas || '').trim().toLowerCase();
  const resolvedTargetTingkat =
    String(targetTingkat || '').trim() ||
    resolveTingkatFromKelas(targetKelas, kelasTingkatByName);

  const rombelScores: number[] = [];
  const angkatanScores: number[] = [];
  const jadwalScores: number[] = [];

  for (const row of sesiRows || []) {
    if (!row) continue;
    if (String(row.status || '').trim().toLowerCase() !== 'selesai') continue;
    if (Boolean(row.is_remedial) || Boolean(row.is_susulan)) continue;

    const rawNilai = row.nilai_akhir;
    if (rawNilai === null || rawNilai === undefined || rawNilai === '') continue;
    const nilai = Number(rawNilai);
    if (!Number.isFinite(nilai) || nilai < safeKkm) continue;

    const sId = String(row.siswa_id ?? '');
    const meta =
      studentMetaById instanceof Map
        ? studentMetaById.get(sId)
        : studentMetaById && typeof studentMetaById === 'object'
        ? studentMetaById[sId]
        : null;

    if (meta && !isActiveStudentMeta(meta)) continue;
    if (!meta && row.data_siswa && !isActiveStudentMeta(row.data_siswa)) continue;

    const rowKelas = String(
      row.kelas_nama ?? row.kelas ?? meta?.kelas ?? row.data_siswa?.kelas ?? ''
    )
      .trim()
      .toLowerCase();
    const rowTingkat =
      String(row.tingkat ?? meta?.tingkat ?? '').trim() ||
      resolveTingkatFromKelas(rowKelas, kelasTingkatByName);

    jadwalScores.push(nilai);
    if (normTargetKelas && rowKelas === normTargetKelas) {
      rombelScores.push(nilai);
    }
    if (resolvedTargetTingkat && rowTingkat === resolvedTargetTingkat) {
      angkatanScores.push(nilai);
    }
  }

  if (rombelScores.length > 0) {
    return {
      minPassingScore: round2(Math.min(...rombelScores)),
      scope: 'rombel',
      sampleCount: rombelScores.length,
    };
  }
  if (angkatanScores.length > 0) {
    return {
      minPassingScore: round2(Math.min(...angkatanScores)),
      scope: 'angkatan',
      sampleCount: angkatanScores.length,
    };
  }
  if (jadwalScores.length > 0) {
    return {
      minPassingScore: round2(Math.min(...jadwalScores)),
      scope: 'jadwal',
      sampleCount: jadwalScores.length,
    };
  }
  return {
    minPassingScore: null,
    scope: 'none',
    sampleCount: 0,
  };
}

export async function fetchRegularPassingContextForJadwals(
  supabaseClient: any,
  jadwalIds: Array<number | string> = []
): Promise<RegularPassingBatchContext> {
  const uniqueJadwalIds = Array.from(
    new Set((jadwalIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
  );
  const sesiRowsByJadwal = new Map<string, any[]>();
  const studentMetaById = new Map<string, { kelas: string; tingkat: string; aktif: boolean }>();
  const kelasTingkatByName = new Map<string, string>();

  if (!supabaseClient || uniqueJadwalIds.length === 0) {
    return { sesiRowsByJadwal, studentMetaById, kelasTingkatByName };
  }

  try {
    const [{ data: finishedRows }, { data: allKelasRows }] = await Promise.all([
      supabaseClient
        .from('cbt_sesi_siswa')
        .select('id, jadwal_id, siswa_id, status, nilai_akhir, is_remedial, is_susulan')
        .in('jadwal_id', uniqueJadwalIds)
        .eq('status', 'selesai'),
      supabaseClient.from('data_kelas').select('nama_kelas, tingkat'),
    ]);

    (allKelasRows || []).forEach((k: any) => {
      const key = String(k?.nama_kelas || '').trim().toLowerCase();
      if (key && k?.tingkat !== undefined && k?.tingkat !== null) {
        kelasTingkatByName.set(key, String(k.tingkat));
      }
    });

    const regularRows = (finishedRows || []).filter(
      (r: any) => !Boolean(r?.is_remedial) && !Boolean(r?.is_susulan)
    );
    const siswaIds = Array.from(
      new Set(regularRows.map((r: any) => Number(r.siswa_id)).filter((id: number) => Number.isFinite(id) && id > 0))
    );

    if (siswaIds.length > 0) {
      const { data: siswaRows } = await supabaseClient
        .from('data_siswa')
        .select('id, kelas, status_keaktifan')
        .in('id', siswaIds);
      (siswaRows || []).forEach((s: any) => {
        const kelas = String(s?.kelas || '').trim();
        studentMetaById.set(String(s.id), {
          kelas,
          tingkat: resolveTingkatFromKelas(kelas, kelasTingkatByName),
          aktif: isActiveStudentMeta(s),
        });
      });
    }

    regularRows.forEach((r: any) => {
      const jKey = String(r.jadwal_id);
      if (!sesiRowsByJadwal.has(jKey)) sesiRowsByJadwal.set(jKey, []);
      sesiRowsByJadwal.get(jKey)!.push(r);
    });
  } catch (_err) {
    // Fallback aman ke konteks kosong saat gangguan jaringan
  }

  return { sesiRowsByJadwal, studentMetaById, kelasTingkatByName };
}

export async function fetchMinRegularPassingScore(
  supabaseClient: any,
  {
    jadwalId,
    siswaId = null,
    siswaKelas = '',
    kkm = DEFAULT_CBT_KKM,
  }: {
    jadwalId?: number | string | null;
    siswaId?: number | string | null;
    siswaKelas?: string | null;
    kkm?: number;
  } = {}
): Promise<MinRegularPassingResult> {
  const numJadwalId = Number(jadwalId);
  if (!supabaseClient || !Number.isFinite(numJadwalId) || numJadwalId <= 0) {
    return { minPassingScore: null, scope: 'none', sampleCount: 0 };
  }

  const ctx = await fetchRegularPassingContextForJadwals(supabaseClient, [numJadwalId]);
  let resolvedKelas = String(siswaKelas || '').trim();
  if (!resolvedKelas && siswaId) {
    const cachedMeta = ctx.studentMetaById.get(String(siswaId));
    if (cachedMeta?.kelas) {
      resolvedKelas = cachedMeta.kelas;
    } else {
      try {
        const { data: sRow } = await supabaseClient
          .from('data_siswa')
          .select('kelas')
          .eq('id', siswaId)
          .maybeSingle();
        if (sRow?.kelas) resolvedKelas = String(sRow.kelas).trim();
      } catch (_e) {}
    }
  }

  return computeMinRegularPassingScoreFromRows({
    sesiRows: ctx.sesiRowsByJadwal.get(String(numJadwalId)) || [],
    studentMetaById: ctx.studentMetaById,
    kelasTingkatByName: ctx.kelasTingkatByName,
    targetKelas: resolvedKelas,
    kkm,
  });
}

export function applyRemedialSusulanScoreRule({
  rawAverage = 0,
  fallbackScore = null,
  answeredCount = 1,
  kkm = DEFAULT_CBT_KKM,
  minPassingScore = null,
  minPassingScope = 'none',
  isRemedial = false,
  isSusulan = false,
  baseScore = null,
}: {
  rawAverage?: number | string;
  fallbackScore?: number | string | null;
  answeredCount?: number;
  kkm?: number;
  minPassingScore?: number | string | null;
  minPassingScope?: MinPassingScope;
  isRemedial?: boolean;
  isSusulan?: boolean;
  baseScore?: number | string | null;
} = {}): RemedialSusulanScoreResult {
  const safeKkm = normalizeCbtKkm(kkm, DEFAULT_CBT_KKM);
  const clampedRaw = Math.min(100, Math.max(0, Number.isFinite(Number(rawAverage)) ? Number(rawAverage) : 0));
  const hasBase =
    baseScore !== null &&
    baseScore !== undefined &&
    baseScore !== '' &&
    Number.isFinite(Number(baseScore));
  const safeBase = hasBase ? round2(Number(baseScore)) : null;

  if (!isRemedial && !isSusulan) {
    const plain =
      fallbackScore !== null && fallbackScore !== undefined && Number.isFinite(Number(fallbackScore))
        ? round2(Number(fallbackScore))
        : round2(clampedRaw);
    return {
      finalScore: plain,
      rawAverage: round2(clampedRaw),
      lowerBound: null,
      upperBound: null,
      minPassingScore: null,
      minPassingScope: 'none',
      kkm: safeKkm,
      baseScore: safeBase,
      zeroAnswersFallback: false,
      keptBaseScore: false,
      appliedCompression: false,
    };
  }

  const safeAnsweredCount = Number.isFinite(Number(answeredCount)) ? Number(answeredCount) : 0;
  if (safeAnsweredCount <= 0) {
    const fallbackZeroScore = isRemedial && safeBase !== null ? safeBase : 0;
    return {
      finalScore: fallbackZeroScore,
      rawAverage: round2(clampedRaw),
      lowerBound: null,
      upperBound: null,
      minPassingScore:
        minPassingScore !== null && minPassingScore !== undefined && Number.isFinite(Number(minPassingScore))
          ? round2(Number(minPassingScore))
          : null,
      minPassingScope,
      kkm: safeKkm,
      baseScore: safeBase,
      zeroAnswersFallback: true,
      keptBaseScore: Boolean(isRemedial && safeBase !== null),
      appliedCompression: false,
    };
  }

  const hasMinPass =
    minPassingScore !== null &&
    minPassingScore !== undefined &&
    minPassingScore !== '' &&
    Number.isFinite(Number(minPassingScore));
  const minPass = hasMinPass ? round2(Number(minPassingScore)) : null;

  let lowerBound: number;
  let upperBound: number;
  if (minPass === null) {
    lowerBound = Math.min(100, round2(safeKkm + 0.5));
    upperBound = 100;
  } else if (minPass <= safeKkm) {
    lowerBound = round2(safeKkm);
    upperBound = round2(safeKkm);
  } else {
    const gap = minPass - safeKkm;
    lowerBound =
      gap > 0.5
        ? round2(safeKkm + 0.5)
        : Math.min(minPass, round2(safeKkm + Math.max(0.01, gap * 0.25)));
    upperBound = minPass;
  }

  const mappedRaw = lowerBound + ((upperBound - lowerBound) / 100) * clampedRaw;
  const compressed = Math.min(upperBound, Math.max(lowerBound, round2(mappedRaw)));
  const keptBaseScore = Boolean(
    isRemedial && safeBase !== null && safeBase > compressed && safeBase <= upperBound
  );
  const finalScore = keptBaseScore ? safeBase! : compressed;

  return {
    finalScore,
    rawAverage: round2(clampedRaw),
    lowerBound,
    upperBound,
    minPassingScore: minPass,
    minPassingScope,
    kkm: safeKkm,
    baseScore: safeBase,
    zeroAnswersFallback: false,
    keptBaseScore,
    appliedCompression: true,
  };
}

export function applyRemedialScoreCap({
  rawRemedialScore,
  baseScore = null,
  kkm = DEFAULT_CBT_KKM,
  minPassingScore = null,
  answeredCount = 1,
}: {
  rawRemedialScore: number | string;
  baseScore?: number | string | null;
  kkm?: number;
  minPassingScore?: number | string | null;
  answeredCount?: number;
}) {
  const res = applyRemedialSusulanScoreRule({
    rawAverage: rawRemedialScore,
    answeredCount,
    kkm,
    minPassingScore,
    isRemedial: true,
    isSusulan: false,
    baseScore,
  });
  return {
    ...res,
    rawRemedialScore: res.rawAverage,
    wasCappedToKkm: res.upperBound !== null && res.rawAverage > res.upperBound,
  };
}
