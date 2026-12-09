/**
 * Helper terpusat untuk pengelompokan jenis soal CBT (Pilihan Ganda, Jawaban Singkat, Esai),
 * kebijakan jenis soal aktif dari Pengaturan Ujian, aturan batas jumlah kata
 * (Jawaban Singkat maks. N-1 kata vs Esai min. N kata), dan penomoran ulang otomatis 1..N per jenis soal.
 * Sinkron 100% antara Web-App dan Mobile-App.
 */

export const CBT_SOAL_SECTIONS = [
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

const SECTION_LETTERS = ['A', 'B', 'C'];

export function normalizeJenisSoal(rawJenis) {
  const val = String(rawJenis || 'pg').trim().toLowerCase();
  if (val === 'pg' || val.includes('pilihan') || val.includes('ganda')) return 'pg';
  if (val === 'isian' || val.includes('singkat') || val.includes('isian')) return 'isian';
  if (val === 'esai' || val.includes('essay') || val.includes('uraian')) return 'esai';
  return 'pg';
}

export function getSoalSectionMeta(rawJenis) {
  const key = normalizeJenisSoal(rawJenis);
  return CBT_SOAL_SECTIONS.find((s) => s.key === key) || CBT_SOAL_SECTIONS[0];
}

/**
 * Mengurai kebijakan jenis soal aktif & ambang batas kata dari baris `cbt_pengaturan_ujian`.
 * - Minimal 1 jenis soal selalu aktif (fallback ke PG bila ketiganya false).
 * - `minEsaiWords` di-clamp pada 2..50 (default 5 kata).
 * - `maxIsianWords` selalu otomatis `minEsaiWords - 1` (default 4 kata).
 */
export function resolveSoalPolicySettings(rawSettings) {
  let allowPg = rawSettings?.izinkan_soal_pg !== false;
  let allowIsian = rawSettings?.izinkan_soal_isian !== false;
  let allowEsai = rawSettings?.izinkan_soal_esai !== false;

  if (!allowPg && !allowIsian && !allowEsai) {
    allowPg = true;
  }

  const parsedMin = parseInt(rawSettings?.minimal_kata_esai, 10);
  const minEsaiWords = Number.isNaN(parsedMin) ? 5 : Math.max(2, Math.min(50, parsedMin));
  const maxIsianWords = Math.max(1, minEsaiWords - 1);
  // Keringanan otomatis: jika Jawaban Singkat dinonaktifkan panitia, minimal kata Esai dilonggarkan jadi 1 kata
  const isEsaiMinRelaxed = !allowIsian;
  const effectiveMinEsaiWords = isEsaiMinRelaxed ? 1 : minEsaiWords;

  const allowedTypes = [];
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

export function isJenisSoalAllowed(rawJenis, rawPolicy) {
  const policy = resolveSoalPolicySettings(rawPolicy);
  const key = normalizeJenisSoal(rawJenis);
  return policy.allowedTypes.includes(key);
}

/**
 * Membersihkan tag HTML & entitas standar sebelum menghitung jumlah kata.
 */
export function stripHtmlForWordCount(rawText) {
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

function isWordToken(token) {
  if (!token) return false;
  try {
    return /[\p{L}\p{N}]/u.test(token);
  } catch (_e) {
    return /[A-Za-z0-9\u00C0-\u024F\u0600-\u06FF]/.test(token);
  }
}

/**
 * Menghitung jumlah kata bermakna (huruf Latin/Arab/Unicode atau angka).
 * Tanda baca berdiri sendiri (mis. "+", "=", ":", "-") tidak dihitung sebagai kata.
 */
export function countPlainWords(rawText) {
  const plain = stripHtmlForWordCount(rawText);
  if (!plain) return 0;
  const tokens = plain.split(/\s+/).filter(Boolean);
  let count = 0;
  for (const tok of tokens) {
    if (isWordToken(tok)) count += 1;
  }
  return count;
}

/**
 * Memisahkan beberapa alternatif kunci jawaban singkat (dipisah koma, titik koma, atau pipa).
 */
export function splitIsianAlternatives(rawKunci) {
  return String(rawKunci || '')
    .split(/[,;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Validasi tegas untuk guru (Bank Soal, Import, AI) terhadap batas kata Jawaban Singkat vs Esai.
 * - Jawaban Singkat: setiap alternatif kunci jawaban wajib <= maxIsianWords (< minEsaiWords).
 * - Esai / Uraian: rubrik / pedoman jawaban wajib >= minEsaiWords.
 */
export function validateGuruSoalByWordPolicy(jenisSoal, kunciJawaban, rubrikEsai, rawPolicy) {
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

  // Esai / Uraian (menggunakan effectiveMinEsaiWords: 1 kata bila Jawaban Singkat dimatikan, selain itu minEsaiWords)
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

/**
 * Membatasi input teks jawaban singkat siswa agar tidak melebihi `maxWords` kata,
 * sambil tetap menjaga kenyamanan mengetik huruf pada kata terakhir atau menghapus teks.
 */
export function enforceMaxWordsInput(rawText, maxWords) {
  const str = String(rawText ?? '');
  const limit = Math.max(1, parseInt(maxWords, 10) || 4);
  if (!str) {
    return { text: '', exceeded: false, wordCount: 0 };
  }

  const regex = /\S+/g;
  let match;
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

/**
 * Menyaring daftar soal ujian siswa berdasarkan jenis soal yang diaktifkan di Pengaturan Ujian.
 * Pengaman: bila hasil filter kosong (0 soal), kembalikan daftar asli agar ujian tidak lumpuh.
 */
export function filterExamQuestionsByPolicy(rawSoals = [], rawPolicy) {
  const list = Array.isArray(rawSoals) ? rawSoals : [];
  if (list.length === 0) return list;
  const policy = resolveSoalPolicySettings(rawPolicy);
  const filtered = list.filter((s) => policy.allowedTypes.includes(normalizeJenisSoal(s?.jenis_soal)));
  return filtered.length > 0 ? filtered : list;
}

/**
 * Mengelompokkan daftar soal berdasarkan jenis soal (PG -> Jawaban Singkat -> Esai),
 * mengurutkan per kelompok, memberi `displayNomor` 1..N per jenis soal,
 * serta kode Bagian dinamis (A, B, C) tanpa melompat huruf.
 */
export function groupAndNormalizeSoalList(rawList = [], rawPolicy = null) {
  const buckets = { pg: [], isian: [], esai: [] };
  const policy = rawPolicy ? resolveSoalPolicySettings(rawPolicy) : null;

  (rawList || []).forEach((item) => {
    const key = normalizeJenisSoal(item?.jenis_soal);
    buckets[key].push(item);
  });

  const sortByOrder = (a, b) => {
    const na = Number(a?.nomor_urut) || 0;
    const nb = Number(b?.nomor_urut) || 0;
    if (na !== nb) return na - nb;
    return (Number(a?.id) || 0) - (Number(b?.id) || 0);
  };

  // Tentukan huruf Bagian dinamis (A, B, C) untuk kelompok yang terisi (atau diizinkan)
  const dynamicCodeMap = {};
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

  const orderedList = [];
  const groups = [];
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

/**
 * Membangun grup jenis soal dari daftar soal ujian siswa yang sudah diurutkan/diacak per jenis,
 * tanpa mengubah urutan acak siswa, sambil menetapkan nomor 1..N mandiri & huruf Bagian dinamis (A, B, C).
 */
export function annotateExamQuestionsBySection(orderedExamList = []) {
  const countsByType = { pg: 0, isian: 0, esai: 0 };
  (orderedExamList || []).forEach((s) => {
    const k = normalizeJenisSoal(s?.jenis_soal);
    countsByType[k] += 1;
  });

  const dynamicCodeMap = {};
  let letterIdx = 0;
  CBT_SOAL_SECTIONS.forEach((sec) => {
    if (countsByType[sec.key] > 0) {
      dynamicCodeMap[sec.key] = SECTION_LETTERS[letterIdx] || sec.code;
      letterIdx += 1;
    }
  });

  const runningByType = { pg: 0, isian: 0, esai: 0 };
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

/**
 * Mengelompokkan daftar soal ujian siswa (sudah ber-anotasi) menjadi grup section untuk
 * bar navigasi jenis soal dan drawer nomor soal, dengan kode Bagian dinamis berurutan (A, B, C).
 */
export function buildExamSectionGroups(annotatedExamList = []) {
  const byKey = { pg: [], isian: [], esai: [] };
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

/**
 * Mendapatkan nomor urut berikutnya (mandiri per jenis soal) saat menambah butir soal baru.
 */
export function getNextNomorUrutForJenis(soalList = [], jenisSoal = 'pg') {
  const targetKey = normalizeJenisSoal(jenisSoal);
  const count = (soalList || []).filter((s) => normalizeJenisSoal(s?.jenis_soal) === targetKey).length;
  return count + 1;
}

/**
 * Menata ulang `nomor_urut` pada tabel `cbt_soal` untuk suatu paket soal agar:
 * - Selalu berurutan rapat 1, 2, 3, ... tanpa celah (mis. hapus no. 15 -> 16 jadi 15, dst.)
 * - Mengulang dari nomor 1 untuk masing-masing jenis soal (PG, Jawaban Singkat, Esai).
 */
export async function renumberBankSoalByType(supabase, bankId, targetMove = null) {
  if (!bankId) return;
  try {
    const { data: allSoal, error } = await supabase
      .from('cbt_soal')
      .select('id, jenis_soal, nomor_urut')
      .eq('bank_soal_id', bankId)
      .order('nomor_urut', { ascending: true })
      .order('id', { ascending: true });

    if (error || !allSoal || allSoal.length === 0) return;

    const buckets = { pg: [], isian: [], esai: [] };
    allSoal.forEach((row) => {
      const k = normalizeJenisSoal(row.jenis_soal);
      buckets[k].push(row);
    });

    const updates = [];

    CBT_SOAL_SECTIONS.forEach(({ key }) => {
      let list = [...buckets[key]].sort((a, b) => {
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
