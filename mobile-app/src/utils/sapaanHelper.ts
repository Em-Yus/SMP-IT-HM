import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Helper Sapaan Pegawai (Bapak / Ibu + Nama) & Siswa (Kamu) untuk Mobile-App.
 * Penentuan jenis kelamin pegawai:
 * 1. Mengecek kolom eksplisit (`jenis_kelamin` / `jk` / `gender`) jika tersedia.
 * 2. Jika tidak tersedia (seperti pada tabel `data_guru`), membaca digit tanggal lahir (digit 7-8) pada NIK Indonesia:
 *    - 01..31 -> Laki-laki ('L') -> "Bapak"
 *    - 41..71 -> Perempuan ('P') -> "Ibu"
 */

let cachedGuru: any = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (_e) {}
  });
}

export function setCachedGuru(guru: any | null): void {
  cachedGuru = guru && typeof guru === 'object' ? guru : null;
  notifyListeners();
}

export async function loadCachedGuru(): Promise<any | null> {
  try {
    const raw = (await AsyncStorage.getItem('user_guru')) || (await AsyncStorage.getItem('user'));
    if (raw) {
      const parsed = JSON.parse(raw);
      cachedGuru = parsed && typeof parsed === 'object' ? parsed : null;
    } else {
      cachedGuru = null;
    }
  } catch (_e) {
    cachedGuru = null;
  }
  notifyListeners();
  return cachedGuru;
}

export function getGuruGender(guru: any): 'L' | 'P' | null {
  if (!guru || typeof guru !== 'object') return null;

  const rawGender = String(
    guru.jenis_kelamin ?? guru.jk ?? guru.gender ?? guru.kelamin ?? ''
  )
    .trim()
    .toLowerCase();

  if (rawGender) {
    if (
      /^(p|perempuan|wanita|female|ibu|f|pr)$/.test(rawGender) ||
      rawGender.includes('perempuan') ||
      rawGender.includes('wanita')
    ) {
      return 'P';
    }
    if (
      /^(l|laki|laki-laki|laki laki|pria|male|bapak|m|lk)$/.test(rawGender) ||
      rawGender.includes('laki') ||
      rawGender.includes('pria')
    ) {
      return 'L';
    }
  }

  const nikDigits = String(guru.nik || '').replace(/\D/g, '');
  if (nikDigits.length >= 12) {
    const dayCode = parseInt(nikDigits.slice(6, 8), 10);
    if (!Number.isNaN(dayCode)) {
      if (dayCode >= 41 && dayCode <= 71) return 'P';
      if (dayCode >= 1 && dayCode <= 31) return 'L';
    }
  }

  return null;
}

export function formatSapaanPegawai(guru?: any): string {
  const target = guru || cachedGuru;
  const nama = String(
    target?.nama || target?.nama_guru || target?.nama_lengkap || ''
  ).trim();

  if (!nama) {
    const g = getGuruGender(target);
    if (g === 'L') return 'Bapak';
    if (g === 'P') return 'Ibu';
    return 'Bapak/Ibu';
  }

  if (/^(bapak|ibu)\s+/i.test(nama)) {
    return nama;
  }

  const gender = getGuruGender(target);
  if (gender === 'L') return `Bapak ${nama}`;
  if (gender === 'P') return `Ibu ${nama}`;
  return `Bapak/Ibu ${nama}`;
}

export function getSapaanPegawai(guru?: any): string {
  return formatSapaanPegawai(guru || cachedGuru);
}

export function getCachedGuru(): any | null {
  return cachedGuru;
}

/**
 * React hook agar tampilan sapaan pegawai langsung sinkron jika profil guru dimuat asinkron.
 */
export function useSapaanPegawai(guru?: any): string {
  const [, setTick] = useState(0);

  useEffect(() => {
    const onUpdate = () => setTick((t) => t + 1);
    listeners.add(onUpdate);
    if (!guru && !cachedGuru) {
      loadCachedGuru();
    }
    return () => {
      listeners.delete(onUpdate);
    };
  }, [guru]);

  return formatSapaanPegawai(guru || cachedGuru);
}
