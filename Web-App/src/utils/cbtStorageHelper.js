export const CBT_ASSETS_BUCKET = 'cbt_assets';

/**
 * Ekstrak path objek relatif di bucket `cbt_assets` dari URL publik/signed Supabase Storage.
 * Mengabaikan data URI (SVG AI), string kosong, atau URL eksternal lain.
 */
export function extractCbtAssetPath(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:')) return null;

  const match = trimmed.match(
    /\/storage\/v1\/object\/(?:(?:public|sign|authenticated)\/)?cbt_assets\/([^?#]+)/i
  );
  if (!match || !match[1]) return null;

  try {
    return decodeURIComponent(match[1]).replace(/^\/+/, '');
  } catch (_e) {
    return match[1].replace(/^\/+/, '');
  }
}

/**
 * Kumpulkan seluruh URL gambar (gambar pertanyaan + gambar opsi A-D) dari 1 objek butir soal DB.
 */
export function collectSoalImageUrls(soal) {
  if (!soal) return [];
  const urls = [];
  if (soal.gambar_url) urls.push(soal.gambar_url);

  let opsi = soal.opsi_jawaban;
  if (typeof opsi === 'string') {
    try {
      opsi = JSON.parse(opsi);
    } catch (_e) {
      opsi = null;
    }
  }

  if (Array.isArray(opsi)) {
    opsi.forEach((item) => {
      if (item && typeof item === 'object' && item.gambar_url) {
        urls.push(item.gambar_url);
      }
    });
  } else if (opsi && typeof opsi === 'object') {
    Object.values(opsi).forEach((val) => {
      if (val && typeof val === 'object' && val.gambar_url) {
        urls.push(val.gambar_url);
      }
    });
  }

  return urls;
}

/**
 * Kumpulkan seluruh URL gambar dari state form modal soal.
 */
export function collectFormImageUrls(form) {
  if (!form) return [];
  return [
    form.gambar_url,
    form.opsi_a_gambar,
    form.opsi_b_gambar,
    form.opsi_c_gambar,
    form.opsi_d_gambar,
  ].filter((u) => typeof u === 'string' && u.trim().length > 0);
}

/**
 * Hitung daftar URL lama/sementara yang harus dihapus setelah soal berhasil disimpan.
 * Formula: (initialUrls ∪ uploadedUrls) \ finalUrls
 */
export function computeUnusedUrlsOnSave(initialUrls = [], uploadedUrls = [], finalUrls = []) {
  const finalPaths = new Set(
    (finalUrls || []).map(extractCbtAssetPath).filter(Boolean)
  );
  const candidates = [...(initialUrls || []), ...(uploadedUrls || [])];
  const seen = new Set();
  const toRemove = [];

  candidates.forEach((u) => {
    const path = extractCbtAssetPath(u);
    if (path && !finalPaths.has(path) && !seen.has(path)) {
      seen.add(path);
      toRemove.push(u);
    }
  });

  return toRemove;
}

/**
 * Hitung daftar URL baru hasil upload di sesi modal yang harus dibersihkan ketika modal dibatalkan/ditutup.
 * Gambar lama yang sudah tersimpan di DB (initialUrls) tetap aman.
 * Formula: uploadedUrls \ initialUrls
 */
export function computeOrphanUploadsOnCancel(initialUrls = [], uploadedUrls = []) {
  const initialPaths = new Set(
    (initialUrls || []).map(extractCbtAssetPath).filter(Boolean)
  );
  const seen = new Set();
  const toRemove = [];

  (uploadedUrls || []).forEach((u) => {
    const path = extractCbtAssetPath(u);
    if (path && !initialPaths.has(path) && !seen.has(path)) {
      seen.add(path);
      toRemove.push(u);
    }
  });

  return toRemove;
}

/**
 * Hapus daftar URL file dari Supabase Storage bucket `cbt_assets` dalam batch 100 objek.
 * Aman bila ada URL non-Storage (langsung dilewati) dan tidak melempar error fatal.
 */
export async function removeCbtAssetUrls(supabase, urls = []) {
  const uniquePaths = Array.from(
    new Set((urls || []).map(extractCbtAssetPath).filter(Boolean))
  );

  if (uniquePaths.length === 0) {
    return { removedCount: 0, attemptedCount: 0, error: null };
  }

  let removedCount = 0;
  let firstError = null;
  const CHUNK_SIZE = 100;

  for (let i = 0; i < uniquePaths.length; i += CHUNK_SIZE) {
    const chunk = uniquePaths.slice(i, i + CHUNK_SIZE);
    try {
      const { data, error } = await supabase.storage
        .from(CBT_ASSETS_BUCKET)
        .remove(chunk);
      if (error) {
        console.warn('[CBT Storage] Gagal menghapus file dari cbt_assets:', error);
        if (!firstError) firstError = error;
      } else {
        removedCount += Array.isArray(data) ? data.length : chunk.length;
      }
    } catch (err) {
      console.warn('[CBT Storage] Exception saat menghapus file dari cbt_assets:', err);
      if (!firstError) firstError = err;
    }
  }

  return {
    removedCount,
    attemptedCount: uniquePaths.length,
    error: firstError,
  };
}
