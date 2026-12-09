import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../services/supabaseClient';

export type ResolveSiswaStatus = 'active' | 'inactive' | 'not_found' | 'network_error';

export interface ResolveSiswaResult {
  status: ResolveSiswaStatus;
  siswa: any;
  dbSiswa: any;
  statusKeaktifan: string;
  healed: boolean;
  errorMessage?: string;
}

export interface ResolveSiswaOptions {
  selectColumns?: string;
  persist?: boolean;
}

export function isSiswaActiveStatus(status: any): boolean {
  return String(status || '').trim().toLowerCase() === 'aktif';
}

async function runWithRetry<T extends { data?: any; error?: any }>(
  executor: () => PromiseLike<T>,
  maxAttempts = 2
): Promise<T | { data: null; error: any }> {
  let lastRes: any = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await executor();
      if (!res?.error) return res;
      lastRes = res;
    } catch (err) {
      lastRes = { data: null, error: err };
    }
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  return lastRes || { data: null, error: new Error('Gagal terhubung ke server.') };
}

function pickBestRow(rows: any[] | null | undefined): any {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return rows.find((r) => isSiswaActiveStatus(r?.status_keaktifan)) || rows[0];
}

/**
 * Memeriksa status keaktifan siswa langsung dari Supabase dengan:
 * 1. Retry otomatis jika koneksi terganggu (membedakan network_error vs nonaktif asli).
 * 2. Auto-heal fallback via NISN/NIPD jika ID lokal lama tidak ditemukan atau menunjuk ke baris lama.
 */
export async function resolveFreshSiswaSession(
  storedSiswa: any,
  options: ResolveSiswaOptions = {}
): Promise<ResolveSiswaResult> {
  const {
    selectColumns = 'id, nama, nipd, nisn, kelas, status_keaktifan',
    persist = true,
  } = options;

  if (!storedSiswa || (!storedSiswa.id && !storedSiswa.nisn && !storedSiswa.nipd)) {
    return {
      status: 'not_found',
      siswa: null,
      dbSiswa: null,
      statusKeaktifan: 'Nonaktif',
      healed: false,
    };
  }

  let dbSiswa: any = null;

  // Tahap A: Cari berdasarkan ID
  if (storedSiswa.id != null) {
    const idRes = await runWithRetry(() =>
      supabase
        .from('data_siswa')
        .select(selectColumns)
        .eq('id', storedSiswa.id)
        .maybeSingle()
    );

    if (idRes?.error) {
      return {
        status: 'network_error',
        siswa: storedSiswa,
        dbSiswa: null,
        statusKeaktifan: storedSiswa?.status_keaktifan || 'Aktif',
        healed: false,
        errorMessage:
          'Gagal memeriksa status akun karena koneksi internet tidak stabil. Silakan coba muat ulang.',
      };
    }

    dbSiswa = idRes?.data || null;
  }

  // Tahap B: Auto-heal fallback via NISN lalu NIPD bila tidak ditemukan atau status di ID lama tidak aktif
  if (!dbSiswa || !isSiswaActiveStatus(dbSiswa.status_keaktifan)) {
    const cleanNisn = String(storedSiswa.nisn || '').trim();
    if (cleanNisn) {
      const nisnRes = await runWithRetry(() =>
        supabase
          .from('data_siswa')
          .select(selectColumns)
          .eq('nisn', cleanNisn)
          .order('id', { ascending: false })
          .limit(5)
      );

      if (nisnRes?.error) {
        return {
          status: 'network_error',
          siswa: storedSiswa,
          dbSiswa: null,
          statusKeaktifan: storedSiswa?.status_keaktifan || 'Aktif',
          healed: false,
          errorMessage:
            'Gagal memeriksa status akun karena koneksi internet tidak stabil. Silakan coba muat ulang.',
        };
      }

      const candidate = pickBestRow(nisnRes?.data);
      if (candidate && (!dbSiswa || isSiswaActiveStatus(candidate.status_keaktifan))) {
        dbSiswa = candidate;
      }
    }
  }

  if (!dbSiswa || !isSiswaActiveStatus(dbSiswa.status_keaktifan)) {
    const cleanNipd = String(storedSiswa.nipd || '').trim();
    if (cleanNipd) {
      const nipdRes = await runWithRetry(() =>
        supabase
          .from('data_siswa')
          .select(selectColumns)
          .eq('nipd', cleanNipd)
          .order('id', { ascending: false })
          .limit(5)
      );

      if (nipdRes?.error) {
        return {
          status: 'network_error',
          siswa: storedSiswa,
          dbSiswa: null,
          statusKeaktifan: storedSiswa?.status_keaktifan || 'Aktif',
          healed: false,
          errorMessage:
            'Gagal memeriksa status akun karena koneksi internet tidak stabil. Silakan coba muat ulang.',
        };
      }

      const candidate = pickBestRow(nipdRes?.data);
      if (candidate && (!dbSiswa || isSiswaActiveStatus(candidate.status_keaktifan))) {
        dbSiswa = candidate;
      }
    }
  }

  // Tahap C: Persist hasil auto-heal
  if (!dbSiswa) {
    return {
      status: 'not_found',
      siswa: storedSiswa,
      dbSiswa: null,
      statusKeaktifan: 'Nonaktif',
      healed: false,
    };
  }

  const mergedSiswa = { ...storedSiswa, ...dbSiswa };
  const healed =
    String(dbSiswa.id) !== String(storedSiswa.id) ||
    dbSiswa.kelas !== storedSiswa.kelas ||
    dbSiswa.status_keaktifan !== storedSiswa.status_keaktifan;

  if (persist) {
    try {
      await AsyncStorage.setItem('user_siswa', JSON.stringify(mergedSiswa));
    } catch (_e) {}
  }

  // Tahap D: Status akhir
  if (!isSiswaActiveStatus(dbSiswa.status_keaktifan)) {
    return {
      status: 'inactive',
      siswa: mergedSiswa,
      dbSiswa,
      statusKeaktifan: dbSiswa.status_keaktifan || 'Nonaktif',
      healed,
    };
  }

  return {
    status: 'active',
    siswa: mergedSiswa,
    dbSiswa,
    statusKeaktifan: 'Aktif',
    healed,
  };
}
