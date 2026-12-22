export const HARI_KERJA_ORDER = [
  { key: '1', label: 'Senin', short: 'Sen' },
  { key: '2', label: 'Selasa', short: 'Sel' },
  { key: '3', label: 'Rabu', short: 'Rab' },
  { key: '4', label: 'Kamis', short: 'Kam' },
  { key: '5', label: 'Jumat', short: 'Jum' },
  { key: '6', label: 'Sabtu', short: 'Sab' },
  { key: '0', label: 'Minggu', short: 'Min' },
];

const NAMA_HARI_BY_DOW = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const DEFAULT_JADWAL_HARI_KERJA = {
  '1': { nama: 'Senin', aktif: true, jam_pulang_khusus: '' },
  '2': { nama: 'Selasa', aktif: true, jam_pulang_khusus: '' },
  '3': { nama: 'Rabu', aktif: true, jam_pulang_khusus: '' },
  '4': { nama: 'Kamis', aktif: true, jam_pulang_khusus: '' },
  '5': { nama: 'Jumat', aktif: true, jam_pulang_khusus: '10:40' },
  '6': { nama: 'Sabtu', aktif: true, jam_pulang_khusus: '' },
  '0': { nama: 'Minggu', aktif: false, jam_pulang_khusus: '' },
};

export const DEFAULT_PENGATURAN_HARI_PRESENSI = {
  jadwal_hari_kerja: DEFAULT_JADWAL_HARI_KERJA,
  hari_libur: [],
};

const isValidIsoDate = (val) => /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').slice(0, 10));
const sanitizeTime = (val) => {
  const s = String(val || '').trim().slice(0, 5);
  return /^\d{2}:\d{2}$/.test(s) ? s : '';
};

export function normalizePengaturanHari(raw) {
  const srcJadwal = raw?.jadwal_hari_kerja && typeof raw.jadwal_hari_kerja === 'object' ? raw.jadwal_hari_kerja : {};
  const jadwal_hari_kerja = {};

  HARI_KERJA_ORDER.forEach(({ key, label }) => {
    const def = DEFAULT_JADWAL_HARI_KERJA[key];
    const entry = srcJadwal[key] || {};
    jadwal_hari_kerja[key] = {
      nama: String(entry.nama || label),
      aktif: typeof entry.aktif === 'boolean' ? entry.aktif : def.aktif,
      jam_pulang_khusus:
        entry.jam_pulang_khusus !== undefined
          ? sanitizeTime(entry.jam_pulang_khusus)
          : def.jam_pulang_khusus,
    };
  });

  const liburMap = new Map();
  (Array.isArray(raw?.hari_libur) ? raw.hari_libur : []).forEach((item) => {
    const tanggal = String(item?.tanggal || '').slice(0, 10);
    if (!isValidIsoDate(tanggal)) return;
    liburMap.set(tanggal, {
      tanggal,
      keterangan: String(item?.keterangan || '').trim() || 'Hari Libur Sekolah',
    });
  });

  const hari_libur = Array.from(liburMap.values()).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  return { jadwal_hari_kerja, hari_libur };
}

export function isTableMissingError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

export async function fetchPengaturanHariPresensi(supabase) {
  try {
    const { data, error } = await supabase
      .from('pengaturan_hari_presensi')
      .select('id, jadwal_hari_kerja, hari_libur, updated_at')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      if (isTableMissingError(error)) {
        return { data: normalizePengaturanHari(null), tableMissing: true };
      }
      throw error;
    }

    return {
      data: normalizePengaturanHari(data),
      tableMissing: false,
      updatedAt: data?.updated_at || null,
    };
  } catch (err) {
    console.warn('Gagal membaca pengaturan_hari_presensi, menggunakan default:', err);
    return { data: normalizePengaturanHari(null), tableMissing: false, error: err };
  }
}

export function getDowFromIsoDate(isoDate) {
  const iso = String(isoDate || '').slice(0, 10);
  if (!isValidIsoDate(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Cek apakah tanggal (YYYY-MM-DD) merupakan hari libur:
 * 1. Terdaftar di daftar hari_libur (tanggal merah / libur khusus)
 * 2. Hari tidak berangkat di jadwal_hari_kerja (misal Minggu aktif = false)
 */
export function checkHariLibur(tanggal, pengaturan) {
  const iso = String(tanggal || '').slice(0, 10);
  if (!isValidIsoDate(iso)) return { isLibur: false, tipe: null, alasan: '' };

  const cfg = pengaturan ? normalizePengaturanHari(pengaturan) : DEFAULT_PENGATURAN_HARI_PRESENSI;
  const matched = cfg.hari_libur.find((item) => item.tanggal === iso);
  if (matched) {
    return {
      isLibur: true,
      tipe: 'tanggal_merah',
      alasan: matched.keterangan || 'Hari Libur Sekolah',
    };
  }

  const dow = getDowFromIsoDate(iso);
  if (dow !== null) {
    const hariCfg = cfg.jadwal_hari_kerja[String(dow)];
    if (hariCfg && hariCfg.aktif === false) {
      return {
        isLibur: true,
        tipe: 'hari_nonaktif',
        alasan: `Hari ${hariCfg.nama || NAMA_HARI_BY_DOW[dow]} (Hari Libur Mingguan)`,
      };
    }
  }

  return { isLibur: false, tipe: null, alasan: '' };
}

/**
 * Mengembalikan jam pulang efektif untuk tanggal tertentu:
 * Jika hari tersebut punya jam_pulang_khusus (mis. Jumat 10:40), pakai jam khusus itu;
 * jika kosong, gunakan jam pulang bawaan dari preset Master Jam Presensi aktif.
 */
export function getJamPulangEfektif(tanggal, defaultJamPulang, pengaturan) {
  const fallback = sanitizeTime(defaultJamPulang) || '13:00';
  const dow = getDowFromIsoDate(tanggal);
  if (dow === null) return fallback;

  const cfg = pengaturan ? normalizePengaturanHari(pengaturan) : DEFAULT_PENGATURAN_HARI_PRESENSI;
  const khusus = sanitizeTime(cfg.jadwal_hari_kerja[String(dow)]?.jam_pulang_khusus);
  return khusus || fallback;
}

/**
 * Memperluas rentang tanggal YYYY-MM-DD (inklusif) hingga maksimal 120 hari.
 */
export function expandTanggalRange(startIso, endIso, maxDays = 120) {
  const start = String(startIso || '').slice(0, 10);
  const end = String(endIso || start).slice(0, 10);
  if (!isValidIsoDate(start) || !isValidIsoDate(end)) return [];

  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  if (endUtc < startUtc) return [];

  const dates = [];
  const ONE_DAY = 86400000;
  for (let ts = startUtc; ts <= endUtc && dates.length < maxDays; ts += ONE_DAY) {
    const d = new Date(ts);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${day}`);
  }
  return dates;
}

export function formatTanggalIndoLabel(isoDate) {
  const iso = String(isoDate || '').slice(0, 10);
  if (!isValidIsoDate(iso)) return iso || '-';
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const hari = HARI_KERJA_ORDER.find((h) => h.key === String(dow))?.short || '';
  return `${hari}, ${String(d).padStart(2, '0')} ${BULAN_SHORT_ID[m - 1] || ''} ${y}`;
}
