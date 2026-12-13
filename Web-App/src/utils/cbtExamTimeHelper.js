import { getLocalDate, getOperationalDate } from './dateUtils';

/**
 * Helper terpusat logika jadwal & waktu ujian CBT (Web-App & Mobile-App 100% sinkron).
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

/**
 * Mengurai flag waktu mulai & selesai fleksibel secara kompatibel mundur
 * terhadap kolom baru (`waktu_mulai_fleksibel`, `waktu_selesai_fleksibel`) maupun kolom lama.
 */
export function resolveExamTimeFlags(rawSettings) {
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

/**
 * Menggabungkan pengaturan default dengan baris mentah dari Supabase (`cbt_pengaturan_ujian`)
 * tanpa kehilangan kompatibilitas mundur apabila kolom baru belum ditambahkan di database.
 */
export function mergeExamTimeSettings(defaultSettings, rawDbRow) {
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

/**
 * Membentuk timestamp lokal (ms) dari `tanggal_ujian` ('YYYY-MM-DD') + jam ('HH:mm' atau 'HH:mm:ss').
 * Membandingkan timestamp asli mencegah bug pada jendela 18:00-23:59 (setelah pergantian hari 18.00 WIB).
 */
export function buildExamDateTimeMs(tanggalUjian, timeStr) {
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

/**
 * Tanggal operasional aktif hari ini ('YYYY-MM-DD') dengan aturan pergantian hari pukul 18.00 WIB.
 */
export function getExamOperationalDateStr() {
  return getLocalDate();
}

/**
 * Mengevaluasi status akses waktu suatu jadwal ujian untuk siswa yang belum memulai sesi
 * serta apakah ujian yang sedang berjalan harus diputus serentak pada `jam_selesai`.
 */
export function evaluateExamScheduleWindow(jadwal, rawSettings, nowDate = new Date()) {
  const { waktuMulaiFleksibel, waktuSelesaiFleksibel } = resolveExamTimeFlags(rawSettings);
  const operationalTodayStr = getExamOperationalDateStr();
  const jadwalDateStr = jadwal?.tanggal_ujian ? String(jadwal.tanggal_ujian).slice(0, 10) : '';
  const isOperationalDayMatch = !jadwalDateStr || jadwalDateStr === operationalTodayStr;

  const nowMs = nowDate.getTime();
  const examStartMs = buildExamDateTimeMs(jadwalDateStr, jadwal?.jam_mulai);
  const examEndMs = buildExamDateTimeMs(jadwalDateStr, jadwal?.jam_selesai);

  const jamMulaiLabel = jadwal?.jam_mulai ? String(jadwal.jam_mulai).slice(0, 5) : null;
  const jamSelesaiLabel = jadwal?.jam_selesai ? String(jadwal.jam_selesai).slice(0, 5) : null;

  // 1. Sebelum jam_mulai (akurat bahkan saat jadwal H+1 sudah tampil pukul 18:00-23:59)
  const isBeforeStart = Boolean(!waktuMulaiFleksibel && examStartMs !== null && nowMs < examStartMs);

  // 2. Setelah jam_selesai (Opsi B: hanya boleh masuk setelah jam_selesai bila KEDUA fleksibel aktif)
  const allowEntryAfterEnd = waktuMulaiFleksibel && waktuSelesaiFleksibel;
  const isAfterEnd = Boolean(!allowEntryAfterEnd && examEndMs !== null && nowMs > examEndMs);

  // 3. Apakah ujian yang sedang berjalan wajib selesai otomatis tepat saat jam_selesai tiba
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

/**
 * Menentukan tanggal hari operasional ('YYYY-MM-DD') tempat sesi ujian siswa dimulai.
 * Berpatokan pada `sesi.waktu_mulai` (aturan pergantian hari 18.00 WIB) agar walau
 * `jadwal.tanggal_ujian` digeser ke hari lain untuk susulan/remedial, sesi lama tetap
 * mengikuti hari pelaksanaannya sendiri.
 */
export function getSessionOperationalDateStr(sesi, jadwal) {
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
export function resolveSessionFinishDeadline(sesi, jadwal, rawSettings, nowDate = new Date()) {
  const { waktuMulaiFleksibel, waktuSelesaiFleksibel } = resolveExamTimeFlags(rawSettings);
  const sessionOpDateStr = getSessionOperationalDateStr(sesi, jadwal);
  const opDayCutoffMs = buildExamDateTimeMs(sessionOpDateStr, '18:00:00');

  let deadlineMs = opDayCutoffMs;
  let mode = 'flexible_day_rollover';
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
