/**
 * Helper terpusat perhitungan 2 versi peringkat siswa CBT (Mobile-App & Web-App 100% sinkron
 * dengan CbtLegerNilai.jsx / ujian/nilai.tsx):
 * 1. Peringkat Rombel (selalu dihitung untuk rombel siswa).
 * 2. Peringkat Angkatan (otomatis dihitung lintas rombel dalam 1 angkatan khusus jika angkatan
 *    memiliki > 1 rombel dan jadwal ujian bukan khusus 1 rombel tunggal).
 * Menggunakan standard competition ranking (#1, #1, #3) berdasar nilai akhir 2 desimal
 * dan hanya menghitung peserta aktif berstatus selesai.
 */

const ROMAN_TINGKAT_MAP: Record<string, string> = { VII: '7', VIII: '8', IX: '9' };
export const TINGKAT_ROMAN_LABEL: Record<string, string> = { '7': 'VII', '8': 'VIII', '9': 'IX' };

export interface StudentRankSummary {
  rank: number;
  total: number;
  scopeLabel: string;
  rombelRank: number;
  rombelTotal: number;
  rombelLabel: string;
  angkatanRank: number | null;
  angkatanTotal: number | null;
  angkatanLabel: string | null;
}

export interface ParticipantRankMeta {
  kelas: string;
  aktif: boolean;
}

export function resolveTingkatAngkatan(kelasObj: any, kelasNama?: string): string {
  const rawTingkat = String(kelasObj?.tingkat ?? '').trim().toUpperCase();
  if (rawTingkat) {
    if (ROMAN_TINGKAT_MAP[rawTingkat]) return ROMAN_TINGKAT_MAP[rawTingkat];
    const m = rawTingkat.match(/([789])/);
    if (m) return m[1];
    return rawTingkat;
  }
  const nama = String(kelasNama || '').trim().toUpperCase();
  const romanMatch = nama.match(/^(VIII|VII|IX)\b/);
  if (romanMatch) return ROMAN_TINGKAT_MAP[romanMatch[1]];
  const numMatch = nama.match(/\b([789])\b/) || nama.match(/^([789])/);
  if (numMatch) return numMatch[1];
  return '';
}

function normalizeKelasName(name?: string | null): string {
  return String(name || '').trim().toLowerCase();
}

export function isActiveStudentRow(siswaRow: any): boolean {
  if (!siswaRow) return false;
  const status = String(siswaRow.status_keaktifan || '').trim().toLowerCase();
  if (status && status !== 'aktif') return false;
  if (normalizeKelasName(siswaRow.kelas) === 'calon siswa') return false;
  return true;
}

export function computeStudentExamRanks(params: {
  mySiswaId?: string | number | null;
  myScore: number;
  myKelasNama?: string | null;
  jadwalKelasId?: string | number | null;
  finishedRows?: Array<{ siswa_id: any; nilai_akhir: any }>;
  participantMetaMap?: Map<string, ParticipantRankMeta>;
  allKelasRows?: Array<{ id?: any; nama_kelas?: string; tingkat?: string }>;
}): StudentRankSummary | null {
  const {
    mySiswaId,
    myScore,
    myKelasNama,
    jadwalKelasId = null,
    finishedRows = [],
    participantMetaMap = new Map<string, ParticipantRankMeta>(),
    allKelasRows = [],
  } = params;

  const kelasObjByNorm = new Map<string, any>();
  (allKelasRows || []).forEach((k) => {
    const norm = normalizeKelasName(k?.nama_kelas);
    if (norm) kelasObjByNorm.set(norm, k);
  });

  // Pastikan sesi milik siswa saat ini terwakili dengan nilai terbaru (anti read-after-write lag)
  const dedupBySiswa = new Map<string, { siswa_id: any; nilai_akhir: any }>();
  (finishedRows || []).forEach((r) => {
    if (!r?.siswa_id) return;
    dedupBySiswa.set(String(r.siswa_id), r);
  });
  if (mySiswaId !== undefined && mySiswaId !== null && myScore !== undefined && myScore !== null) {
    dedupBySiswa.set(String(mySiswaId), {
      siswa_id: mySiswaId,
      nilai_akhir: myScore,
    });
  }

  const enrichedRows: Array<{
    siswa_id: any;
    scoreKey: number;
    kelasNorm: string;
    tingkat: string;
  }> = [];

  dedupBySiswa.forEach((row, siswaIdKey) => {
    const meta = participantMetaMap.get(siswaIdKey);
    const isSelf = mySiswaId !== undefined && mySiswaId !== null && siswaIdKey === String(mySiswaId);
    if (meta && !meta.aktif && !isSelf) return;

    const rawKelas = meta?.kelas || (isSelf ? myKelasNama : '') || '';
    const kelasNorm = normalizeKelasName(rawKelas);
    if (kelasNorm === 'calon siswa' && !isSelf) return;

    const kObj = kelasObjByNorm.get(kelasNorm);
    const tingkat = resolveTingkatAngkatan(kObj, rawKelas);
    enrichedRows.push({
      siswa_id: row.siswa_id,
      scoreKey: Math.round(Number(row.nilai_akhir ?? 0) * 100),
      kelasNorm,
      tingkat,
    });
  });

  if (enrichedRows.length === 0) return null;

  const cleanMyKelas = String(myKelasNama || '').trim();
  const myKelasNorm = normalizeKelasName(cleanMyKelas);
  const myKelasObj = kelasObjByNorm.get(myKelasNorm);
  const myTingkat = resolveTingkatAngkatan(myKelasObj, cleanMyKelas);
  const myScoreKey = Math.round(Number(myScore ?? 0) * 100);

  // 1) Peringkat Rombel
  const sameClassRows = myKelasNorm
    ? enrichedRows.filter((r) => r.kelasNorm === myKelasNorm)
    : enrichedRows;
  const rombelCohort = sameClassRows.length > 0 ? sameClassRows : enrichedRows;
  const rombelRank = 1 + rombelCohort.filter((r) => r.scoreKey > myScoreKey).length;
  const rombelTotal = rombelCohort.length;
  const rombelLabel = sameClassRows.length > 0 && cleanMyKelas ? `Kelas ${cleanMyKelas}` : 'Peserta';

  // 2) Peringkat Angkatan (khusus bila angkatan > 1 rombel dan jadwal bukan khusus 1 rombel)
  let angkatanRank: number | null = null;
  let angkatanTotal: number | null = null;
  let angkatanLabel: string | null = null;

  if (myTingkat) {
    const sameTingkatRows = enrichedRows.filter((r) => r.tingkat === myTingkat);
    const rombelsInFinished = new Set(sameTingkatRows.map((r) => r.kelasNorm).filter(Boolean));
    const rombelsInMaster = new Set(
      (allKelasRows || [])
        .filter((k) => resolveTingkatAngkatan(k, k?.nama_kelas) === myTingkat)
        .map((k) => normalizeKelasName(k?.nama_kelas))
        .filter(Boolean)
    );

    const isMultiRombelAngkatan =
      rombelsInFinished.size > 1 || (!jadwalKelasId && rombelsInMaster.size > 1);

    if (isMultiRombelAngkatan && sameTingkatRows.length > 0) {
      angkatanRank = 1 + sameTingkatRows.filter((r) => r.scoreKey > myScoreKey).length;
      angkatanTotal = sameTingkatRows.length;
      angkatanLabel = `Angkatan Kelas ${TINGKAT_ROMAN_LABEL[myTingkat] || myTingkat}`;
    }
  }

  return {
    rank: rombelRank,
    total: rombelTotal,
    scopeLabel: rombelLabel,
    rombelRank,
    rombelTotal,
    rombelLabel,
    angkatanRank,
    angkatanTotal,
    angkatanLabel,
  };
}
