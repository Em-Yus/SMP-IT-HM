export const BOS_PINDAHAN_NOMINAL = 1160000;
export const BOS_PINDAHAN_MIN_YEAR = 2026;
export const BOS_PINDAHAN_CUTOFF_MONTH_DAY = '08-31';

export interface BiayaMutuItem {
  id: string | number;
  uraian: string;
  biaya: number;
  isBosReplacement?: boolean;
}

export interface ResolveBiayaMutuParams {
  siswa: any;
  allConfigs?: any[];
  defaultTahun?: string;
  tingkat?: number;
  forcedTahun?: string | null;
}

export interface ResolvedBiayaMutu {
  tahunSiswa: string;
  tingkat: number;
  entryTingkat: number;
  entryStartYear: number;
  tipeSiswa: string;
  isPindahan: boolean;
  tanggalMasuk: string | null;
  cutoffDate: string | null;
  isAfterAug31: boolean;
  needsBosReplacement: boolean;
  bosNominal: number;
  items: BiayaMutuItem[];
  totalHarus1Tahun: number;
  matchedConfig: any | null;
}

export function getDefaultTahunPelajaran(date: Date = new Date()): string {
  const y = date.getFullYear();
  return date.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
}

export function normalizeDateYmd(dateVal: any): string | null {
  if (!dateVal) return null;
  const s = String(dateVal).trim();
  if (!s) return null;

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const dmyMatch = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }

  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const yy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function isBosItem(item: any): boolean {
  const u = String(item?.uraian || '').trim().toLowerCase();
  return u === 'dana bos' || u.includes('dana bos') || /\bbos\b/.test(u);
}

/**
 * Resolve tarif Biaya Pengembangan Mutu untuk 1 siswa secara terpusat (Mobile & Web sinkron 100%).
 *
 * Aturan Bisnis SMP IT Hidayatul Mubtadi-ien:
 * 1. Pindahan Kelas 7 (entryTingkat === 7) tidak terkategori "Pindahan Kelas 7",
 *    melainkan mengikuti tarif "Siswa Baru" sesuai angkatannya.
 * 2. Mulai angkatan 2026/2027 dst., SEMUA siswa (baik Siswa Baru Kelas 7 maupun Pindahan Kelas 7/8/9)
 *    yang daftar/masuk setelah 31 Agustus pada tahun masuknya (tanggal_masuk > YYYY-08-31),
 *    dikenakan tambahan Pengganti Dana BOS sebesar Rp 1.160.000 (hanya di tingkat tahun masuk).
 *    Jika daftar/masuk s/d 31 Agustus atau angkatan < 2026/2027, komponen Dana BOS bernilai Rp 0.
 */
export function resolveStudentBiayaMutu({
  siswa,
  allConfigs = [],
  defaultTahun = getDefaultTahunPelajaran(),
  tingkat = 7,
  forcedTahun = null,
}: ResolveBiayaMutuParams): ResolvedBiayaMutu {
  const tahunSiswa = forcedTahun || siswa?.tahun_ajaran || defaultTahun;
  const numericTingkat = Number(tingkat) || 7;

  const entryStartYear = parseInt(String(tahunSiswa).split('/')[0], 10) || 0;
  const currentStartYear = parseInt(String(defaultTahun).split('/')[0], 10) || entryStartYear;
  const yearsPassed = Math.max(0, currentStartYear - entryStartYear);
  const entryTingkat = Math.max(7, numericTingkat - yearsPassed);

  const statusRaw = String(siswa?.status_siswa || '').trim();
  const statusLower = statusRaw.toLowerCase();
  const isPindahan = statusLower.includes('pindah');

  // Aturan 1: Pindahan Kelas 7 mengikuti kategori tarif Siswa Baru
  let tipeSiswa = 'Siswa Baru';
  if (!statusRaw || statusLower === 'baru' || statusLower === 'siswa baru') {
    tipeSiswa = 'Siswa Baru';
  } else if (isPindahan) {
    tipeSiswa = entryTingkat <= 7 ? 'Siswa Baru' : `Pindahan Kelas ${entryTingkat}`;
  } else {
    tipeSiswa = statusRaw;
  }

  // Aturan 2: Tambahan Pengganti Dana BOS Rp 1.160.000 mulai angkatan 2026/2027 dst.
  // jika tanggal masuk > 31 Agustus tahun ajaran masuk (berlaku untuk Siswa Baru Kls 7 & Pindahan Kls 7/8/9,
  // hanya dikenakan pada tahun/tingkat masuknya).
  const normalizedTanggalMasuk = normalizeDateYmd(siswa?.tanggal_masuk);
  const cutoffDate = entryStartYear > 0 ? `${entryStartYear}-${BOS_PINDAHAN_CUTOFF_MONTH_DAY}` : null;
  const isAfterAug31 = Boolean(normalizedTanggalMasuk && cutoffDate && normalizedTanggalMasuk > cutoffDate);
  const isEntryYear = numericTingkat === entryTingkat;
  const needsBosReplacement = Boolean(
    entryStartYear >= BOS_PINDAHAN_MIN_YEAR && isAfterAug31 && isEntryYear
  );

  const yearConfigs = (allConfigs || []).filter(
    (c: any) => c.tahun_pelajaran === tahunSiswa && (!c.semester || c.semester === 'Tahunan')
  );

  let matchedConfig = yearConfigs.find((c: any) => c.tipe_siswa === tipeSiswa);
  if (!matchedConfig && !isPindahan && statusRaw) {
    matchedConfig = yearConfigs.find((c: any) => c.tipe_siswa === statusRaw);
  }
  if (!matchedConfig && yearConfigs.length > 0) {
    matchedConfig = yearConfigs.find((c: any) => c.tipe_siswa === 'Siswa Baru') || yearConfigs[0];
  }

  const items: BiayaMutuItem[] = [];
  let hasBosApplied = false;
  let bosNominal = 0;

  if (matchedConfig?.data_anggaran && Array.isArray(matchedConfig.data_anggaran)) {
    matchedConfig.data_anggaran.forEach((item: any) => {
      const rawCost = Number(item[`tingkat${numericTingkat}`] ?? item[`kelas${numericTingkat}`] ?? 0) || 0;
      if (isBosItem(item)) {
        if (needsBosReplacement) {
          const finalBos = rawCost > 0 ? rawCost : BOS_PINDAHAN_NOMINAL;
          if (!hasBosApplied) {
            items.push({
              id: item.id ?? 'dana_bos_pindahan',
              uraian: `${item.uraian || 'Dana BOS'} (Masuk > 31 Agu)`,
              biaya: finalBos,
              isBosReplacement: true,
            });
            hasBosApplied = true;
            bosNominal = finalBos;
          }
        }
        return;
      }

      if (rawCost > 0) {
        items.push({
          id: item.id,
          uraian: item.uraian,
          biaya: rawCost,
        });
      }
    });
  }

  if (needsBosReplacement && !hasBosApplied) {
    items.push({
      id: 'dana_bos_pindahan',
      uraian: 'Pengganti Dana BOS (Masuk > 31 Agu)',
      biaya: BOS_PINDAHAN_NOMINAL,
      isBosReplacement: true,
    });
    bosNominal = BOS_PINDAHAN_NOMINAL;
  }

  const totalHarus1Tahun = items.reduce((sum, it) => sum + (Number(it.biaya) || 0), 0);

  return {
    tahunSiswa,
    tingkat: numericTingkat,
    entryTingkat,
    entryStartYear,
    tipeSiswa,
    isPindahan,
    tanggalMasuk: normalizedTanggalMasuk,
    cutoffDate,
    isAfterAug31,
    needsBosReplacement,
    bosNominal,
    items,
    totalHarus1Tahun,
    matchedConfig: matchedConfig || null,
  };
}

export interface SemesterTagihanResult {
  targetGanjil: number;
  targetGenap: number;
  targetSemester: number;
  jumlahSemester: number;
  bawaanSemesterLalu: number;
  kelebihanDariGanjil: number;
  tunggakanDariGanjil: number;
  kreditSemester: number;
  selisihSemester: number;
  sisaTunggakan: number;
  kelebihanBayar: number;
  statusBayar: 'lunas' | 'belum_lunas' | 'belum_bayar';
}

/**
 * Hitung tagihan PER SEMESTER dengan carry-over kelebihan/kekurangan dari semester sebelumnya.
 * Sinkron 100% dengan Web-App/src/utils/biayaMutuHelper.js.
 */
export function computeSemesterTagihan({
  totalHarus1Tahun = 0,
  bayarGanjil = 0,
  bayarGenap = 0,
  saldoAwal = 0,
  selectedSemester = 'Ganjil',
}: {
  totalHarus1Tahun?: number;
  bayarGanjil?: number;
  bayarGenap?: number;
  saldoAwal?: number;
  selectedSemester?: 'Ganjil' | 'Genap';
}): SemesterTagihanResult {
  const total1Tahun = Math.max(0, Number(totalHarus1Tahun) || 0);
  const targetGanjil = Math.round(total1Tahun * 0.5);
  const targetGenap = total1Tahun - targetGanjil;

  const bGanjil = Number(bayarGanjil) || 0;
  const bGenap = Number(bayarGenap) || 0;
  const sAwal = Number(saldoAwal) || 0;

  const kreditGanjil = bGanjil + sAwal;
  const selisihGanjil = kreditGanjil - targetGanjil;
  const kelebihanDariGanjil = Math.max(0, selisihGanjil);
  const tunggakanDariGanjil = Math.max(0, -selisihGanjil);

  if (selectedSemester === 'Ganjil') {
    const selisihSemester = selisihGanjil;
    const sisaTunggakan = Math.max(0, -selisihSemester);
    const kelebihanBayar = Math.max(0, selisihSemester);
    let statusBayar: 'lunas' | 'belum_lunas' | 'belum_bayar' = 'belum_bayar';
    if (kreditGanjil <= 0 && targetGanjil > 0) {
      statusBayar = 'belum_bayar';
    } else if (selisihSemester >= 0 && (targetGanjil > 0 || kreditGanjil > 0)) {
      statusBayar = 'lunas';
    } else if (kreditGanjil > 0) {
      statusBayar = 'belum_lunas';
    }
    return {
      targetGanjil,
      targetGenap,
      targetSemester: targetGanjil,
      jumlahSemester: bGanjil,
      bawaanSemesterLalu: sAwal,
      kelebihanDariGanjil: 0,
      tunggakanDariGanjil: 0,
      kreditSemester: kreditGanjil,
      selisihSemester,
      sisaTunggakan,
      kelebihanBayar,
      statusBayar,
    };
  }

  const kreditGenapEfektif = bGenap + selisihGanjil;
  const selisihSemester = kreditGenapEfektif - targetGenap;
  const sisaTunggakan = Math.max(0, -selisihSemester);
  const kelebihanBayar = Math.max(0, selisihSemester);
  const totalMasukKeseluruhan = kreditGanjil + bGenap;

  let statusBayar: 'lunas' | 'belum_lunas' | 'belum_bayar' = 'belum_bayar';
  if (selisihSemester >= 0 && (total1Tahun > 0 || totalMasukKeseluruhan > 0)) {
    statusBayar = 'lunas';
  } else if (bGenap > 0 || kelebihanDariGanjil > 0 || totalMasukKeseluruhan > 0) {
    statusBayar = 'belum_lunas';
  } else {
    statusBayar = 'belum_bayar';
  }

  return {
    targetGanjil,
    targetGenap,
    targetSemester: targetGenap,
    jumlahSemester: bGenap,
    bawaanSemesterLalu: selisihGanjil,
    kelebihanDariGanjil,
    tunggakanDariGanjil,
    kreditSemester: kreditGenapEfektif,
    selisihSemester,
    sisaTunggakan,
    kelebihanBayar,
    statusBayar,
  };
}
