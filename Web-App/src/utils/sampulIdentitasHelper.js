/**
 * Helper terpusat untuk pengolahan data Sampul Rapor & Identitas Peserta Didik
 * SMP IT Hidayatul Mubtadi-ien (format resmi e-Rapor SMP Kemendikdasmen, A4 Portrait).
 */

const STORAGE_KEY = 'smpithm_rapor_identitas_overrides_v1';

const BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

/**
 * Format tanggal YYYY-MM-DD (atau Date) -> "05 Oktober 2012" / "15 Juli 2025".
 * Jika sudah berupa teks tanggal berbahasa Indonesia (hasil edit manual), dikembalikan apa adanya.
 */
export function formatTanggalIndonesia(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  if (!str || str === '-') return '';

  // Format ISO YYYY-MM-DD atau YYYY-MM-DDTHH:mm...
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const year = isoMatch[1];
    const monthIdx = Number(isoMatch[2]) - 1;
    const day = String(Number(isoMatch[3])).padStart(2, '0');
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${BULAN_ID[monthIdx]} ${year}`;
    }
  }

  // Format DD/MM/YYYY atau DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = String(Number(dmyMatch[1])).padStart(2, '0');
    const monthIdx = Number(dmyMatch[2]) - 1;
    const year = dmyMatch[3];
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${BULAN_ID[monthIdx]} ${year}`;
    }
  }

  return str;
}

/**
 * Normalisasi nomor WA/telepon dari DB (mis. 6285214945218 -> 085214945218).
 * Mengabaikan nilai kosong / '0' / '-'.
 */
export function formatNomorTelepon(raw) {
  if (raw === null || raw === undefined) return '';
  const cleaned = String(raw).trim();
  if (!cleaned || cleaned === '-' || cleaned === '0') return '';

  const digits = cleaned.replace(/[^\d]/g, '');
  if (!digits || digits.length < 6 || /^0+$/.test(digits)) return '';

  if (digits.startsWith('62')) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

/**
 * Normalisasi Jenis Kelamin -> "Laki-Laki" atau "Perempuan".
 */
export function formatJenisKelamin(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'l' || s.startsWith('laki')) return 'Laki-Laki';
  if (s === 'p' || s.startsWith('perempuan') || s.startsWith('wanita')) return 'Perempuan';
  return String(raw).trim();
}

/**
 * Merangkai alamat lengkap siswa secara rapi dari kolom-kolom data_siswa.
 */
export function formatAlamatSiswa(siswa) {
  if (!siswa) return '';
  const parts = [];
  const detail = String(siswa.alamat_detail || '').trim();
  const rt = String(siswa.rt || '').trim();
  const rw = String(siswa.rw || '').trim();
  const desa = String(siswa.desa || '').trim();
  const kec = String(siswa.kecamatan || '').trim();
  const kab = String(siswa.kabupaten || '').trim();

  if (detail && detail !== '-') {
    parts.push(detail);
  }

  const rtClean = rt && rt !== '-' && rt !== '0' ? rt.padStart(2, '0') : '';
  const rwClean = rw && rw !== '-' && rw !== '0' ? rw.padStart(2, '0') : '';
  if (rtClean || rwClean) {
    const rtRw = [rtClean ? `RT ${rtClean}` : '', rwClean ? `RW ${rwClean}` : ''].filter(Boolean).join('/');
    if (rtRw && !detail.toLowerCase().includes('rt')) {
      parts.push(rtRw);
    }
  }

  if (desa && desa !== '-' && !detail.toLowerCase().includes(desa.toLowerCase())) {
    parts.push(`Desa ${desa}`);
  }
  if (kec && kec !== '-') {
    parts.push(`Kec. ${kec}`);
  }
  if (kab && kab !== '-') {
    parts.push(`Kab. ${kab}`);
  }

  return parts.join(', ');
}

/**
 * Menentukan kelas awal saat diterima (default 'VII', kecuali siswa pindahan mengikuti tingkat kelasnya).
 */
export function resolveDefaultDiterimaKelas(siswa) {
  const status = String(siswa?.status_siswa || '').trim().toLowerCase();
  if (status.includes('pindah') || status.includes('mutasi')) {
    const kls = String(siswa?.kelas || '').trim().toUpperCase();
    if (kls.startsWith('IX') || kls.startsWith('9')) return 'IX';
    if (kls.startsWith('VIII') || kls.startsWith('8')) return 'VIII';
    if (kls.startsWith('VII') || kls.startsWith('7')) return 'VII';
  }
  return 'VII';
}

/**
 * Mengambil nama kecamatan/lokasi sekolah untuk tanggal tanda tangan (contoh: "Compreng").
 */
export function resolveLokasiSekolah(lembaga) {
  const kec = String(lembaga?.kecamatan || '').trim();
  if (kec && kec !== '-') return kec;
  const desa = String(lembaga?.desa || '').trim();
  if (desa && desa !== '-') return desa;
  const kab = String(lembaga?.kabupaten || '').trim();
  if (kab && kab !== '-') return kab;
  return 'Compreng';
}

/**
 * Mengambil bentuk pendidikan untuk teks sampul: "SEKOLAH MENENGAH PERTAMA" & "( SMP )".
 */
export function resolveJenjangSampul(lembaga) {
  const bentuk = String(lembaga?.bentuk_pendidikan || 'SMP').trim().toUpperCase();
  if (bentuk === 'MTS') {
    return { title: 'MADRASAH TSANAWIYAH', short: '( MTs )' };
  }
  if (bentuk === 'SMA') {
    return { title: 'SEKOLAH MENENGAH ATAS', short: '( SMA )' };
  }
  return { title: 'SEKOLAH MENENGAH PERTAMA', short: '( SMP )' };
}

/**
 * Membaca seluruh override identitas per siswa (key = nipd atau id) dari localStorage.
 */
export function readAllIdentitasOverrides() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getStudentOverrideKey(siswa) {
  const nipd = String(siswa?.nipd || '').trim();
  if (nipd) return `nipd_${nipd}`;
  return `id_${siswa?.id || 'unknown'}`;
}

export function loadIdentitasOverrides(siswa) {
  const all = readAllIdentitasOverrides();
  return all[getStudentOverrideKey(siswa)] || {};
}

export function saveIdentitasOverrides(siswa, values) {
  try {
    const all = readAllIdentitasOverrides();
    all[getStudentOverrideKey(siswa)] = values;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch (err) {
    console.warn('Gagal menyimpan override identitas rapor:', err);
  }
}

/**
 * Membangun objek lengkap siap-cetak & siap-edit untuk 1 siswa.
 * Memadukan data dari `data_siswa` + `data_lembaga` + default massal + override edit cepat per siswa.
 */
export function buildIdentitasData(siswa, lembaga, overrides = {}, massalDefaults = {}) {
  const safeVal = (overrideVal, fallbackVal) =>
    overrideVal !== undefined && overrideVal !== null ? String(overrideVal) : String(fallbackVal ?? '');

  const namaLengkap = String(siswa?.nama || '').trim().toUpperCase();
  const nipd = String(siswa?.nipd || '').trim();
  const nisn = String(siswa?.nisn || '').trim();

  const tempatLahir = String(siswa?.tempat_lahir || '').trim().toUpperCase();
  const tglLahirFmt = formatTanggalIndonesia(siswa?.tanggal_lahir);
  const defaultTtl = [tempatLahir, tglLahirFmt].filter(Boolean).join(', ');

  const defaultAlamat = formatAlamatSiswa(siswa);
  const defaultTelpSiswa = formatNomorTelepon(siswa?.wa_ortu) || formatNomorTelepon(siswa?.wa_siswa);
  const defaultTelpOrtu = formatNomorTelepon(siswa?.wa_ortu);

  const defaultTglMasuk =
    formatTanggalIndonesia(siswa?.tanggal_masuk) ||
    formatTanggalIndonesia(massalDefaults?.defaultTanggalDiterima || '');

  const defaultDiKelas =
    massalDefaults?.defaultDiKelas || resolveDefaultDiterimaKelas(siswa);

  const rawKepsek = String(lembaga?.kepala_sekolah || '').trim();
  const rawNip = String(lembaga?.nip_kepsek || '').trim();
  const cleanNip = rawNip && rawNip !== '-' ? rawNip : '';

  const tanggalDiterima = safeVal(overrides.tanggal_diterima, defaultTglMasuk);

  return {
    siswaId: siswa?.id,
    nipd,
    nisn,
    fotoUrl: String(siswa?.foto_url || '').trim(),
    nama_lengkap: safeVal(overrides.nama_lengkap, namaLengkap),
    nomor_induk_nisn:
      nipd || nisn ? `${nipd || '-'} / ${nisn || '-'}` : '',
    nisn_nis:
      nisn || nipd ? `${nisn || '-'} / ${nipd || '-'}` : '',
    ttl: safeVal(overrides.ttl, defaultTtl),
    jenis_kelamin: safeVal(overrides.jenis_kelamin, formatJenisKelamin(siswa?.jenis_kelamin)),
    agama: safeVal(overrides.agama, 'Islam'),
    status_keluarga: safeVal(overrides.status_keluarga, ''),
    anak_ke: safeVal(overrides.anak_ke, ''),
    alamat_siswa: safeVal(overrides.alamat_siswa, defaultAlamat),
    telp_siswa: safeVal(overrides.telp_siswa, defaultTelpSiswa),
    sekolah_asal: safeVal(overrides.sekolah_asal, String(siswa?.sekolah_asal || '').trim().toUpperCase()),
    di_kelas: safeVal(overrides.di_kelas, defaultDiKelas),
    tanggal_diterima: tanggalDiterima,
    nama_ayah: safeVal(overrides.nama_ayah, String(siswa?.nama_ayah || '').trim().toUpperCase()),
    nama_ibu: safeVal(overrides.nama_ibu, String(siswa?.nama_ibu || '').trim().toUpperCase()),
    alamat_ortu: safeVal(overrides.alamat_ortu, defaultAlamat),
    telp_ortu: safeVal(overrides.telp_ortu, defaultTelpOrtu),
    pekerjaan_ayah: safeVal(overrides.pekerjaan_ayah, ''),
    pekerjaan_ibu: safeVal(overrides.pekerjaan_ibu, ''),
    nama_wali: safeVal(overrides.nama_wali, String(siswa?.nama_wali || '').trim().toUpperCase()),
    alamat_wali: safeVal(overrides.alamat_wali, ''),
    telp_wali: safeVal(overrides.telp_wali, ''),
    pekerjaan_wali: safeVal(overrides.pekerjaan_wali, ''),
    lokasi_ttd: safeVal(overrides.lokasi_ttd, resolveLokasiSekolah(lembaga)),
    tanggal_ttd: safeVal(overrides.tanggal_ttd, tanggalDiterima),
    kepala_sekolah: safeVal(overrides.kepala_sekolah, rawKepsek),
    nip_kepsek: safeVal(overrides.nip_kepsek, cleanNip),
    logo_sekolah_url: String(lembaga?.logo_url || '').trim() || '/icons/smpithm-logo-512.png',
    jenjang: resolveJenjangSampul(lembaga),
  };
}

/**
 * Siluet pas foto abu-abu halus 3x4 cm (persis seperti e-Rapor SMP Kemendikdasmen)
 * digunakan sebagai fallback apabila siswa belum memiliki foto profil atau foto tidak ditampilkan.
 */
export const PHOTO_SILHOUETTE_DATA_URI =
  'data:image/svg+xml;charset=UTF-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150" width="120" height="150">
      <rect width="120" height="150" fill="#ffffff"/>
      <path d="M60 14c-11.8 0-20.2 9.4-20.2 22.8 0 2.6.4 5.2 1.1 7.6-.9.9-1.5 2.4-1.3 4.6.3 3.2 1.9 5.5 3.6 6.1 1.6 5.6 4.7 10.2 8.4 13.1v10.2c-2.6 2.5-8.4 5.4-16.8 8.3-11.5 3.9-22.8 8.4-25.6 15.6C7.6 106.5 6 122 6 146h108c0-24-1.6-39.5-3.2-43.7-2.8-7.2-14.1-11.7-25.6-15.6-8.4-2.9-14.2-5.8-16.8-8.3V68.2c3.7-2.9 6.8-7.5 8.4-13.1 1.7-.6 3.3-2.9 3.6-6.1.2-2.2-.4-3.7-1.3-4.6.7-2.4 1.1-5 1.1-7.6C80.2 23.4 71.8 14 60 14z" fill="#c7c9cc"/>
    </svg>`
  );
