/**
 * Helper terpusat untuk istilah penilaian Kurikulum Merdeka (Tugas 1-4, PSTS, PSAS/PSAT/PSAJ, Ujian Praktik)
 * dan penarikan otomatis nilai kolom terakhir dari hasil Ujian CBT (cbt_sesi_siswa).
 *
 * Catatan kompatibilitas DB:
 * - Tabel `nilai_siswa` menyimpan `jenis_nilai` sebagai 'Tugas 1'..'Tugas 4', 'PTS', 'PAS', dan 'Ujian Praktik'
 *   agar 100% kompatibel dengan Rapor Guru, Rapor Siswa, dan data historis.
 */

import { getOperationalDate } from './dateUtils';

export const UJIAN_PRAKTIK_ALIASES = ['Ujian Praktik', 'Ujian Praktek', 'Praktik', 'Praktek'];

export function isUjianPraktikJenis(jenisNilai: string | null | undefined): boolean {
  const upper = String(jenisNilai || '').trim().toUpperCase();
  return (
    upper === 'UJIAN PRAKTIK' ||
    upper === 'UJIAN PRAKTEK' ||
    upper === 'PRAKTIK' ||
    upper === 'PRAKTEK'
  );
}

export interface CbtFinalScoreInfo {
  nilai: number;
  rawNilai: number;
  namaUjian: string;
  jenisUjian: string;
  tanggalUjian: string;
  jadwalId: number;
  sesiId: number;
  isSimulasi: boolean;
  waktuSelesai: number;
}

export function parseTingkatNumber(tingkat: any, namaKelas = ''): number | null {
  const check = (val: any): number | null => {
    if (val === null || val === undefined) return null;
    const str = String(val).trim().toUpperCase();
    if (!str) return null;
    const digitMatch = str.match(/\b([789])\b/) || str.match(/^([789])/);
    if (digitMatch) return Number(digitMatch[1]);
    if (/\bIX\b|^IX/.test(str)) return 9;
    if (/\bVIII\b|^VIII/.test(str)) return 8;
    if (/\bVII\b|^VII/.test(str)) return 7;
    return null;
  };
  return check(tingkat) ?? check(namaKelas);
}

/**
 * Menentukan label judul kolom ujian akhir semester berdasarkan semester dan jenjang/tingkat:
 * - Semester Ganjil (semua tingkat 7/8/9) -> PSAS
 * - Semester Genap tingkat 7 & 8 -> PSAT
 * - Semester Genap tingkat 9 -> PSAJ
 * - Jika semester === 'Semua' -> 'PSAS / PSAJ' (tingkat 9) atau 'PSAS / PSAT' (tingkat 7/8)
 */
export function getKolomUjianAkhirLabel(semester: string, tingkat: any, namaKelas = ''): string {
  const sem = String(semester || '').trim().toLowerCase();
  const tingkatNum = parseTingkatNumber(tingkat, namaKelas);

  if (sem === 'semua') {
    return tingkatNum === 9 ? 'PSAS / PSAJ' : 'PSAS / PSAT';
  }
  if (sem === 'genap') {
    return tingkatNum === 9 ? 'PSAJ' : 'PSAT';
  }
  return 'PSAS';
}

/**
 * Mengonversi kode `jenis_nilai` dari database ke label tampilan istilah terbaru.
 */
export function getDisplayJenisNilai(
  jenisNilai: string | null | undefined,
  semester = 'Ganjil',
  tingkat: any = null,
  namaKelas = ''
): string {
  const raw = String(jenisNilai || '').trim();
  const upper = raw.toUpperCase();
  if (upper === 'PTS' || upper === 'UTS' || upper === 'PSTS') return 'PSTS';
  if (
    upper === 'PAS' ||
    upper === 'PAT' ||
    upper === 'UAS' ||
    upper === 'PSAS' ||
    upper === 'PSAT' ||
    upper === 'PSAJ'
  ) {
    return getKolomUjianAkhirLabel(semester || 'Ganjil', tingkat, namaKelas);
  }
  if (isUjianPraktikJenis(raw)) return 'Ujian Praktik';
  return raw || 'Tugas';
}

export function getDefaultTahunPelajaran(now = getOperationalDate()): string {
  const year = now.getFullYear();
  return now.getMonth() >= 6 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}

export function getDefaultSemester(now = getOperationalDate()): 'Ganjil' | 'Genap' {
  return now.getMonth() >= 6 ? 'Ganjil' : 'Genap';
}

export function getDaftarTahunPelajaran(
  startYear = 2023,
  now = getOperationalDate()
): string[] {
  const currentYear = now.getFullYear();
  const activeStartYear = now.getMonth() >= 6 ? currentYear : currentYear - 1;
  const maxStart = activeStartYear + 1;
  const list: string[] = [];
  for (let y = maxStart; y >= startYear; y--) {
    list.push(`${y}/${y + 1}`);
  }
  return list;
}

export function getSemesterDateRange(
  tahunAjaran: string,
  semester: string
): { startDate: string; endDate: string } | null {
  const match = String(tahunAjaran || '').match(/(\d{4})\s*\/\s*(\d{4})/);
  if (!match) return null;
  const y1 = Number(match[1]);
  const y2 = Number(match[2]);
  const sem = String(semester || '').trim().toLowerCase();
  if (sem === 'genap') {
    return { startDate: `${y2}-01-01`, endDate: `${y2}-06-30` };
  }
  return { startDate: `${y1}-07-01`, endDate: `${y1}-12-31` };
}

function normalizeTahunAjaran(val: any): string {
  return String(val || '').replace(/\s+/g, '');
}

export function isMatchingFinalExamJadwal(jadwal: any, targetLabel: string, sop: any = null): boolean {
  const rawJenis = String(jadwal?.jenis_ujian || sop?.jenis_ujian || '').trim().toUpperCase();
  const rawNama = String(jadwal?.nama_ujian || '').trim().toUpperCase();
  const target = String(targetLabel || 'PSAS').trim().toUpperCase();

  const isExcludedToken = (text: string) => /\b(PSTS|PTS|UTS|FORMATIF|TUGAS|UH)\b/.test(text);
  if (rawJenis && isExcludedToken(rawJenis)) return false;
  if (!rawJenis && isExcludedToken(rawNama)) return false;

  const source = rawJenis || rawNama;
  if (!source) return false;

  if (target === 'PSAS') {
    return /\b(PSAS|PAS|UAS)\b/.test(source) || source.includes('AKHIR SEMESTER');
  }
  if (target === 'PSAT') {
    return /\b(PSAT|PAT|UKK)\b/.test(source) || source.includes('AKHIR TAHUN');
  }
  if (target === 'PSAJ') {
    return (
      /\b(PSAJ|US|AM)\b/.test(source) ||
      source.includes('AKHIR JENJANG') ||
      source.includes('UJIAN SEKOLAH')
    );
  }
  return false;
}

export function filterMatchingCbtFinalJadwals(
  jadwals: any[] = [],
  sopMap: Record<string, any> = {},
  options: { tahunAjaran: string; semester: string; kelasId?: any; targetLabel: string }
): any[] {
  const { tahunAjaran, semester, kelasId, targetLabel } = options;
  const dateRange = getSemesterDateRange(tahunAjaran, semester);
  const normTargetTahun = normalizeTahunAjaran(tahunAjaran);
  const normTargetSem = String(semester || '').trim().toLowerCase();

  return (jadwals || []).filter((j) => {
    if (j.kelas_id !== null && j.kelas_id !== undefined && String(j.kelas_id).trim() !== '') {
      if (kelasId !== null && kelasId !== undefined && Number(j.kelas_id) !== Number(kelasId)) {
        return false;
      }
    }

    const sop = j.sop_id ? sopMap[j.sop_id] || sopMap[String(j.sop_id)] || null : null;

    if (!isMatchingFinalExamJadwal(j, targetLabel, sop)) {
      return false;
    }

    if (sop?.tahun_ajaran && sop?.semester) {
      const sopTahun = normalizeTahunAjaran(sop.tahun_ajaran);
      const sopSem = String(sop.semester).trim().toLowerCase();
      if (sopTahun !== normTargetTahun || sopSem !== normTargetSem) {
        return false;
      }
      return true;
    }

    if (dateRange && j.tanggal_ujian) {
      const tgl = String(j.tanggal_ujian).slice(0, 10);
      return tgl >= dateRange.startDate && tgl <= dateRange.endDate;
    }

    return false;
  });
}

function isSimulasiJadwal(jadwal: any): boolean {
  const text = `${jadwal?.nama_ujian || ''} ${jadwal?.jenis_ujian || ''}`.toLowerCase();
  return /simulasi|try\s*out|uji\s*coba|latihan/.test(text);
}

export function resolveCbtFinalScoresMap(
  matchedJadwals: any[] = [],
  sesiList: any[] = []
): Map<number, CbtFinalScoreInfo> {
  const jadwalById = new Map<number, any>();
  (matchedJadwals || []).forEach((j) => jadwalById.set(Number(j.id), j));

  const bestBySiswa = new Map<number, CbtFinalScoreInfo>();

  (sesiList || []).forEach((sesi) => {
    const status = String(sesi?.status || '').trim().toLowerCase();
    if (status !== 'selesai') return;

    if (sesi.nilai_akhir === null || sesi.nilai_akhir === undefined || sesi.nilai_akhir === '') return;
    const rawNilai = Number(sesi.nilai_akhir);
    if (Number.isNaN(rawNilai)) return;

    const siswaId = Number(sesi.siswa_id);
    if (!siswaId) return;

    const jadwal = jadwalById.get(Number(sesi.jadwal_id)) || null;
    const simulasi = jadwal ? isSimulasiJadwal(jadwal) : false;
    const tanggalUjian = String(jadwal?.tanggal_ujian || '').slice(0, 10);
    const waktuSelesai = sesi.waktu_selesai ? new Date(sesi.waktu_selesai).getTime() || 0 : 0;
    const sesiId = Number(sesi.id) || 0;

    const candidate: CbtFinalScoreInfo = {
      nilai: Math.min(100, Math.max(0, Math.round(rawNilai))),
      rawNilai: Number(rawNilai.toFixed(2)),
      namaUjian: jadwal?.nama_ujian || jadwal?.jenis_ujian || 'Ujian CBT',
      jenisUjian: jadwal?.jenis_ujian || '',
      tanggalUjian,
      jadwalId: Number(sesi.jadwal_id) || 0,
      sesiId,
      isSimulasi: simulasi,
      waktuSelesai,
    };

    const existing = bestBySiswa.get(siswaId);
    if (!existing) {
      bestBySiswa.set(siswaId, candidate);
      return;
    }

    const candidateBetter =
      (existing.isSimulasi && !candidate.isSimulasi) ||
      (existing.isSimulasi === candidate.isSimulasi &&
        (candidate.tanggalUjian > existing.tanggalUjian ||
          (candidate.tanggalUjian === existing.tanggalUjian &&
            (candidate.waktuSelesai > existing.waktuSelesai ||
              (candidate.waktuSelesai === existing.waktuSelesai && candidate.sesiId > existing.sesiId)))));

    if (candidateBetter) {
      bestBySiswa.set(siswaId, candidate);
    }
  });

  return bestBySiswa;
}

export async function fetchCbtFinalScores(
  supabaseClient: any,
  params: {
    tahunAjaran: string;
    semester: string;
    kelasObj: any;
    mapelObj: any;
    siswaIds: number[];
    targetLabel: string;
  }
): Promise<{ scoreMap: Map<number, CbtFinalScoreInfo>; matchedJadwals: any[]; error: string | null }> {
  const { tahunAjaran, semester, kelasObj, mapelObj, siswaIds = [], targetLabel } = params;
  try {
    if (!mapelObj?.id || !siswaIds.length) {
      return { scoreMap: new Map(), matchedJadwals: [], error: null };
    }

    const { data: jadwals, error: jErr } = await supabaseClient
      .from('cbt_jadwal_ujian')
      .select('id, sop_id, nama_ujian, jenis_ujian, tanggal_ujian, kelas_id, mapel_id, status')
      .eq('mapel_id', mapelObj.id);

    if (jErr) throw jErr;
    if (!jadwals || jadwals.length === 0) {
      return { scoreMap: new Map(), matchedJadwals: [], error: null };
    }

    const sopIds = [...new Set(jadwals.map((j: any) => j.sop_id).filter(Boolean))];
    const sopMap: Record<string, any> = {};
    if (sopIds.length > 0) {
      const { data: sops } = await supabaseClient
        .from('cbt_sop_persetujuan')
        .select('id, tahun_ajaran, semester, jenis_ujian')
        .in('id', sopIds);
      (sops || []).forEach((s: any) => {
        sopMap[s.id] = s;
        sopMap[String(s.id)] = s;
      });
    }

    const matchedJadwals = filterMatchingCbtFinalJadwals(jadwals, sopMap, {
      tahunAjaran,
      semester,
      kelasId: kelasObj?.id,
      targetLabel,
    });

    if (matchedJadwals.length === 0) {
      return { scoreMap: new Map(), matchedJadwals: [], error: null };
    }

    const matchedJadwalIds = matchedJadwals.map((j: any) => j.id);
    const { data: sesiList, error: sErr } = await supabaseClient
      .from('cbt_sesi_siswa')
      .select('id, jadwal_id, siswa_id, nilai_akhir, status, waktu_selesai')
      .in('jadwal_id', matchedJadwalIds)
      .in('siswa_id', siswaIds)
      .eq('status', 'selesai');

    if (sErr) throw sErr;

    const scoreMap = resolveCbtFinalScoresMap(matchedJadwals, sesiList || []);
    return { scoreMap, matchedJadwals, error: null };
  } catch (err: any) {
    console.error('Error fetchCbtFinalScores:', err);
    return {
      scoreMap: new Map(),
      matchedJadwals: [],
      error: err?.message || 'Gagal mengambil nilai CBT',
    };
  }
}

export function parseRawCapaianTp(rawValue: any): { optimal: number[]; peningkatan: number[] } {
  if (!rawValue) return { optimal: [], peningkatan: [] };
  if (typeof rawValue === 'object') {
    return {
      optimal: Array.isArray(rawValue.optimal)
        ? rawValue.optimal.map(Number).filter(Number.isFinite)
        : [],
      peningkatan: Array.isArray(rawValue.peningkatan)
        ? rawValue.peningkatan.map(Number).filter(Number.isFinite)
        : [],
    };
  }
  const str = String(rawValue).trim();
  if (!str) return { optimal: [], peningkatan: [] };
  try {
    const parsed = JSON.parse(str);
    if (parsed && typeof parsed === 'object') {
      return {
        optimal: Array.isArray(parsed.optimal)
          ? parsed.optimal.map(Number).filter(Number.isFinite)
          : [],
        peningkatan: Array.isArray(parsed.peningkatan)
          ? parsed.peningkatan.map(Number).filter(Number.isFinite)
          : [],
      };
    }
  } catch {
    // Fallback format lama: string ID dipisah koma ("12,13")
  }
  const legacyIds = str
    .split(',')
    .map((id) => Number(id.trim()))
    .filter((id) => Number.isFinite(id) && id > 0);
  return { optimal: legacyIds, peningkatan: [] };
}

export function extractTpIdsFromNilaiRows(nilaiRows: any[] = []): number[] {
  const idSet = new Set<number>();
  (nilaiRows || []).forEach((n) => {
    const raw = n?.id_tujuan_pemb ?? n?.id_tujuan_pembelajaran;
    if (!raw) return;
    const { optimal, peningkatan } = parseRawCapaianTp(raw);
    optimal.forEach((id) => idSet.add(id));
    peningkatan.forEach((id) => idSet.add(id));
  });
  return [...idSet];
}

/**
 * Memeriksa apakah nilai kolom `urutan` pada `data_mapel` terisi valid (> 0).
 * Mapel dengan `urutan` kosong (null, undefined, string kosong, NaN, atau <= 0)
 * tidak ditampilkan pada halaman rapor (Rapor Digital Siswa maupun Cetak Rapor Wali Kelas).
 */
export function hasValidRaporUrutan(urutan: any): boolean {
  if (urutan === null || urutan === undefined) return false;
  const str = String(urutan).trim();
  if (!str) return false;
  const num = Number(str);
  return Number.isFinite(num) && num > 0;
}

/**
 * Menyaring dan mengurutkan daftar `data_mapel` untuk tampilan rapor.
 */
export function filterMapelForRapor<T extends { urutan?: any }>(mapelList: T[] = []): T[] {
  return (mapelList || [])
    .filter((m) => hasValidRaporUrutan(m?.urutan))
    .sort((a, b) => Number(a.urutan) - Number(b.urutan));
}

/**
 * Mengambil nilai KKM akademik sebuah mata pelajaran dari relasi `kkm_mapel` (fallback 75).
 */
export function resolveMapelKkm(mapel: any, defaultKkm = 75): number {
  const rel = mapel?.kkm_mapel;
  const raw = Array.isArray(rel) ? rel[0]?.kkm_akademik : rel?.kkm_akademik;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : defaultKkm;
}

/**
 * Memeriksa apakah suatu nilai angka terisi dan berada di bawah KKM (< kkm).
 */
export function isScoreBelowKkm(score: any, kkm = 75): boolean {
  if (score === null || score === undefined || score === '') return false;
  const num = Number(score);
  const kkmNum = Number(kkm);
  if (!Number.isFinite(num) || !Number.isFinite(kkmNum)) return false;
  return num < kkmNum;
}

/**
 * Mengekstrak Nilai Harian 1–4 (Tugas 1–4, termasuk fallback legacy 'Tugas') dan PSTS (PTS/PSTS/UTS)
 * dari baris `nilai_siswa` satu mata pelajaran untuk halaman pertama cetakan rapor.
 */
export function extractRaporHarianDanPstsFromNilaiMapel(nilaiMapel: any[] = []): {
  nh1: number | null;
  nh2: number | null;
  nh3: number | null;
  nh4: number | null;
  psts: number | null;
} {
  const parseVal = (row: any): number | null => {
    if (!row || row.nilai_siswa === null || row.nilai_siswa === undefined || row.nilai_siswa === '') {
      return null;
    }
    const num = Number(row.nilai_siswa);
    return Number.isFinite(num) ? num : null;
  };

  const findByAliases = (aliases: string[]): number | null => {
    const upperSet = new Set(aliases.map((a) => a.toUpperCase()));
    const match = (nilaiMapel || []).find((x) =>
      upperSet.has(String(x?.jenis_nilai || '').trim().toUpperCase())
    );
    return parseVal(match);
  };

  let nh1 = findByAliases(['Tugas 1']);
  const nh2 = findByAliases(['Tugas 2']);
  const nh3 = findByAliases(['Tugas 3']);
  const nh4 = findByAliases(['Tugas 4']);
  if (nh1 === null) {
    nh1 = findByAliases(['Tugas']);
  }
  const psts = findByAliases(['PSTS', 'PTS', 'UTS']);

  return { nh1, nh2, nh3, nh4, psts };
}

/**
 * Mengembalikan teks Capaian Kompetensi secara terpisah antara paragraf TP Tercapai Optimal
 * dan paragraf TP Perlu Peningkatan (tanpa menggabungkannya dalam satu paragraf).
 */
export function buildCapaianKompetensiPartsFromNilaiMapel(
  nilaiMapel: any[] = [],
  tpData: any[] = []
): { optimal: string | null; peningkatan: string | null } {
  const optimalIds = new Set<number>();
  const peningkatanIds = new Set<number>();

  (nilaiMapel || []).forEach((n) => {
    const raw = n?.id_tujuan_pemb ?? n?.id_tujuan_pembelajaran;
    if (!raw) return;
    const { optimal, peningkatan } = parseRawCapaianTp(raw);
    optimal.forEach((id) => optimalIds.add(id));
    peningkatan.forEach((id) => peningkatanIds.add(id));
  });

  optimalIds.forEach((id) => peningkatanIds.delete(id));

  const tpById = new Map<number, string>();
  (tpData || []).forEach((t) => tpById.set(Number(t.id), t.tujuan_pembelajaran));

  const tpsOptimal: string[] = [];
  optimalIds.forEach((id) => {
    const text = tpById.get(id);
    if (text && !tpsOptimal.includes(text)) tpsOptimal.push(text);
  });

  const tpsPeningkatan: string[] = [];
  peningkatanIds.forEach((id) => {
    const text = tpById.get(id);
    if (text && !tpsPeningkatan.includes(text)) tpsPeningkatan.push(text);
  });

  const optimal =
    tpsOptimal.length > 0
      ? `Mencapai Kompetensi dengan sangat baik dalam hal ${tpsOptimal.join(', ')}.`
      : null;
  const peningkatan =
    tpsPeningkatan.length > 0
      ? `Perlu peningkatan dalam hal ${tpsPeningkatan.join(', ')}.`
      : null;

  return { optimal, peningkatan };
}

export function buildCapaianKompetensiFromNilaiMapel(
  nilaiMapel: any[] = [],
  tpData: any[] = []
): string | null {
  const { optimal, peningkatan } = buildCapaianKompetensiPartsFromNilaiMapel(nilaiMapel, tpData);
  const parts = [optimal, peningkatan].filter(Boolean) as string[];
  return parts.length > 0 ? parts.join('\n\n') : null;
}

/**
 * Mengelompokkan daftar mata pelajaran untuk tampilan Rapor secara dinamis
 * sesuai persis dengan nama `kelompok` yang diinput pada Data Mata Pelajaran,
 * mengikuti urutan kemunculan (`urutan` ascending).
 */
export function groupMapelForRapor<T extends { kelompok?: string | null }>(
  mapelList: T[] = []
): { mapelGroups: { kelompok: string; items: T[] }[]; mapelWajib: T[]; mapelPilihan: T[] } {
  const groupMap = new Map<string, T[]>();
  const mapelWajib: T[] = [];
  const mapelPilihan: T[] = [];

  (mapelList || []).forEach((m) => {
    const rawKelompok = String(m?.kelompok || '').trim();
    const labelKelompok = rawKelompok || 'Mata Pelajaran Lainnya';

    if (!groupMap.has(labelKelompok)) {
      groupMap.set(labelKelompok, []);
    }
    groupMap.get(labelKelompok)!.push(m);

    const k = rawKelompok.toLowerCase();
    const isPilihan =
      k.includes('pilihan') ||
      k.includes('muatan lokal') ||
      k.includes('mulok') ||
      k === 'c' ||
      /^c\b/.test(k) ||
      /\bkelompok\s*c\b/.test(k);

    if (isPilihan) {
      mapelPilihan.push(m);
    } else {
      mapelWajib.push(m);
    }
  });

  const mapelGroups = Array.from(groupMap.entries()).map(([kelompok, items]) => ({
    kelompok,
    items,
  }));

  return { mapelGroups, mapelWajib, mapelPilihan };
}

/**
 * Mengambil seluruh baris `nilai_siswa` untuk daftar NIPD pada TP & Semester tertentu
 * dengan pagination agar cetak rapor tidak terpotong batas default 1.000 baris Supabase.
 */
export async function fetchAllNilaiForRapor(
  supabaseClient: any,
  params: { nipds: string[]; tahunAjaran: string; semester: string }
): Promise<any[]> {
  const cleanNipds = [
    ...new Set((params.nipds || []).map((n) => String(n || '').trim()).filter(Boolean)),
  ];
  if (cleanNipds.length === 0) return [];

  const pageSize = 1000;
  let from = 0;
  let allRows: any[] = [];

  while (true) {
    const { data, error } = await supabaseClient
      .from('nilai_siswa')
      .select('*')
      .in('nipd', cleanNipds)
      .eq('tahun_ajaran', params.tahunAjaran)
      .eq('semester', params.semester)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    const rows = data || [];
    allRows = allRows.concat(rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }

  return allRows;
}

export interface StudentMergedNilaiRow {
  id: string | number;
  id_mapel: string;
  jenis_nilai: string;
  nilai_siswa: number;
  tahun_ajaran: string;
  semester: string;
  created_at: string | null;
  source: 'nilai_siswa' | 'cbt';
  cbt_nama_ujian?: string;
  cbt_raw_nilai?: number;
  cbt_tanggal_ujian?: string;
  cbt_jadwal_id?: number;
  cbt_sesi_id?: number;
  [key: string]: any;
}

/**
 * Mengklasifikasikan jadwal ujian CBT ke slot penilaian resmi (`pts` atau `pas`).
 * Mengembalikan `null` untuk jadwal simulasi/tryout/latihan/formatif agar tidak mencemari nilai akademik.
 */
export function classifyCbtExamSlot(
  jadwal: any,
  sop: any = null
): { slot: 'pts' | 'pas'; jenisNilai: 'PTS' | 'PAS' } | null {
  if (!jadwal || isSimulasiJadwal(jadwal)) return null;

  const rawJenis = String(jadwal?.jenis_ujian || sop?.jenis_ujian || '').trim().toUpperCase();
  const rawNama = String(jadwal?.nama_ujian || '').trim().toUpperCase();
  const source = rawJenis || rawNama;
  if (!source) return null;

  if (/\b(FORMATIF|TUGAS|UH)\b/.test(source) || source.includes('ULANGAN HARIAN')) {
    return null;
  }

  if (/\b(PSTS|PTS|UTS)\b/.test(source) || source.includes('TENGAH SEMESTER')) {
    return { slot: 'pts', jenisNilai: 'PTS' };
  }

  if (
    /\b(PSAS|PAS|UAS|PSAT|PAT|UKK|PSAJ|US|AM)\b/.test(source) ||
    source.includes('AKHIR SEMESTER') ||
    source.includes('AKHIR TAHUN') ||
    source.includes('AKHIR JENJANG') ||
    source.includes('UJIAN SEKOLAH')
  ) {
    return { slot: 'pas', jenisNilai: 'PAS' };
  }

  return null;
}

/**
 * Menentukan Tahun Pelajaran & Semester untuk jadwal/sesi CBT
 * (prioritas data SOP; fallback ke kalender akademik berdasarkan tanggal_ujian / waktu_selesai).
 */
export function resolveCbtPeriod(
  jadwal: any,
  sop: any = null,
  sesi: any = null
): { tahunAjaran: string; semester: string } {
  const normSem = (val: any) => {
    const s = String(val || '').trim().toLowerCase();
    if (s === 'genap') return 'Genap';
    if (s === 'ganjil') return 'Ganjil';
    return String(val || '').trim();
  };

  if (sop?.tahun_ajaran && sop?.semester) {
    return {
      tahunAjaran: normalizeTahunAjaran(sop.tahun_ajaran),
      semester: normSem(sop.semester),
    };
  }

  const rawDate = String(jadwal?.tanggal_ujian || sesi?.waktu_selesai || '').slice(0, 10);
  const match = rawDate.match(/^(\d{4})-(\d{2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month >= 7) {
      return { tahunAjaran: `${year}/${year + 1}`, semester: 'Ganjil' };
    }
    return { tahunAjaran: `${year - 1}/${year}`, semester: 'Genap' };
  }

  return {
    tahunAjaran: getDefaultTahunPelajaran(),
    semester: getDefaultSemester(),
  };
}

function resolveNilaiRowSlot(jenisNilai: any): 'pts' | 'pas' | null {
  const upper = String(jenisNilai || '').trim().toUpperCase();
  if (upper === 'PTS' || upper === 'PSTS' || upper === 'UTS') return 'pts';
  if (['PAS', 'PAT', 'UAS', 'PSAS', 'PSAT', 'PSAJ'].includes(upper)) return 'pas';
  return null;
}

function buildCanShowCbtScoreFn(pengaturanRows: any[] = []): (jadwalId: any) => boolean {
  if (!Array.isArray(pengaturanRows) || pengaturanRows.length === 0) {
    return () => true;
  }
  const globalRow =
    pengaturanRows.find((p) => p?.jadwal_id === null || p?.jadwal_id === undefined) ||
    pengaturanRows[0];
  const globalShow = globalRow?.tampilkan_hasil !== false;

  const perJadwal = new Map<number, boolean>();
  pengaturanRows.forEach((p) => {
    if (p?.jadwal_id !== null && p?.jadwal_id !== undefined) {
      const jId = Number(p.jadwal_id);
      if (!perJadwal.has(jId)) {
        perJadwal.set(jId, Boolean(p.tampilkan_hasil));
      }
    }
  });

  return (jadwalId: any) => {
    const jId = Number(jadwalId);
    if (perJadwal.has(jId)) return perJadwal.get(jId)!;
    return globalShow;
  };
}

/**
 * Mengambil seluruh nilai milik satu siswa dengan menggabungkan:
 * 1. Nilai resmi dari tabel `nilai_siswa` (Tugas 1-4, PSTS, PSAS/PSAT/PSAJ) — prioritas utama bila sudah disimpan guru.
 * 2. Nilai Ujian CBT yang berstatus `selesai` dari `cbt_sesi_siswa` (non-simulasi, mengikuti `tampilkan_hasil`)
 *    untuk slot PSTS / PSAS-PSAT-PSAJ yang belum disimpan guru ke `nilai_siswa`.
 */
export async function fetchStudentMergedNilai(
  supabaseClient: any,
  params: { siswa: any; filterTahun?: string; filterSemester?: string }
): Promise<{
  rows: StudentMergedNilaiRow[];
  availableTahun: string[];
  cbtAddedCount: number;
  error: string | null;
}> {
  const { siswa, filterTahun = 'Semua', filterSemester = 'Semua' } = params;
  const nipdCandidates = [
    ...new Set(
      [siswa?.nipd, siswa?.nisn, siswa?.nis]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    ),
  ];

  let resolvedSiswaId: number | null = siswa?.id ? Number(siswa.id) : null;
  if (!resolvedSiswaId && nipdCandidates.length > 0) {
    const orParts: string[] = [];
    nipdCandidates.forEach((code) => {
      orParts.push(`nipd.eq.${code}`, `nisn.eq.${code}`);
    });
    const { data: swRows } = await supabaseClient
      .from('data_siswa')
      .select('id, status_keaktifan')
      .or(orParts.join(','))
      .limit(5);
    const activeRow =
      (swRows || []).find(
        (r: any) => String(r?.status_keaktifan || '').trim().toLowerCase() === 'aktif'
      ) || (swRows || [])[0];
    if (activeRow?.id) resolvedSiswaId = Number(activeRow.id);
  }

  if (nipdCandidates.length === 0 && !resolvedSiswaId) {
    return { rows: [], availableTahun: [], cbtAddedCount: 0, error: null };
  }

  const [nilaiRes, sesiRes, pengaturanRes] = await Promise.all([
    nipdCandidates.length > 0
      ? supabaseClient
          .from('nilai_siswa')
          .select('*')
          .in('nipd', nipdCandidates)
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    resolvedSiswaId
      ? supabaseClient
          .from('cbt_sesi_siswa')
          .select('id, jadwal_id, siswa_id, status, nilai_akhir, waktu_selesai')
          .eq('siswa_id', resolvedSiswaId)
          .eq('status', 'selesai')
      : Promise.resolve({ data: [], error: null }),
    resolvedSiswaId
      ? supabaseClient
          .from('cbt_pengaturan_ujian')
          .select('id, jadwal_id, tampilkan_hasil, updated_at')
          .order('updated_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (nilaiRes.error) throw nilaiRes.error;

  const manualRowsAll: any[] = nilaiRes.data || [];
  const sesiList: any[] = sesiRes?.error ? [] : (sesiRes?.data || []);
  const pengaturanList: any[] = pengaturanRes?.error ? [] : (pengaturanRes?.data || []);
  const canShowCbtScore = buildCanShowCbtScoreFn(pengaturanList);

  const availableTahunSet = new Set<string>();
  manualRowsAll.forEach((r) => {
    if (r?.tahun_ajaran) availableTahunSet.add(normalizeTahunAjaran(r.tahun_ajaran));
  });

  const normFilterTahun =
    filterTahun && filterTahun !== 'Semua' ? normalizeTahunAjaran(filterTahun) : null;
  const normFilterSem =
    filterSemester && filterSemester !== 'Semua'
      ? String(filterSemester).trim().toLowerCase()
      : null;

  const matchesPeriod = (tahunVal: any, semVal: any) => {
    if (normFilterTahun && normalizeTahunAjaran(tahunVal) !== normFilterTahun) return false;
    if (normFilterSem && String(semVal || '').trim().toLowerCase() !== normFilterSem) return false;
    return true;
  };

  const filteredManualRows: StudentMergedNilaiRow[] = manualRowsAll
    .filter((r) => matchesPeriod(r?.tahun_ajaran, r?.semester))
    .map((r) => ({ ...r, id_mapel: String(r.id_mapel), source: 'nilai_siswa' as const }));

  const existingOfficialSlots = new Set<string>();
  filteredManualRows.forEach((r) => {
    const slot = resolveNilaiRowSlot(r?.jenis_nilai);
    if (!slot) return;
    if (
      r?.nilai_siswa === null ||
      r?.nilai_siswa === undefined ||
      String(r.nilai_siswa).trim() === ''
    ) {
      return;
    }
    if (Number.isNaN(Number(r.nilai_siswa))) return;
    const key = `${String(r.id_mapel)}|${slot}|${normalizeTahunAjaran(r.tahun_ajaran)}|${String(
      r.semester || ''
    )
      .trim()
      .toLowerCase()}`;
    existingOfficialSlots.add(key);
  });

  const cbtBestByKey = new Map<string, any>();
  if (sesiList.length > 0) {
    const jadwalIds = [...new Set(sesiList.map((s) => s.jadwal_id).filter(Boolean))];
    if (jadwalIds.length > 0) {
      const { data: jadwals } = await supabaseClient
        .from('cbt_jadwal_ujian')
        .select('id, sop_id, nama_ujian, jenis_ujian, tanggal_ujian, kelas_id, mapel_id, status')
        .in('id', jadwalIds);

      const jadwalById = new Map<number, any>();
      (jadwals || []).forEach((j: any) => jadwalById.set(Number(j.id), j));

      const sopIds = [...new Set((jadwals || []).map((j: any) => j.sop_id).filter(Boolean))];
      const sopById = new Map<number, any>();
      if (sopIds.length > 0) {
        const { data: sops } = await supabaseClient
          .from('cbt_sop_persetujuan')
          .select('id, tahun_ajaran, semester, jenis_ujian')
          .in('id', sopIds);
        (sops || []).forEach((s: any) => sopById.set(Number(s.id), s));
      }

      sesiList.forEach((sesi) => {
        if (sesi.nilai_akhir === null || sesi.nilai_akhir === undefined || sesi.nilai_akhir === '') {
          return;
        }
        const rawNilai = Number(sesi.nilai_akhir);
        if (Number.isNaN(rawNilai)) return;

        const jadwal = jadwalById.get(Number(sesi.jadwal_id)) || null;
        if (!jadwal || !jadwal.mapel_id) return;
        if (!canShowCbtScore(jadwal.id)) return;

        const sop = jadwal.sop_id ? sopById.get(Number(jadwal.sop_id)) || null : null;
        const slotInfo = classifyCbtExamSlot(jadwal, sop);
        if (!slotInfo) return;

        const { tahunAjaran, semester } = resolveCbtPeriod(jadwal, sop, sesi);
        if (tahunAjaran) availableTahunSet.add(tahunAjaran);

        if (!matchesPeriod(tahunAjaran, semester)) return;

        const slotKey = `${String(jadwal.mapel_id)}|${slotInfo.slot}|${normalizeTahunAjaran(
          tahunAjaran
        )}|${String(semester || '')
          .trim()
          .toLowerCase()}`;
        if (existingOfficialSlots.has(slotKey)) return;

        const tanggalUjian = String(jadwal.tanggal_ujian || '').slice(0, 10);
        const waktuSelesaiMs = sesi.waktu_selesai ? new Date(sesi.waktu_selesai).getTime() || 0 : 0;
        const sesiId = Number(sesi.id) || 0;

        const candidate = {
          id: `cbt-${sesiId}`,
          id_mapel: String(jadwal.mapel_id),
          jenis_nilai: slotInfo.jenisNilai,
          nilai_siswa: Math.min(100, Math.max(0, Math.round(rawNilai))),
          tahun_ajaran: tahunAjaran,
          semester,
          created_at: sesi.waktu_selesai || jadwal.tanggal_ujian || null,
          source: 'cbt' as const,
          cbt_nama_ujian: jadwal.nama_ujian || jadwal.jenis_ujian || 'Ujian CBT',
          cbt_raw_nilai: Number(rawNilai.toFixed(2)),
          cbt_tanggal_ujian: tanggalUjian,
          cbt_jadwal_id: Number(jadwal.id),
          cbt_sesi_id: sesiId,
          _tanggalSort: tanggalUjian,
          _waktuSort: waktuSelesaiMs,
        };

        const existing = cbtBestByKey.get(slotKey);
        if (!existing) {
          cbtBestByKey.set(slotKey, candidate);
          return;
        }

        const candidateBetter =
          candidate._tanggalSort > existing._tanggalSort ||
          (candidate._tanggalSort === existing._tanggalSort &&
            (candidate._waktuSort > existing._waktuSort ||
              (candidate._waktuSort === existing._waktuSort &&
                candidate.cbt_sesi_id > existing.cbt_sesi_id)));

        if (candidateBetter) {
          cbtBestByKey.set(slotKey, candidate);
        }
      });
    }
  }

  const cbtRows: StudentMergedNilaiRow[] = Array.from(cbtBestByKey.values()).map(
    ({ _tanggalSort, _waktuSort, ...clean }) => clean
  );

  const semOrder = (s: any) => (String(s || '').trim().toLowerCase() === 'genap' ? 2 : 1);
  const mergedRows = [...filteredManualRows, ...cbtRows].sort((a, b) => {
    const tA = normalizeTahunAjaran(a?.tahun_ajaran);
    const tB = normalizeTahunAjaran(b?.tahun_ajaran);
    if (tA !== tB) return tA.localeCompare(tB);
    const sDiff = semOrder(a?.semester) - semOrder(b?.semester);
    if (sDiff !== 0) return sDiff;
    const cA = String(a?.created_at || '');
    const cB = String(b?.created_at || '');
    return cA.localeCompare(cB);
  });

  return {
    rows: mergedRows,
    availableTahun: Array.from(availableTahunSet).sort(),
    cbtAddedCount: cbtRows.length,
    error: null,
  };
}

/**
 * Mengelompokkan baris nilai gabungan (manual + CBT) menjadi ringkasan per mata pelajaran
 * serta menghitung rata-rata keseluruhan yang konsisten antara Dashboard dan Halaman Nilai.
 */
export function groupStudentNilaiByMapel(
  rows: StudentMergedNilaiRow[] = [],
  mapelOrderDict: Record<string, any> = {}
) {
  const grouped: Record<string, any> = {};

  (rows || []).forEach((row) => {
    const mapelId = String(row.id_mapel);
    if (!grouped[mapelId]) {
      grouped[mapelId] = {
        id_mapel: mapelId,
        tugas1: null,
        tugas2: null,
        tugas3: null,
        tugas4: null,
        pts: null,
        pas: null,
        praktik: null,
        ptsFromCbt: false,
        pasFromCbt: false,
        ptsCbtInfo: null,
        pasCbtInfo: null,
        allScores: [],
      };
    }

    const val = parseFloat(String(row.nilai_siswa));
    if (Number.isNaN(val)) return;
    const jenis = String(row.jenis_nilai || '').trim();
    const isCbt = row.source === 'cbt';

    grouped[mapelId].allScores.push({ jenis, val, source: row.source || 'nilai_siswa' });

    if (jenis === 'Tugas 1') grouped[mapelId].tugas1 = val;
    else if (jenis === 'Tugas 2') grouped[mapelId].tugas2 = val;
    else if (jenis === 'Tugas 3') grouped[mapelId].tugas3 = val;
    else if (jenis === 'Tugas 4') grouped[mapelId].tugas4 = val;
    else if (jenis === 'PTS' || jenis === 'PSTS' || jenis === 'UTS') {
      grouped[mapelId].pts = val;
      grouped[mapelId].ptsFromCbt = isCbt;
      grouped[mapelId].ptsCbtInfo = isCbt ? row : null;
    } else if (['PAS', 'PAT', 'UAS', 'PSAS', 'PSAT', 'PSAJ'].includes(jenis)) {
      grouped[mapelId].pas = val;
      grouped[mapelId].pasFromCbt = isCbt;
      grouped[mapelId].pasCbtInfo = isCbt ? row : null;
    } else if (isUjianPraktikJenis(jenis)) {
      grouped[mapelId].praktik = val;
    } else if (
      jenis.toLowerCase().includes('tugas') ||
      jenis.toLowerCase().includes('harian') ||
      jenis.toLowerCase().includes('ph')
    ) {
      if (grouped[mapelId].tugas1 === null) grouped[mapelId].tugas1 = val;
      else if (grouped[mapelId].tugas2 === null) grouped[mapelId].tugas2 = val;
      else if (grouped[mapelId].tugas3 === null) grouped[mapelId].tugas3 = val;
      else if (grouped[mapelId].tugas4 === null) grouped[mapelId].tugas4 = val;
    }
  });

  const list = Object.values(grouped).sort((a: any, b: any) => {
    const infoA = mapelOrderDict[a.id_mapel];
    const infoB = mapelOrderDict[b.id_mapel];
    const urutanA = typeof infoA === 'object' ? (infoA?.urutan ?? 999) : 999;
    const urutanB = typeof infoB === 'object' ? (infoB?.urutan ?? 999) : 999;
    if (urutanA !== urutanB) return urutanA - urutanB;
    const nameA = typeof infoA === 'object' ? (infoA?.nama_mapel || infoA?.nama || '') : String(infoA || '');
    const nameB = typeof infoB === 'object' ? (infoB?.nama_mapel || infoB?.nama || '') : String(infoB || '');
    return nameA.localeCompare(nameB);
  });

  let totalSemuaMapel = 0;
  let countMapelWithScores = 0;
  list.forEach((item: any) => {
    const scores = [
      item.tugas1,
      item.tugas2,
      item.tugas3,
      item.tugas4,
      item.pts,
      item.pas,
      item.praktik,
    ].filter((v) => v !== null && v !== undefined);
    if (scores.length > 0) {
      const avg = scores.reduce((sum: number, v: number) => sum + v, 0) / scores.length;
      totalSemuaMapel += avg;
      countMapelWithScores += 1;
    }
  });

  const rataRataKeseluruhan =
    countMapelWithScores > 0 ? (totalSemuaMapel / countMapelWithScores).toFixed(1) : '0';

  return { list, countMapelWithScores, rataRataKeseluruhan };
}
