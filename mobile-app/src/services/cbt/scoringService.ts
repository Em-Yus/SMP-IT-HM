/**
 * Service utilitas perhitungan nilai CBT SMP IT HM (Mobile App)
 * 
 * Aturan Perhitungan:
 * 1. Jika dalam paket ujian terdapat lebih dari 1 jenis soal (PG, Isian Singkat, Esai),
 *    maka nilai mentah skala 0 - 100 dihitung untuk masing-masing jenis soal aktif,
 *    lalu dirata-ratakan.
 * 2. Skema Konversi Nilai:
 *    - 'asli': Nilai mentah apa adanya (Skala Murni 0 - 100).
 *    - 'kkm': Siswa dengan nilai mentah 0 akan mendapatkan nilai pas KKM (default 75).
 *             Siswa benar semua mendapat 100. Rentang: KKM s/d 100 (Semua lulus).
 *    - 'kompres': Siswa dengan nilai mentah 0 mendapatkan nilai 10 poin di bawah KKM (default 65).
 *                 Siswa benar semua mendapat 100. Rentang: (KKM - 10) s/d 100.
 */

export type CbtSkemaKonversi = 'asli' | 'kkm' | 'kompres';

export const DEFAULT_CBT_KKM = 75;

export const SKEMA_KONVERSI_LABELS: Record<CbtSkemaKonversi, string> = {
  asli: 'Nilai Asli (0–100)',
  kkm: 'Di atas KKM (75–100)',
  kompres: 'Kompres (65–100)',
};

export function normalizeCbtKkm(val: any, fallback: number = DEFAULT_CBT_KKM): number {
  const num = Number(val);
  if (Number.isFinite(num) && num > 0 && num <= 100) {
    return num;
  }
  return fallback;
}

export function extractKkmAkademik(kkmSource: any, fallback: number = DEFAULT_CBT_KKM): number {
  if (kkmSource === null || kkmSource === undefined) return fallback;
  if (typeof kkmSource === 'number' || typeof kkmSource === 'string') {
    return normalizeCbtKkm(kkmSource, fallback);
  }
  if (Array.isArray(kkmSource)) {
    const valid = kkmSource.find(
      (row) => row && row.kkm_akademik !== null && row.kkm_akademik !== undefined && Number(row.kkm_akademik) > 0
    );
    return valid ? normalizeCbtKkm(valid.kkm_akademik, fallback) : fallback;
  }
  if (typeof kkmSource === 'object') {
    if ('kkm_akademik' in kkmSource) {
      return normalizeCbtKkm(kkmSource.kkm_akademik, fallback);
    }
    if ('kkm_mapel' in kkmSource) {
      return extractKkmAkademik(kkmSource.kkm_mapel, fallback);
    }
  }
  return fallback;
}

export async function fetchMapelKkm(
  supabaseClient: any,
  mapelId: any,
  fallback: number = DEFAULT_CBT_KKM
): Promise<number> {
  const numericMapelId = Number(mapelId);
  if (!supabaseClient || !Number.isFinite(numericMapelId) || numericMapelId <= 0) {
    return fallback;
  }
  try {
    const { data, error } = await supabaseClient
      .from('kkm_mapel')
      .select('kkm_akademik')
      .eq('id_mapel', numericMapelId)
      .order('id', { ascending: false })
      .limit(1);
    if (error || !data || data.length === 0) return fallback;
    return normalizeCbtKkm(data[0]?.kkm_akademik, fallback);
  } catch (_e) {
    return fallback;
  }
}

export async function fetchMapelKkmMap(
  supabaseClient: any,
  mapelIds: any[] = [],
  fallback: number = DEFAULT_CBT_KKM
): Promise<Record<string, number>> {
  const uniqueIds = Array.from(
    new Set(
      (mapelIds || [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  );
  const result: Record<string, number> = {};
  if (!supabaseClient || uniqueIds.length === 0) return result;
  try {
    const { data, error } = await supabaseClient
      .from('kkm_mapel')
      .select('id, id_mapel, kkm_akademik')
      .in('id_mapel', uniqueIds)
      .order('id', { ascending: false });
    if (error || !data) return result;
    data.forEach((row: any) => {
      const key = String(row.id_mapel);
      if (!(key in result) && row.kkm_akademik !== null && row.kkm_akademik !== undefined) {
        result[key] = normalizeCbtKkm(row.kkm_akademik, fallback);
      }
    });
    return result;
  } catch (_e) {
    return result;
  }
}

export function getCbtKompresFloor(kkm: number = DEFAULT_CBT_KKM): number {
  const numericKkm = normalizeCbtKkm(kkm, DEFAULT_CBT_KKM);
  return Math.max(0, numericKkm - 10);
}

export function getSkemaKonversiLabel(skema: any, kkm: number = DEFAULT_CBT_KKM): string {
  const numericKkm = normalizeCbtKkm(kkm, DEFAULT_CBT_KKM);
  const kompresFloor = getCbtKompresFloor(numericKkm);
  const normalized = normalizeCbtSkemaKonversi(skema) || 'asli';
  if (normalized === 'kkm') return `Di atas KKM (${numericKkm}–100)`;
  if (normalized === 'kompres') return `Kompres (${kompresFloor}–100)`;
  return 'Nilai Asli (0–100)';
}

export function normalizeCbtSkemaKonversi(val: any): CbtSkemaKonversi | null {
  const normalized = String(val || '').trim().toLowerCase();
  if (normalized === 'asli' || normalized === 'kkm' || normalized === 'kompres') {
    return normalized;
  }
  return null;
}

/**
 * Menentukan skema konversi nilai CBT dengan prioritas ketat:
 * Bank Soal aktual siswa -> Bank Soal terhubung jadwal -> Jadwal Ujian -> fallback 'asli'
 */
export function resolveCbtSkemaKonversi({
  bankSkema = null,
  jadwalBankSkema = null,
  jadwalSkema = null,
  fallback = 'asli',
}: {
  bankSkema?: any;
  jadwalBankSkema?: any;
  jadwalSkema?: any;
  fallback?: CbtSkemaKonversi;
} = {}): CbtSkemaKonversi {
  return (
    normalizeCbtSkemaKonversi(bankSkema) ||
    normalizeCbtSkemaKonversi(jadwalBankSkema) ||
    normalizeCbtSkemaKonversi(jadwalSkema) ||
    fallback
  );
}

export interface CalculateScoreParams {
  skorPg?: number;
  maxBobotPg?: number;
  countPg?: number;

  skorIsian?: number;
  maxBobotIsian?: number;
  countIsian?: number;

  skorEsai?: number;
  maxBobotEsai?: number;
  countEsai?: number;

  skemaKonversi?: 'asli' | 'kkm' | 'kompres' | string;
  kkm?: number;
}

export function calculateCbtFinalScore({
  skorPg = 0,
  maxBobotPg = 0,
  countPg = 0,

  skorIsian = 0,
  maxBobotIsian = 0,
  countIsian = 0,

  skorEsai = 0,
  maxBobotEsai = 0,
  countEsai = 0,

  skemaKonversi = 'asli',
  kkm = DEFAULT_CBT_KKM,
}: CalculateScoreParams) {
  const activeTypesPercentages: number[] = [];

  // 1. Pilihan Ganda (PG)
  if (countPg > 0 && maxBobotPg > 0) {
    const pctPg = Math.min(100, Math.max(0, (skorPg / maxBobotPg) * 100));
    activeTypesPercentages.push(pctPg);
  }

  // 2. Isian Singkat
  if (countIsian > 0 && maxBobotIsian > 0) {
    const pctIsian = Math.min(100, Math.max(0, (skorIsian / maxBobotIsian) * 100));
    activeTypesPercentages.push(pctIsian);
  }

  // 3. Esai
  if (countEsai > 0 && maxBobotEsai > 0) {
    const pctEsai = Math.min(100, Math.max(0, (skorEsai / maxBobotEsai) * 100));
    activeTypesPercentages.push(pctEsai);
  }

  // Hitung rata-rata persentase nilai mentah dari seluruh jenis soal yang ada
  let rawAverage = 0;
  if (activeTypesPercentages.length > 0) {
    const sum = activeTypesPercentages.reduce((acc, val) => acc + val, 0);
    rawAverage = sum / activeTypesPercentages.length;
  }

  // Terapkan Skema Konversi Nilai
  let finalScore = rawAverage;
  const numericKkm = normalizeCbtKkm(kkm, DEFAULT_CBT_KKM);

  if (skemaKonversi === 'kkm') {
    // Siswa nilai 0 -> KKM (75), nilai 100 -> 100
    const base = numericKkm;
    const span = 100 - base;
    finalScore = base + (span / 100) * rawAverage;
  } else if (skemaKonversi === 'kompres') {
    // Siswa nilai 0 -> KKM - 10 (65), nilai 100 -> 100
    const base = Math.max(0, numericKkm - 10);
    const span = 100 - base;
    finalScore = base + (span / 100) * rawAverage;
  } else {
    // 'asli' -> Skala Murni 0 - 100
    finalScore = rawAverage;
  }

  return {
    rawAverage: parseFloat(rawAverage.toFixed(2)),
    finalScore: parseFloat(finalScore.toFixed(2)),
    activeTypesCount: activeTypesPercentages.length,
    detailByType: {
      pg: countPg > 0 && maxBobotPg > 0 ? parseFloat(((skorPg / maxBobotPg) * 100).toFixed(2)) : null,
      isian: countIsian > 0 && maxBobotIsian > 0 ? parseFloat(((skorIsian / maxBobotIsian) * 100).toFixed(2)) : null,
      esai: countEsai > 0 && maxBobotEsai > 0 ? parseFloat(((skorEsai / maxBobotEsai) * 100).toFixed(2)) : null,
    },
  };
}
