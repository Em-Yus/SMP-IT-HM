export const CBT_ASSETS_BUCKET = 'cbt_assets';

/**
 * Ekstrak path objek relatif di bucket `cbt_assets` dari URL publik/signed Supabase Storage.
 * Mengabaikan data URI (SVG AI), string kosong, atau URL eksternal lain.
 */
export function extractCbtAssetPath(url?: string | null): string | null {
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
export function collectSoalImageUrls(soal: any): string[] {
  if (!soal) return [];
  const urls: string[] = [];
  if (typeof soal.gambar_url === 'string' && soal.gambar_url.trim()) {
    urls.push(soal.gambar_url);
  }

  let opsi = soal.opsi_jawaban;
  if (typeof opsi === 'string') {
    try {
      opsi = JSON.parse(opsi);
    } catch (_e) {
      opsi = null;
    }
  }

  if (Array.isArray(opsi)) {
    opsi.forEach((item: any) => {
      if (item && typeof item === 'object' && typeof item.gambar_url === 'string' && item.gambar_url.trim()) {
        urls.push(item.gambar_url);
      }
    });
  } else if (opsi && typeof opsi === 'object') {
    Object.values(opsi).forEach((val: any) => {
      if (val && typeof val === 'object' && typeof val.gambar_url === 'string' && val.gambar_url.trim()) {
        urls.push(val.gambar_url);
      }
    });
  }

  return urls;
}

/**
 * Kumpulkan seluruh URL gambar dari state form modal soal.
 */
export function collectFormImageUrls(form: {
  gambar_url?: string;
  opsi_a_gambar?: string;
  opsi_b_gambar?: string;
  opsi_c_gambar?: string;
  opsi_d_gambar?: string;
}): string[] {
  if (!form) return [];
  return [
    form.gambar_url,
    form.opsi_a_gambar,
    form.opsi_b_gambar,
    form.opsi_c_gambar,
    form.opsi_d_gambar,
  ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
}

/**
 * Hitung daftar URL lama/sementara yang harus dihapus setelah soal berhasil disimpan.
 * Formula: (initialUrls ∪ uploadedUrls) \ finalUrls
 */
export function computeUnusedUrlsOnSave(
  initialUrls: string[] = [],
  uploadedUrls: string[] = [],
  finalUrls: string[] = []
): string[] {
  const finalPaths = new Set(
    (finalUrls || []).map(extractCbtAssetPath).filter((p): p is string => Boolean(p))
  );
  const candidates = [...(initialUrls || []), ...(uploadedUrls || [])];
  const seen = new Set<string>();
  const toRemove: string[] = [];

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
export function computeOrphanUploadsOnCancel(
  initialUrls: string[] = [],
  uploadedUrls: string[] = []
): string[] {
  const initialPaths = new Set(
    (initialUrls || []).map(extractCbtAssetPath).filter((p): p is string => Boolean(p))
  );
  const seen = new Set<string>();
  const toRemove: string[] = [];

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
export async function removeCbtAssetUrls(
  supabase: any,
  urls: string[] = []
): Promise<{ removedCount: number; attemptedCount: number; error: any }> {
  const uniquePaths = Array.from(
    new Set((urls || []).map(extractCbtAssetPath).filter((p): p is string => Boolean(p)))
  );

  if (uniquePaths.length === 0) {
    return { removedCount: 0, attemptedCount: 0, error: null };
  }

  let removedCount = 0;
  let firstError: any = null;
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
