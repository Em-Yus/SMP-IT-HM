import { DEFAULT_CBT_KKM, normalizeCbtKkm } from '../services/cbt/scoringService';
import { autoFinalizeExpiredCbtSessions } from '../services/cbt/cbtAutoFinalizeService';

const ROMAN_TINGKAT_MAP: Record<string, number> = { VII: 7, VIII: 8, IX: 9 };

export interface RemedialStudentEntry {
  siswa_id: number | string;
  nama: string;
  reason: 'remedial' | 'susulan';
}

export interface RemedialMapelColumn {
  mapel_id: number;
  nama_mapel: string;
  kode_mapel: string;
  urutan: number;
  kkm: number;
  jadwalIds: Set<number>;
  appliesToAllKelas: boolean;
  targetKelasKeys: Set<string>;
}

export interface RemedialKelasRow {
  kelas_id: number | string;
  nama_kelas: string;
  tingkat: number;
  total_siswa_kelas: number;
  total_remedial_unik: number;
  cellsByMapelId: Record<number, RemedialStudentEntry[]>;
}

export interface RemedialDataset {
  jadwals: any[];
  kelasList: any[];
  siswaList: any[];
  sesiList: any[];
  kkmByMapelId: Record<string, number>;
  jenisUjianOptions: string[];
}

export function parseKelasSortMeta(kelasObj: any, fallbackName = '') {
  const nama = String(kelasObj?.nama_kelas || fallbackName || '').trim();
  const rawTingkat = Number(kelasObj?.tingkat);
  let tingkat = Number.isFinite(rawTingkat) && rawTingkat > 0 ? rawTingkat : 99;

  if (tingkat === 99 && nama) {
    const upper = nama.toUpperCase();
    if (upper.startsWith('VIII')) tingkat = ROMAN_TINGKAT_MAP.VIII;
    else if (upper.startsWith('VII')) tingkat = ROMAN_TINGKAT_MAP.VII;
    else if (upper.startsWith('IX')) tingkat = ROMAN_TINGKAT_MAP.IX;
    else {
      const m = upper.match(/\b([789])\b/);
      if (m) tingkat = Number(m[1]);
    }
  }

  return { tingkat, nama };
}

export function sortKelasList(list: any[]) {
  return [...(list || [])].sort((a, b) => {
    const ma = parseKelasSortMeta(a, a?.nama_kelas);
    const mb = parseKelasSortMeta(b, b?.nama_kelas);
    if (ma.tingkat !== mb.tingkat) return ma.tingkat - mb.tingkat;
    return ma.nama.localeCompare(mb.nama, 'id', { numeric: true, sensitivity: 'base' });
  });
}

/**
 * Mengambil seluruh dataset remedial CBT tanpa terpotong batas 1.000 baris Supabase.
 */
export async function fetchCbtRemedialDataset(supabase: any): Promise<RemedialDataset> {
  await autoFinalizeExpiredCbtSessions(supabase);

  const [jadwalRes, kelasRes, siswaRes, kkmRes] = await Promise.all([
    supabase
      .from('cbt_jadwal_ujian')
      .select(`
        id,
        nama_ujian,
        jenis_ujian,
        mapel_id,
        kelas_id,
        tanggal_ujian,
        status,
        data_mapel(id, nama_mapel, kode_mapel, urutan),
        data_kelas(id, nama_kelas)
      `)
      .order('id', { ascending: true }),
    supabase.from('data_kelas').select('id, nama_kelas, tingkat').order('nama_kelas'),
    supabase
      .from('data_siswa')
      .select('id, nama, nipd, nisn, kelas, status_keaktifan')
      .eq('status_keaktifan', 'Aktif')
      .neq('kelas', 'Calon Siswa')
      .order('nama', { ascending: true }),
    supabase.from('kkm_mapel').select('id, id_mapel, kkm_akademik').order('id', { ascending: false }),
  ]);

  if (jadwalRes.error) throw jadwalRes.error;
  if (kelasRes.error) throw kelasRes.error;
  if (siswaRes.error) throw siswaRes.error;

  const jadwals = (jadwalRes.data || []).filter((j: any) => j && j.mapel_id);
  const kelasList = sortKelasList(kelasRes.data || []);
  const siswaList = siswaRes.data || [];

  const kkmByMapelId: Record<string, number> = {};
  (kkmRes.data || []).forEach((row: any) => {
    const key = String(row.id_mapel);
    if (!(key in kkmByMapelId) && row.kkm_akademik !== null && row.kkm_akademik !== undefined) {
      kkmByMapelId[key] = normalizeCbtKkm(row.kkm_akademik, DEFAULT_CBT_KKM);
    }
  });

  // Chunk kueri cbt_sesi_siswa per 3 jadwal_id agar tidak terpotong limit 1.000 baris PostgREST
  const jadwalIds = jadwals.map((j: any) => j.id).filter(Boolean);
  const chunks: any[][] = [];
  for (let i = 0; i < jadwalIds.length; i += 3) {
    chunks.push(jadwalIds.slice(i, i + 3));
  }

  let sesiList: any[] = [];
  if (chunks.length > 0) {
    const sesiResults = await Promise.all(
      chunks.map((ids) =>
        supabase
          .from('cbt_sesi_siswa')
          .select('id, jadwal_id, siswa_id, status, nilai_akhir, waktu_selesai')
          .in('jadwal_id', ids)
      )
    );
    sesiResults.forEach((res: any) => {
      if (res.error) throw res.error;
      if (res.data) sesiList = sesiList.concat(res.data);
    });
  }

  const jenisSeen = new Set<string>();
  const jenisUjianOptions: string[] = [];
  [...jadwals].reverse().forEach((j: any) => {
    const jenis = String(j.jenis_ujian || '').trim();
    if (jenis && !jenisSeen.has(jenis)) {
      jenisSeen.add(jenis);
      jenisUjianOptions.push(jenis);
    }
  });

  return {
    jadwals,
    kelasList,
    siswaList,
    sesiList,
    kkmByMapelId,
    jenisUjianOptions,
  };
}

export function formatRemedialStudentLabel(index: number, entry: RemedialStudentEntry): string {
  const tag = entry?.reason === 'susulan' ? '(S)' : '(R)';
  return `${index + 1}. ${entry?.nama || ''} ${tag}`;
}

function normalizeMultiFilter(filterValue?: string | string[]): string[] {
  if (!filterValue || filterValue === 'all') return [];
  if (Array.isArray(filterValue)) {
    return filterValue
      .map((v) => String(v ?? '').trim())
      .filter((v) => v && v.toLowerCase() !== 'all');
  }
  const single = String(filterValue).trim();
  return single && single.toLowerCase() !== 'all' ? [single] : [];
}

export function buildRemedialMatrix({
  jadwals = [],
  kelasList = [],
  siswaList = [],
  sesiList = [],
  kkmByMapelId = {},
  jenisUjian = 'all',
  kelasFilter = 'all',
  mapelFilter = 'all',
  searchQuery = '',
  includeBelumUjian = false,
}: {
  jadwals?: any[];
  kelasList?: any[];
  siswaList?: any[];
  sesiList?: any[];
  kkmByMapelId?: Record<string, number>;
  jenisUjian?: string;
  kelasFilter?: string | string[];
  mapelFilter?: string | string[];
  searchQuery?: string;
  includeBelumUjian?: boolean;
}) {
  const normalizedJenis = String(jenisUjian || 'all').trim();
  const filteredJadwals =
    normalizedJenis === 'all'
      ? jadwals
      : jadwals.filter((j) => String(j.jenis_ujian || '').trim() === normalizedJenis);

  const mapelMap = new Map<number, RemedialMapelColumn>();
  filteredJadwals.forEach((j) => {
    const mId = Number(j.mapel_id);
    if (!Number.isFinite(mId) || mId <= 0) return;
    const relMapel = Array.isArray(j.data_mapel) ? j.data_mapel[0] : j.data_mapel;
    const relKelas = Array.isArray(j.data_kelas) ? j.data_kelas[0] : j.data_kelas;

    if (!mapelMap.has(mId)) {
      mapelMap.set(mId, {
        mapel_id: mId,
        nama_mapel: relMapel?.nama_mapel || j.nama_ujian || `Mapel #${mId}`,
        kode_mapel: relMapel?.kode_mapel || '',
        urutan: relMapel?.urutan ?? 999,
        kkm: kkmByMapelId[String(mId)] ?? DEFAULT_CBT_KKM,
        jadwalIds: new Set<number>(),
        appliesToAllKelas: false,
        targetKelasKeys: new Set<string>(),
      });
    }

    const entry = mapelMap.get(mId)!;
    entry.jadwalIds.add(Number(j.id));
    if (!j.kelas_id) {
      entry.appliesToAllKelas = true;
    } else if (relKelas?.nama_kelas) {
      entry.targetKelasKeys.add(String(relKelas.nama_kelas).trim().toLowerCase());
    } else {
      const kObj = kelasList.find((k) => Number(k.id) === Number(j.kelas_id));
      if (kObj?.nama_kelas) {
        entry.targetKelasKeys.add(String(kObj.nama_kelas).trim().toLowerCase());
      }
    }
  });

  const allMapelColumns = Array.from(mapelMap.values()).sort((a, b) => {
    const ua = Number(a.urutan ?? 999);
    const ub = Number(b.urutan ?? 999);
    if (ua !== ub) return ua - ub;
    return String(a.nama_mapel).localeCompare(String(b.nama_mapel), 'id', { sensitivity: 'base' });
  });

  const selectedMapelKeys = new Set(normalizeMultiFilter(mapelFilter));
  const visibleMapelColumns =
    selectedMapelKeys.size === 0
      ? allMapelColumns
      : allMapelColumns.filter((m) => selectedMapelKeys.has(String(m.mapel_id)));

  const jadwalToMapelId = new Map<number, number>();
  filteredJadwals.forEach((j) => {
    jadwalToMapelId.set(Number(j.id), Number(j.mapel_id));
  });

  const sesiByMapelSiswa = new Map<string, any>();
  (sesiList || []).forEach((s) => {
    const mId = jadwalToMapelId.get(Number(s.jadwal_id));
    if (!mId || !s.siswa_id) return;
    const key = `${mId}:${Number(s.siswa_id)}`;
    const prev = sesiByMapelSiswa.get(key);
    if (!prev) {
      sesiByMapelSiswa.set(key, s);
      return;
    }
    const prevDone = prev.status === 'selesai' ? 1 : 0;
    const curDone = s.status === 'selesai' ? 1 : 0;
    if (curDone > prevDone) {
      sesiByMapelSiswa.set(key, s);
      return;
    }
    if (curDone === prevDone) {
      const prevTime = prev.waktu_selesai ? new Date(prev.waktu_selesai).getTime() : 0;
      const curTime = s.waktu_selesai ? new Date(s.waktu_selesai).getTime() : 0;
      if (curTime > prevTime || (curTime === prevTime && Number(s.id) > Number(prev.id))) {
        sesiByMapelSiswa.set(key, s);
      }
    }
  });

  const kelasObjByKey = new Map<string, any>();
  (kelasList || []).forEach((k) => {
    const key = String(k.nama_kelas || '').trim().toLowerCase();
    if (key) kelasObjByKey.set(key, k);
  });

  const studentsByKelasKey = new Map<string, any[]>();
  (siswaList || []).forEach((sw) => {
    const namaKelas = String(sw.kelas || '').trim();
    if (!namaKelas || namaKelas.toLowerCase() === 'calon siswa') return;
    const key = namaKelas.toLowerCase();
    if (!studentsByKelasKey.has(key)) studentsByKelasKey.set(key, []);
    studentsByKelasKey.get(key)!.push(sw);
    if (!kelasObjByKey.has(key)) {
      kelasObjByKey.set(key, { id: key, nama_kelas: namaKelas, tingkat: null });
    }
  });

  const allKelasRows = sortKelasList(
    Array.from(studentsByKelasKey.keys()).map((key) => kelasObjByKey.get(key))
  );

  const selectedKelasKeys = new Set(
    normalizeMultiFilter(kelasFilter).map((v) => v.toLowerCase())
  );
  const visibleKelasRows =
    selectedKelasKeys.size === 0
      ? allKelasRows
      : allKelasRows.filter(
          (k) =>
            selectedKelasKeys.has(String(k.id).toLowerCase()) ||
            selectedKelasKeys.has(String(k.nama_kelas).trim().toLowerCase())
        );

  const q = String(searchQuery || '').trim().toLowerCase();
  const uniqueStudentIds = new Set<number>();
  const mapelTotals: Record<number, number> = {};
  visibleMapelColumns.forEach((m) => {
    mapelTotals[m.mapel_id] = 0;
  });

  let totalRemedialCases = 0;
  let totalSusulanCases = 0;

  const rows: RemedialKelasRow[] = visibleKelasRows.map((kObj) => {
    const kKey = String(kObj.nama_kelas || '').trim().toLowerCase();
    const classStudents = [...(studentsByKelasKey.get(kKey) || [])].sort((a, b) =>
      String(a.nama || '').localeCompare(String(b.nama || ''), 'id', { sensitivity: 'base' })
    );

    const cellsByMapelId: Record<number, RemedialStudentEntry[]> = {};
    const classUniqueStudents = new Set<number>();

    visibleMapelColumns.forEach((mCol) => {
      const isTargetClass = mCol.appliesToAllKelas || mCol.targetKelasKeys.has(kKey);
      if (!isTargetClass) {
        cellsByMapelId[mCol.mapel_id] = [];
        return;
      }

      const items: RemedialStudentEntry[] = [];
      classStudents.forEach((sw) => {
        const nama = String(sw.nama || '').trim();
        if (q && !nama.toLowerCase().includes(q)) return;

        const sesi = sesiByMapelSiswa.get(`${mCol.mapel_id}:${Number(sw.id)}`);
        const isSelesai = sesi?.status === 'selesai';

        if (isSelesai) {
          const score =
            sesi.nilai_akhir !== null && sesi.nilai_akhir !== undefined ? Number(sesi.nilai_akhir) : 0;
          if (score < mCol.kkm) {
            items.push({
              siswa_id: sw.id,
              nama,
              reason: 'remedial',
            });
            uniqueStudentIds.add(Number(sw.id));
            classUniqueStudents.add(Number(sw.id));
            mapelTotals[mCol.mapel_id] += 1;
            totalRemedialCases += 1;
          }
        } else if (includeBelumUjian) {
          items.push({
            siswa_id: sw.id,
            nama,
            reason: 'susulan',
          });
          uniqueStudentIds.add(Number(sw.id));
          classUniqueStudents.add(Number(sw.id));
          mapelTotals[mCol.mapel_id] += 1;
          totalSusulanCases += 1;
        }
      });

      items.sort((a, b) => a.nama.localeCompare(b.nama, 'id', { sensitivity: 'base' }));
      cellsByMapelId[mCol.mapel_id] = items;
    });

    return {
      kelas_id: kObj.id,
      nama_kelas: kObj.nama_kelas,
      tingkat: parseKelasSortMeta(kObj, kObj.nama_kelas).tingkat,
      total_siswa_kelas: classStudents.length,
      total_remedial_unik: classUniqueStudents.size,
      cellsByMapelId,
    };
  });

  return {
    allMapelColumns,
    visibleMapelColumns,
    allKelasRows,
    rows,
    mapelTotals,
    summary: {
      totalUniqueStudents: uniqueStudentIds.size,
      totalRemedialCases,
      totalSusulanCases,
      totalCases: totalRemedialCases + totalSusulanCases,
      totalMapelCount: visibleMapelColumns.length,
      totalKelasCount: rows.length,
    },
  };
}
