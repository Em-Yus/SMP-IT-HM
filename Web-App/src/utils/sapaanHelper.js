/**
 * Helper Sapaan Pegawai (Bapak / Ibu + Nama) & Siswa (Kamu) untuk Web-App.
 * Penentuan jenis kelamin pegawai:
 * 1. Mengecek kolom eksplisit (`jenis_kelamin` / `jk` / `gender`) jika tersedia.
 * 2. Jika tidak tersedia (seperti pada tabel `data_guru`), membaca digit tanggal lahir (digit 7-8) pada NIK Indonesia:
 *    - 01..31 -> Laki-laki ('L') -> "Bapak"
 *    - 41..71 -> Perempuan ('P') -> "Ibu"
 */

export function getGuruGender(guru) {
  if (!guru || typeof guru !== 'object') return null;

  const rawGender = String(
    guru.jenis_kelamin ?? guru.jk ?? guru.gender ?? guru.kelamin ?? ''
  )
    .trim()
    .toLowerCase();

  if (rawGender) {
    if (/^(p|perempuan|wanita|female|ibu|f|pr)$/.test(rawGender) || rawGender.includes('perempuan') || rawGender.includes('wanita')) {
      return 'P';
    }
    if (/^(l|laki|laki-laki|laki laki|pria|male|bapak|m|lk)$/.test(rawGender) || rawGender.includes('laki') || rawGender.includes('pria')) {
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

export function getStoredGuru() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('user_guru') || localStorage.getItem('user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_e) {
    return null;
  }
}

export function formatSapaanPegawai(guru) {
  const target = guru || getStoredGuru();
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

export function getSapaanPegawai(guru = null) {
  return formatSapaanPegawai(guru || getStoredGuru());
}

/**
 * Untuk komponen bersama (misal SignatureCanvas / UnderConstruction) yang dipakai baik Siswa maupun Pegawai.
 */
export function getSapaanKonteksAktif(forceRole = null) {
  if (forceRole === 'siswa') return 'kamu';
  if (forceRole === 'guru' || forceRole === 'pegawai') return getSapaanPegawai();

  if (typeof window !== 'undefined') {
    const path = String(window.location?.pathname || '').toLowerCase();
    const isSiswaRoute =
      path.includes('-siswa') ||
      path.includes('/cbt/ujian') ||
      path.includes('/cbt/kisi-kisi-siswa') ||
      path.includes('/presensi-saya');
    if (isSiswaRoute) return 'kamu';

    const storedGuru = getStoredGuru();
    if (storedGuru?.nama || storedGuru?.nik || storedGuru?.id) {
      return formatSapaanPegawai(storedGuru);
    }

    try {
      if (localStorage.getItem('user_siswa') || localStorage.getItem('siswa_user')) {
        return 'kamu';
      }
    } catch (_e) {}
  }

  return 'Bapak/Ibu';
}
