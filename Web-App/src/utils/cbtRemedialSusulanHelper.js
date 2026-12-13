import { DEFAULT_CBT_KKM, normalizeCbtKkm } from '../services/cbt/scoringService.js';

const REMEDIAL_BASE_TAG_REGEX = /\[REMEDIAL_BASE:([0-9]+(?:\.[0-9]+)?)\]/i;

const round2 = (num) => Math.round((Number(num) || 0) * 100) / 100;

/**
 * Mengurai status aktif tombol Remedial & Susulan pada jadwal CBT.
 * Mendukung baik encoding pada `cbt_jadwal_ujian.status` ('remedial', 'susulan', 'remedial_susulan')
 * maupun kolom boolean terpisah (`buka_remedial`, `buka_susulan`) bila tersedia.
 */
export function resolveJadwalRemedialSusulanFlags(jadwal) {
  if (!jadwal || typeof jadwal !== 'object') {
    return { bukaRemedial: false, bukaSusulan: false };
  }

  const rawStatus = String(jadwal.status || '').trim().toLowerCase();
  const statusRemedial = rawStatus === 'remedial' || rawStatus === 'remedial_susulan';
  const statusSusulan = rawStatus === 'susulan' || rawStatus === 'remedial_susulan';

  const bukaRemedial =
    typeof jadwal.buka_remedial === 'boolean' ? jadwal.buka_remedial || statusRemedial : statusRemedial;
  const bukaSusulan =
    typeof jadwal.buka_susulan === 'boolean' ? jadwal.buka_susulan || statusSusulan : statusSusulan;

  return { bukaRemedial, bukaSusulan };
}

/**
 * Mengodekan pasangan flag { bukaRemedial, bukaSusulan } ke kolom `cbt_jadwal_ujian.status`.
 */
export function encodeJadwalRemedialSusulanStatus({ bukaRemedial = false, bukaSusulan = false } = {}) {
  if (bukaRemedial && bukaSusulan) return 'remedial_susulan';
  if (bukaRemedial) return 'remedial';
  if (bukaSusulan) return 'susulan';
  return 'terjadwal';
}

/**
 * Membaca nilai awal siswa sebelum remedial dari tag terstruktur `[REMEDIAL_BASE:xx.xx]`
 * pada kolom `cbt_sesi_siswa.catatan_pengawas`.
 */
export function extractRemedialBaseScore(catatanPengawas) {
  if (!catatanPengawas) return null;
  const m = String(catatanPengawas).match(REMEDIAL_BASE_TAG_REGEX);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) ? num : null;
}

/**
 * Menyimpan / mempertahankan nilai awal tertinggi siswa di `catatan_pengawas`
 * tanpa menghapus catatan pengawas lain yang sudah ada.
 */
export function upsertRemedialBaseScoreTag(catatanPengawas, currentScore) {
  const existingStr = String(catatanPengawas || '');
  const existingBase = extractRemedialBaseScore(existingStr);
  const parsedCurrent = Number(currentScore);
  const safeCurrent = Number.isFinite(parsedCurrent) ? parsedCurrent : 0;
  const bestBase =
    existingBase !== null ? Math.max(existingBase, safeCurrent) : safeCurrent;
  const tag = `[REMEDIAL_BASE:${Number(bestBase.toFixed(2))}]`;

  if (REMEDIAL_BASE_TAG_REGEX.test(existingStr)) {
    return existingStr.replace(REMEDIAL_BASE_TAG_REGEX, tag);
  }
  const trimmed = existingStr.trim();
  return trimmed ? `${trimmed} ${tag}` : tag;
}

/**
 * Menghapus tag internal `[REMEDIAL_BASE:...]` saat menampilkan catatan pengawas ke UI.
 */
export function stripRemedialBaseScoreTag(catatanPengawas) {
  return String(catatanPengawas || '')
    .replace(REMEDIAL_BASE_TAG_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Normalisasi tingkat kelas ('7' | '8' | '9' | '') dari nama kelas / master data_kelas.
 */
export function resolveTingkatFromKelas(kelasNama, kelasTingkatByName = null) {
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

function isActiveStudentMeta(siswa) {
  if (!siswa || typeof siswa !== 'object') return true;
  if (typeof siswa.aktif === 'boolean') return siswa.aktif;
  const st = String(siswa.status_keaktifan || '').trim().toLowerCase();
  const kls = String(siswa.kelas || '').trim().toLowerCase();
  return (st === '' || st === 'aktif') && kls !== 'calon siswa';
}

/**
 * Menghitung jumlah soal yang benar-benar dijawab (teks tidak kosong) dari map jawaban atau array baris jawaban DB.
 */
export function countAnsweredQuestions(answersSource) {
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
    answersSource.forEach((row) => {
      const val = String(row?.jawaban_siswa ?? row?.jawaban ?? '').trim();
      if (val !== '') count += 1;
    });
    return count;
  }
  if (typeof answersSource === 'object') {
    let count = 0;
    Object.values(answersSource).forEach((entry) => {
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

/**
 * Mencari nilai terkecil (`minPassingScore`) dari siswa aktif peserta UJIAN REGULER
 * (`status = 'selesai'`, bukan remedial, bukan susulan, `nilai_akhir >= kkm`).
 *
 * Prioritas lingkup pembanding:
 * 1. Rombel / Kelas siswa yang sama
 * 2. Tingkat / Angkatan yang sama (jika di rombelnya belum ada yang lulus reguler)
 * 3. Seluruh peserta pada Jadwal Ujian tersebut (jika di angkatannya juga belum ada)
 * 4. Jika belum ada satu pun siswa reguler yang lulus -> `{ minPassingScore: null, scope: 'none' }`
 */
export function computeMinRegularPassingScoreFromRows({
  sesiRows = [],
  studentMetaById = null,
  kelasTingkatByName = null,
  targetKelas = '',
  targetTingkat = '',
  kkm = DEFAULT_CBT_KKM,
} = {}) {
  const safeKkm = normalizeCbtKkm(kkm, DEFAULT_CBT_KKM);
  const normTargetKelas = String(targetKelas || '').trim().toLowerCase();
  const resolvedTargetTingkat =
    String(targetTingkat || '').trim() ||
    resolveTingkatFromKelas(targetKelas, kelasTingkatByName);

  const rombelScores = [];
  const angkatanScores = [];
  const jadwalScores = [];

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

/**
 * Mengambil konteks peserta ujian reguler yang sudah selesai secara batch untuk beberapa jadwal sekaligus
 * (digunakan pada auto-finalize maupun penyelesaian paksa pengawas agar hemat query).
 */
export async function fetchRegularPassingContextForJadwals(supabaseClient, jadwalIds = []) {
  const uniqueJadwalIds = Array.from(
    new Set((jadwalIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
  );
  const sesiRowsByJadwal = new Map();
  const studentMetaById = new Map();
  const kelasTingkatByName = new Map();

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

    (allKelasRows || []).forEach((k) => {
      const key = String(k?.nama_kelas || '').trim().toLowerCase();
      if (key && k?.tingkat !== undefined && k?.tingkat !== null) {
        kelasTingkatByName.set(key, String(k.tingkat));
      }
    });

    const regularRows = (finishedRows || []).filter(
      (r) => !Boolean(r?.is_remedial) && !Boolean(r?.is_susulan)
    );
    const siswaIds = Array.from(
      new Set(regularRows.map((r) => Number(r.siswa_id)).filter((id) => Number.isFinite(id) && id > 0))
    );

    if (siswaIds.length > 0) {
      const { data: siswaRows } = await supabaseClient
        .from('data_siswa')
        .select('id, kelas, status_keaktifan')
        .in('id', siswaIds);
      (siswaRows || []).forEach((s) => {
        const kelas = String(s?.kelas || '').trim();
        studentMetaById.set(String(s.id), {
          kelas,
          tingkat: resolveTingkatFromKelas(kelas, kelasTingkatByName),
          aktif: isActiveStudentMeta(s),
        });
      });
    }

    regularRows.forEach((r) => {
      const jKey = String(r.jadwal_id);
      if (!sesiRowsByJadwal.has(jKey)) sesiRowsByJadwal.set(jKey, []);
      sesiRowsByJadwal.get(jKey).push(r);
    });
  } catch (_err) {
    // Jika jaringan sedang terganggu, fallback aman ke konteks kosong
  }

  return { sesiRowsByJadwal, studentMetaById, kelasTingkatByName };
}

/**
 * Mengambil nilai terkecil siswa lulus reguler untuk satu siswa pada satu jadwal ujian.
 */
export async function fetchMinRegularPassingScore(
  supabaseClient,
  { jadwalId, siswaId = null, siswaKelas = '', kkm = DEFAULT_CBT_KKM } = {}
) {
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

/**
 * Aturan Nilai Akhir Remedial & Susulan SMP IT HM:
 * - Pengaman 0 jawaban: jika `answeredCount <= 0` -> Remedial kembali ke `baseScore` (atau 0), Susulan = 0.
 * - Jika minimal 1 soal dijawab (`answeredCount > 0`):
 *   Nilai mentah (`rawAverage` 0–100) dikompresi linear ke rentang `(KKM .. minPassingScore]`:
 *   - Normal (`minPassingScore > KKM`):
 *       batas_bawah = KKM + 0,5 (atau adaptif KKM + max(0,01; 25% × jarak) jika jarak <= 0,5)
 *       batas_atas  = minPassingScore
 *   - Jika `minPassingScore <= KKM` (ada siswa lulus reguler pas di angka KKM):
 *       batas_bawah = KKM, batas_atas = KKM -> nilai akhir = KKM
 *   - Jika `minPassingScore === null` (belum ada siswa reguler yang lulus):
 *       batas_bawah = min(100, KKM + 0,5), batas_atas = 100
 *   - Khusus Remedial: nilai akhir tidak akan lebih rendah dari nilai awal (`baseScore`).
 */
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
} = {}) {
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

  let lowerBound;
  let upperBound;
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
  const keptBaseScore = Boolean(isRemedial && safeBase !== null && safeBase > compressed && safeBase <= upperBound);
  const finalScore = keptBaseScore ? safeBase : compressed;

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

/**
 * Alias kompatibilitas untuk pembatasan nilai remedial sederhana.
 */
export function applyRemedialScoreCap({
  rawRemedialScore,
  baseScore = null,
  kkm = DEFAULT_CBT_KKM,
  minPassingScore = null,
  answeredCount = 1,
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
