import { getLocalDate, getOperationalDate } from './dateUtils';

/**
 * Helper terpusat logika jadwal & waktu ujian CBT (Mobile-App & Web-App 100% sinkron).
 *
 * Aturan Operasional Sekolah:
 * - Pergantian hari operasional terjadi pada pukul 18.00 WIB (melalui `getLocalDate()`).
 *   Artinya jadwal untuk tanggal D mulai tampil pada (D-1) pukul 18:00 hingga D pukul 17:59.
 * - Default Pengaturan sangat disiplin & ketat:
 *   1) `waktu_mulai_fleksibel = false`  -> siswa tidak boleh masuk sebelum `jam_mulai`.
 *   2) `waktu_selesai_fleksibel = false` -> akses ditutup pada `jam_selesai` & ujian yang sedang
 *      berjalan otomatis selesai serentak tepat pada `jam_selesai`.
 * - Aturan Opsi B untuk pintu masuk setelah `jam_selesai`:
 *   Siswa yang BELUM masuk hanya boleh masuk setelah `jam_selesai` apabila KEDUA toggle
 *   (`waktu_mulai_fleksibel` DAN `waktu_selesai_fleksibel`) sama-sama AKTIF (dan masih pada
 *   hari operasional tanggal ujian, yakni sebelum pergantian hari pukul 18.00 WIB).
 *   Jika `waktu_mulai_fleksibel = false` dan `waktu_selesai_fleksibel = true`, siswa tetap
 *   wajib masuk dalam rentang `jam_mulai` s.d. `jam_selesai`, namun setelah berhasil masuk
 *   ia tetap mendapat durasi penuh melewati `jam_selesai`.
 */

export const DEFAULT_CBT_TIME_SETTINGS = {
  waktu_mulai_fleksibel: false,
  waktu_selesai_fleksibel: false,
  waktu_fleksibel: false,
  waktu_selesai_tidak_fleksibel: true,
};

export interface ExamTimeFlags {
  waktuMulaiFleksibel: boolean;
  waktuSelesaiFleksibel: boolean;
}

export interface ExamScheduleWindowEvaluation extends ExamTimeFlags {
  operationalTodayStr: string;
  isOperationalDayMatch: boolean;
  isStrictFinishEnforced: boolean;
  examStartMs: number | null;
  examEndMs: number | null;
  jamMulaiLabel: string | null;
  jamSelesaiLabel: string | null;
  isBeforeStart: boolean;
  isAfterEnd: boolean;
}

export function resolveExamTimeFlags(rawSettings: any): ExamTimeFlags {
  if (!rawSettings || typeof rawSettings !== 'object') {
    return {
      waktuMulaiFleksibel: false,
      waktuSelesaiFleksibel: false,
    };
  }

  const waktuMulaiFleksibel =
    typeof rawSettings.waktu_mulai_fleksibel === 'boolean'
      ? rawSettings.waktu_mulai_fleksibel
      : Boolean(rawSettings.waktu_fleksibel);

  const waktuSelesaiFleksibel =
    typeof rawSettings.waktu_selesai_fleksibel === 'boolean'
      ? rawSettings.waktu_selesai_fleksibel
      : typeof rawSettings.waktu_selesai_tidak_fleksibel === 'boolean'
      ? !rawSettings.waktu_selesai_tidak_fleksibel
      : false;

  return {
    waktuMulaiFleksibel,
    waktuSelesaiFleksibel,
  };
}

export function mergeExamTimeSettings<T extends Record<string, any>>(
  defaultSettings: T,
  rawDbRow: any
): T & typeof DEFAULT_CBT_TIME_SETTINGS {
  if (!rawDbRow || typeof rawDbRow !== 'object') {
    return {
      ...defaultSettings,
      ...DEFAULT_CBT_TIME_SETTINGS,
    };
  }
  const flags = resolveExamTimeFlags(rawDbRow);
  return {
    ...defaultSettings,
    ...rawDbRow,
    waktu_mulai_fleksibel: flags.waktuMulaiFleksibel,
    waktu_selesai_fleksibel: flags.waktuSelesaiFleksibel,
    waktu_fleksibel: flags.waktuMulaiFleksibel,
    waktu_selesai_tidak_fleksibel: !flags.waktuSelesaiFleksibel,
  };
}

export function buildExamDateTimeMs(
  tanggalUjian?: string | null,
  timeStr?: string | null
): number | null {
  if (!tanggalUjian || !timeStr) return null;
  const datePart = String(tanggalUjian).slice(0, 10).split('-').map(Number);
  const timePart = String(timeStr).trim().split(':').map(Number);
  if (datePart.length !== 3 || datePart.some(Number.isNaN)) return null;
  if (timePart.length < 2 || Number.isNaN(timePart[0]) || Number.isNaN(timePart[1])) return null;
  const [y, m, d] = datePart;
  const hh = timePart[0];
  const mm = timePart[1];
  const ss = Number.isNaN(timePart[2]) ? 0 : timePart[2] || 0;
  const dt = new Date(y, m - 1, d, hh, mm, ss, 0);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

export function getExamOperationalDateStr(): string {
  return getLocalDate();
}

export function evaluateExamScheduleWindow(
  jadwal: any,
  rawSettings: any,
  nowDate: Date = new Date()
): ExamScheduleWindowEvaluation {
  const { waktuMulaiFleksibel, waktuSelesaiFleksibel } = resolveExamTimeFlags(rawSettings);
  const operationalTodayStr = getExamOperationalDateStr();
  const jadwalDateStr = jadwal?.tanggal_ujian ? String(jadwal.tanggal_ujian).slice(0, 10) : '';
  const isOperationalDayMatch = !jadwalDateStr || jadwalDateStr === operationalTodayStr;

  const nowMs = nowDate.getTime();
  const examStartMs = buildExamDateTimeMs(jadwalDateStr, jadwal?.jam_mulai);
  const examEndMs = buildExamDateTimeMs(jadwalDateStr, jadwal?.jam_selesai);

  const jamMulaiLabel = jadwal?.jam_mulai ? String(jadwal.jam_mulai).slice(0, 5) : null;
  const jamSelesaiLabel = jadwal?.jam_selesai ? String(jadwal.jam_selesai).slice(0, 5) : null;

  const isBeforeStart = Boolean(!waktuMulaiFleksibel && examStartMs !== null && nowMs < examStartMs);
  const allowEntryAfterEnd = waktuMulaiFleksibel && waktuSelesaiFleksibel;
  const isAfterEnd = Boolean(!allowEntryAfterEnd && examEndMs !== null && nowMs > examEndMs);
  const isStrictFinishEnforced = !waktuSelesaiFleksibel;

  return {
    operationalTodayStr,
    isOperationalDayMatch,
    waktuMulaiFleksibel,
    waktuSelesaiFleksibel,
    isStrictFinishEnforced,
    examStartMs,
    examEndMs,
    jamMulaiLabel,
    jamSelesaiLabel,
    isBeforeStart,
    isAfterEnd,
  };
}

export interface SessionFinishDeadlineEvaluation {
  sessionOpDateStr: string;
  waktuMulaiFleksibel: boolean;
  waktuSelesaiFleksibel: boolean;
  mode: 'flexible_day_rollover' | 'strict_schedule_end';
  opDayCutoffMs: number | null;
  deadlineMs: number | null;
  deadlineIso: string;
  isExpired: boolean;
}

/**
 * Menentukan tanggal hari operasional ('YYYY-MM-DD') tempat sesi ujian siswa dimulai.
 * Berpatokan pada `sesi.waktu_mulai` (aturan pergantian hari 18.00 WIB).
 */
export function getSessionOperationalDateStr(sesi: any, jadwal?: any): string {
  const rawStart = sesi?.waktu_mulai || sesi?.created_at;
  if (rawStart) {
    const dt = new Date(rawStart);
    if (!Number.isNaN(dt.getTime())) {
      const op = getOperationalDate(dt);
      return getLocalDate(op);
    }
  }
  if (jadwal?.tanggal_ujian) {
    return String(jadwal.tanggal_ujian).slice(0, 10);
  }
  return getExamOperationalDateStr();
}

/**
 * Menghitung batas waktu penyelesaian otomatis untuk satu sesi siswa yang sudah login:
 * - Jika `waktu_selesai_fleksibel = true`  -> selesai maksimal pukul 18.00 WIB pada hari operasional sesi dimulai.
 * - Jika `waktu_selesai_fleksibel = false` -> selesai serentak tepat pada `jam_selesai` jadwal di hari operasional sesi dimulai.
 */
export function resolveSessionFinishDeadline(
  sesi: any,
  jadwal: any,
  rawSettings: any,
  nowDate: Date = new Date()
): SessionFinishDeadlineEvaluation {
  const { waktuMulaiFleksibel, waktuSelesaiFleksibel } = resolveExamTimeFlags(rawSettings);
  const sessionOpDateStr = getSessionOperationalDateStr(sesi, jadwal);
  const opDayCutoffMs = buildExamDateTimeMs(sessionOpDateStr, '18:00:00');

  let deadlineMs: number | null = opDayCutoffMs;
  let mode: 'flexible_day_rollover' | 'strict_schedule_end' = 'flexible_day_rollover';
  const isSpecialMakeupSession = Boolean(sesi?.is_remedial || sesi?.is_susulan);

  if (!waktuSelesaiFleksibel && !isSpecialMakeupSession) {
    mode = 'strict_schedule_end';
    const strictEndMs = buildExamDateTimeMs(sessionOpDateStr, jadwal?.jam_selesai);
    if (strictEndMs !== null) {
      deadlineMs = strictEndMs;
    } else {
      const startMs = sesi?.waktu_mulai ? new Date(sesi.waktu_mulai).getTime() : NaN;
      const durasiMenit = Number(jadwal?.durasi_menit || 0);
      if (!Number.isNaN(startMs) && durasiMenit > 0) {
        const durEndMs = startMs + durasiMenit * 60 * 1000;
        deadlineMs = opDayCutoffMs !== null ? Math.min(durEndMs, opDayCutoffMs) : durEndMs;
      } else {
        deadlineMs = opDayCutoffMs;
      }
    }
  }

  const nowMs = nowDate.getTime();
  const isExpired = Boolean(deadlineMs !== null && nowMs >= deadlineMs);
  const deadlineIso =
    deadlineMs !== null ? new Date(deadlineMs).toISOString() : nowDate.toISOString();

  return {
    sessionOpDateStr,
    waktuMulaiFleksibel,
    waktuSelesaiFleksibel,
    mode,
    opDayCutoffMs,
    deadlineMs,
    deadlineIso,
    isExpired,
  };
}
