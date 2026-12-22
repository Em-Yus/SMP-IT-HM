/**
 * Helper terpusat untuk Dashboard Per Jabatan (Mobile-App — 100% sinkron dengan Web-App).
 * Mendukung seluruh 13 jabatan dari `data_jabatan`.
 */

import {
  resolveStudentBiayaMutu,
  computeSemesterTagihan,
} from './biayaMutuHelper';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  parseTingkatNumber,
} from './nilaiHelper';
import { getOperationalDayName } from './dateUtils';

export { getDefaultTahunPelajaran, getDefaultSemester, getDaftarTahunPelajaran };

export type RoleKey =
  | 'kepsek'
  | 'operator'
  | 'bendahara_sekolah'
  | 'bendahara_bos'
  | 'kurikulum'
  | 'kesiswaan'
  | 'tata_usaha'
  | 'wali_kelas'
  | 'guru_mapel'
  | 'guru_ngaji'
  | 'panitia_ujian'
  | 'panitia_spmb'
  | 'lainnya';

export interface OrderedRole {
  key: RoleKey;
  label: string;
  isPrimary: boolean;
}

export const WEB_TO_MOBILE_ROUTE: Record<string, string> = {
  '/data-lembaga': '/identitas',
  '/data-siswa': '/data-siswa',
  '/verval-daposis': '/verval-daposis',
  '/data-periodik-siswa': '/data-periodik',
  '/siswa-nonaktif': '/data-siswa-nonaktif',
  '/data-pegawai': '/data-pegawai',
  '/pegawai-nonaktif': '/data-pegawai-nonaktif',
  '/data-jabatan': '/data-jabatan',
  '/data-kelas': '/data-kelas',
  '/data-ruang': '/data-ruang',
  '/mata-pelajaran': '/mata-pelajaran',
  '/data-surat': '/data-surat',
  '/jadwal-guru': '/(guru-tabs)/jadwal',
  '/presensi-guru': '/(guru-tabs)/presensi',
  '/presensi-siswa': '/presensi-siswa',
  '/tujuan-pembelajaran': '/tujuan-pembelajaran',
  '/kelas-mengaji': '/mengaji',
  '/input-nilai': '/input-nilai',
  '/catatan-wali': '/catatan-wali',
  '/rapor-guru': '/rapor',
  '/cbt/sop-ujian': '/ujian/tata-tertib',
  '/cbt/jadwal': '/ujian/jadwal',
  '/cbt/bank-soal': '/ujian/jadwal',
  '/input-biaya-pengembangan-mutu': '/biaya-mutu',
  '/tagihan-siswa': '/tagihan-siswa',
  '/pemasukan-lainnya': '/pemasukan-lainnya',
  '/pengeluaran': '/pengeluaran',
  '/rekap-honor-guru': '/rekap-honor-guru',
  '/rekap-keuangan': '/rekap-keuangan',
  '/admin/pendaftaran-spmb': '/pendaftaran-spmb',
  '/verifikasi-ppdb': '/verifikasi-ppdb',
  '/prestasi': '/prestasi-siswa',
  '/ekstrakurikuler': '/ekstrakurikuler',
  '/kokurikuler': '/kokurikuler',
  '/cms-pengumuman': '/pengumuman',
  '/cms-galeri': '/galeri-website',
};

export function toLocalYmd(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatRupiah(nominal = 0): string {
  const n = Math.round(Number(nominal) || 0);
  const absFormatted = Math.abs(n).toLocaleString('id-ID');
  return n < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

export function formatRupiahCompact(nominal = 0): string {
  const n = Number(nominal) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2).replace('.', ',')} M`;
  if (abs >= 1_000_000) return `${sign}Rp ${(abs / 1_000_000).toFixed(1).replace('.', ',')} Jt`;
  return formatRupiah(n);
}

export function normalizeRoleKey(roleName: any): RoleKey | null {
  const lower = String(roleName || '').trim().toLowerCase();
  if (!lower) return null;

  if (lower.includes('kepala sekolah') || lower.includes('kepsek')) return 'kepsek';
  if (lower.includes('operator') || lower.includes('admin')) return 'operator';
  if (lower.includes('bendahara bos')) return 'bendahara_bos';
  if (lower.includes('bendahara')) return 'bendahara_sekolah';
  if (lower.includes('kurikulum')) return 'kurikulum';
  if (lower.includes('kesiswaan')) return 'kesiswaan';
  if (lower.includes('tata usaha') || lower === 'tu') return 'tata_usaha';
  if (lower.includes('wali kelas')) return 'wali_kelas';
  if (lower.includes('guru mata pelajaran') || lower.includes('guru mapel')) return 'guru_mapel';
  if (lower.includes('guru ngaji') || lower.includes('mengaji')) return 'guru_ngaji';
  if (lower.includes('panitia ujian') || lower.includes('ujian') || lower.includes('cbt')) return 'panitia_ujian';
  if (lower.includes('spmb') || lower.includes('ppdb')) return 'panitia_spmb';

  return 'lainnya';
}

export function resolveOrderedUserRoles(jabatanGuruRow: any, waliClasses: any[] = []): OrderedRole[] {
  const rawNames = jabatanGuruRow
    ? [
        jabatanGuruRow.jabatan_utama,
        jabatanGuruRow.jabatan_lain_1,
        jabatanGuruRow.jabatan_lain_2,
        jabatanGuruRow.jabatan_lain_3,
      ].filter((v) => {
        const s = String(v ?? '').trim();
        return s !== '' && s.toLowerCase() !== 'null';
      })
    : [];

  const ordered: OrderedRole[] = [];
  const seenKeys = new Set<string>();

  rawNames.forEach((rawName, idx) => {
    const label = String(rawName).trim();
    const key = normalizeRoleKey(label);
    if (!key) return;
    if (key === 'lainnya') {
      const uniqueOther = `lainnya_${label.toLowerCase()}`;
      if (!seenKeys.has(uniqueOther)) {
        seenKeys.add(uniqueOther);
        ordered.push({ key: 'lainnya', label, isPrimary: idx === 0 });
      }
      return;
    }
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      ordered.push({ key, label, isPrimary: idx === 0 });
    }
  });

  if ((waliClasses || []).length > 0 && !seenKeys.has('wali_kelas')) {
    seenKeys.add('wali_kelas');
    ordered.push({ key: 'wali_kelas', label: 'Wali Kelas', isPrimary: ordered.length === 0 });
  }

  return ordered;
}

export function canAccessRoute(allowedPermissions: string[] = [], webRoute?: string): boolean {
  if (!webRoute) return false;
  if (!Array.isArray(allowedPermissions) || allowedPermissions.length === 0) return false;
  if (allowedPermissions.includes('*')) return true;
  return allowedPermissions.includes(webRoute);
}

function getAcademicYearDateBounds(tahunAjaran: string) {
  const m = String(tahunAjaran || '').match(/(\d{4})\s*\/\s*(\d{4})/);
  if (!m) return { start: '2000-01-01', end: '2099-12-31' };
  return { start: `${m[1]}-07-01`, end: `${m[2]}-06-30` };
}

function isBosRecord(row: any): boolean {
  const text = `${row?.sumber_dana || ''} ${row?.kategori || ''} ${row?.keterangan || ''} ${row?.uraian || ''}`.toLowerCase();
  return /\bbos\b|bosda|dana bos/.test(text);
}

function parseTimeToMinutes(timeStr: string): number {
  if (!timeStr) return -1;
  const parts = String(timeStr).trim().split(':');
  if (parts.length < 2) return -1;
  const h = Number(parts[0]);
  const min = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(min)) return -1;
  return h * 60 + min;
}

export function normalizePersonNameForMatch(raw: any): string {
  return String(raw || '')
    .toLowerCase()
    .split(',')[0]
    .replace(/^(ustdz?\.?|ustadzah|ustadz|kh\.?|k\.?|kyai|hj\.?|h\.?|drs\.?|dra\.?|bpk\.?|ibu)\s+/gi, '')
    .replace(/^(ustdz?\.?|ustadzah|ustadz|kh\.?|k\.?|kyai|hj\.?|h\.?|drs\.?|dra\.?|bpk\.?|ibu)\s+/gi, '')
    .replace(/[^a-z0-9]/g, '');
}

export function isSamePersonName(nameA: any, nameB: any): boolean {
  const a = normalizePersonNameForMatch(nameA);
  const b = normalizePersonNameForMatch(nameB);
  if (a.length < 4 || b.length < 4) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export function classifyStudentPresensiStatus(status: any): 'hadir' | 'sakit' | 'izin' | 'alpha' | 'bolos' | 'lainnya' {
  const st = String(status || '').trim().toLowerCase();
  if (!st) return 'lainnya';
  if (st === 'sakit') return 'sakit';
  if (st === 'izin') return 'izin';
  if (st === 'alfa' || st === 'alpha' || st === 'alpa') return 'alpha';
  if (st.includes('bolos')) return 'bolos';
  if (st.startsWith('hadir') || st === 'terlambat' || st === 'dispensasi') return 'hadir';
  return 'lainnya';
}

export function resolveClassTableOwnerKey(orderedRoles: OrderedRole[] = []): RoleKey | null {
  const candidates = new Set<RoleKey>(['kepsek', 'operator', 'kesiswaan']);
  const first = (orderedRoles || []).find((r) => candidates.has(r.key));
  return first ? first.key : null;
}

export async function fetchRoleDashboardBundle(
  supabase: any,
  params: { user: any; tahunAjaran: string; semester: string }
) {
  const { user, tahunAjaran, semester } = params;
  const todayYmd = toLocalYmd();
  const todayDayName = getOperationalDayName();
  const currentMonthPrefix = todayYmd.slice(0, 7);
  const { start: tpStart, end: tpEnd } = getAcademicYearDateBounds(tahunAjaran);

  const [jabGuruRes, dataJabRes, kelasRes, myPresensiRes, pengumumanRes] = await Promise.all([
    supabase.from('jabatan_guru').select('*').eq('guru_id', user.id).maybeSingle(),
    supabase.from('data_jabatan').select('id, nama_jabatan, hak_akses'),
    supabase.from('data_kelas').select('id, nama_kelas, tingkat, wali_kelas_id, wali_kelas_nama').order('nama_kelas', { ascending: true }),
    supabase.from('presensi_guru').select('*').eq('guru_id', user.id).eq('tanggal', todayYmd).maybeSingle(),
    supabase
      .from('cms_pengumuman')
      .select('id, judul, isi, target, created_at')
      .eq('status', 'Aktif')
      .in('target', ['Guru', 'Semua', 'Publik'])
      .order('created_at', { ascending: false })
      .limit(3),
  ]);

  const jabatanGuruRow = jabGuruRes.data || null;
  const allJabatan = dataJabRes.data || [];
  const allKelas = kelasRes.data || [];

  const waliClasses = allKelas.filter((k: any) => {
    if (k.wali_kelas_id !== null && k.wali_kelas_id !== undefined && String(k.wali_kelas_id) === String(user.id)) {
      return true;
    }
    return isSamePersonName(k.wali_kelas_nama, user?.nama);
  });

  const orderedRoles = resolveOrderedUserRoles(jabatanGuruRow, waliClasses);
  const roleKeySet = new Set<RoleKey>(orderedRoles.map((r) => r.key));
  const classTableOwnerKey = resolveClassTableOwnerKey(orderedRoles);

  const rawRoleNames = orderedRoles.map((r) => r.label.toLowerCase());
  const permSet = new Set<string>();
  allJabatan.forEach((j: any) => {
    const jName = String(j.nama_jabatan || '').trim().toLowerCase();
    if (rawRoleNames.includes(jName) && Array.isArray(j.hak_akses)) {
      j.hak_akses.forEach((p: string) => permSet.add(p));
    }
  });
  if (roleKeySet.has('operator')) permSet.add('*');
  const allowedPermissions = Array.from(permSet);

  const has = (k: RoleKey) => roleKeySet.has(k);
  const needsAllSiswa =
    has('kepsek') || has('operator') || has('kesiswaan') ||
    has('bendahara_sekolah') || has('bendahara_bos') ||
    has('wali_kelas') || has('guru_ngaji') || has('kurikulum');
  const needsAllGuru = has('kepsek') || has('operator');
  const needsFinance = has('kepsek') || has('bendahara_sekolah') || has('bendahara_bos');
  const needsPresensiSiswaToday = has('kepsek') || has('kesiswaan') || has('wali_kelas');
  const needsPresensiSiswaSemester = has('kesiswaan');
  const needsPresensiGuruToday = has('kepsek');
  const needsAkademik = has('kurikulum') || has('guru_mapel') || has('wali_kelas');
  const needsKesiswaanExtra = has('kesiswaan') || has('kurikulum');
  const needsPpdb = has('tata_usaha') || has('panitia_spmb') || has('kesiswaan');
  const needsTuExtra = has('tata_usaha');
  const needsCbt = has('kepsek') || has('panitia_ujian') || has('guru_mapel');
  const needsNgaji = has('guru_ngaji') || has('kurikulum');
  const needsOperatorExtra = has('operator');

  const safeQuery = async (promise: Promise<any>, fallback: any[] = []) => {
    try {
      const res = await promise;
      if (res?.error) return fallback;
      return res?.data ?? fallback;
    } catch {
      return fallback;
    }
  };
  const safeCount = async (promise: Promise<any>) => {
    try {
      const res = await promise;
      if (res?.error) return 0;
      return res?.count || 0;
    } catch {
      return 0;
    }
  };
  const fetchAllPages = async (buildQuery: () => any, pageSize = 1000): Promise<any[]> => {
    const out: any[] = [];
    let from = 0;
    while (true) {
      try {
        const res = await buildQuery().range(from, from + pageSize - 1);
        if (res?.error) return out;
        const rows = res?.data || [];
        out.push(...rows);
        if (rows.length < pageSize) break;
        from += pageSize;
      } catch {
        break;
      }
    }
    return out;
  };

  const [
    allSiswa,
    allGuru,
    allMapel,
    ruangCount,
    pushTokenCount,
    biayaConfigs,
    pemasukanSiswa,
    saldoSiswa,
    pemasukanLainnya,
    pengeluaran,
    presensiSiswaToday,
    presensiSiswaSemester,
    presensiGuruToday,
    allPembelajaran,
    allJadwal,
    allMasterJam,
    allTp,
    allNilai,
    catatanWaliRows,
    prestasiRows,
    ekskulRows,
    kokuRows,
    ppdbRows,
    suratRows,
    galeriCount,
    pengumumanAllRows,
    cbtSopRows,
    cbtBankRows,
    cbtJadwalRows,
    cbtSesiRows,
    kelasMengajiRows,
  ] = await Promise.all([
    needsAllSiswa
      ? safeQuery(
          supabase
            .from('data_siswa')
            .select('id, nipd, nisn, nik, nama, jenis_kelamin, kelas, tahun_ajaran, tanggal_masuk, status_siswa, status_keaktifan, kelas_mengaji')
        )
      : Promise.resolve([]),
    needsAllGuru
      ? safeQuery(supabase.from('data_guru').select('id, nama, tanggal_keluar'))
      : Promise.resolve([]),
    needsAkademik || needsOperatorExtra || has('panitia_ujian')
      ? safeQuery(supabase.from('data_mapel').select('id, nama_mapel, urutan').order('urutan', { ascending: true }))
      : Promise.resolve([]),
    needsOperatorExtra
      ? safeCount(supabase.from('data_ruang').select('*', { count: 'exact', head: true }))
      : Promise.resolve(0),
    needsOperatorExtra
      ? safeCount(supabase.from('user_push_tokens').select('*', { count: 'exact', head: true }))
      : Promise.resolve(0),
    needsFinance
      ? safeQuery(supabase.from('biaya_pengembangan_mutu').select('*'))
      : Promise.resolve([]),
    needsFinance
      ? safeQuery(supabase.from('tb_pemasukan_siswa').select('id, siswa_id, tahun_pelajaran, semester, tanggal, nominal').eq('tahun_pelajaran', tahunAjaran))
      : Promise.resolve([]),
    needsFinance
      ? safeQuery(supabase.from('tb_saldo_siswa').select('*').eq('tahun_pelajaran', tahunAjaran))
      : Promise.resolve([]),
    needsFinance
      ? safeQuery(supabase.from('tb_pemasukan_lainnya').select('*').order('tanggal', { ascending: false }))
      : Promise.resolve([]),
    needsFinance
      ? safeQuery(supabase.from('tb_pengeluaran').select('*').order('tanggal', { ascending: false }))
      : Promise.resolve([]),
    needsPresensiSiswaToday
      ? safeQuery(supabase.from('presensi_siswa').select('nipd, nama, kelas, status').eq('tanggal', todayYmd))
      : Promise.resolve([]),
    needsPresensiSiswaSemester
      ? fetchAllPages(() =>
          supabase
            .from('presensi_siswa')
            .select('nipd, nama, kelas, status, tanggal')
            .eq('tahun_ajaran', tahunAjaran)
            .eq('semester', semester)
            .neq('status', 'Hadir')
            .order('tanggal', { ascending: true })
            .order('nipd', { ascending: true })
        )
      : Promise.resolve([]),
    needsPresensiGuruToday
      ? safeQuery(supabase.from('presensi_guru').select('guru_id, status, waktu_datang, waktu_pulang').eq('tanggal', todayYmd))
      : Promise.resolve([]),
    needsAkademik
      ? safeQuery(supabase.from('pembelajaran').select('guru_id, kelas_id, mapel_id'))
      : Promise.resolve([]),
    has('kurikulum') || has('guru_mapel')
      ? safeQuery(supabase.from('jadwal_pelajaran').select('id, hari, jam_ke, waktu, is_istirahat, kelas_id, mapel_id, guru_id, master_jam_id'))
      : Promise.resolve([]),
    has('kurikulum') || has('guru_mapel')
      ? safeQuery(supabase.from('master_jam').select('id, nama_jam, waktu_mulai, waktu_selesai, is_istirahat, urutan').order('urutan', { ascending: true }))
      : Promise.resolve([]),
    has('kurikulum') || has('guru_mapel')
      ? safeQuery(supabase.from('tujuan_pembelajaran').select('id, id_mapel, id_kelas').eq('tahun_pelajaran', tahunAjaran).eq('semester', semester).eq('status', true))
      : Promise.resolve([]),
    needsAkademik
      ? fetchAllPages(() =>
          supabase
            .from('nilai_siswa')
            .select('id_kelas, id_mapel, nipd, jenis_nilai')
            .eq('tahun_ajaran', tahunAjaran)
            .eq('semester', semester)
            .order('id_kelas', { ascending: true })
            .order('id_mapel', { ascending: true })
            .order('nipd', { ascending: true })
            .order('jenis_nilai', { ascending: true })
        )
      : Promise.resolve([]),
    has('wali_kelas')
      ? safeQuery(supabase.from('catatan_wali').select('nipd, catatan').eq('tahun_ajaran', tahunAjaran).eq('semester', semester))
      : Promise.resolve([]),
    needsKesiswaanExtra
      ? safeQuery(supabase.from('prestasi_siswa').select('id, nama_siswa, nama_prestasi, tingkat, peringkat').eq('tahun_ajaran', tahunAjaran).eq('semester', semester))
      : Promise.resolve([]),
    needsKesiswaanExtra
      ? safeQuery(supabase.from('data_ekskul').select('id, nama_ekskul').eq('tahun_ajaran', tahunAjaran).eq('semester', semester))
      : Promise.resolve([]),
    needsKesiswaanExtra
      ? safeQuery(supabase.from('data_kokurikuler').select('id, nama_projek').eq('tahun_ajaran', tahunAjaran).eq('semester', semester))
      : Promise.resolve([]),
    needsPpdb
      ? safeQuery(supabase.from('ppdb_pendaftar').select('*').order('created_at', { ascending: false }))
      : Promise.resolve([]),
    needsTuExtra
      ? safeQuery(supabase.from('data_surat').select('id, jenis_surat, nama_pihak, created_at').order('created_at', { ascending: false }))
      : Promise.resolve([]),
    needsTuExtra
      ? safeCount(supabase.from('cms_galeri').select('*', { count: 'exact', head: true }))
      : Promise.resolve(0),
    needsTuExtra
      ? safeQuery(supabase.from('cms_pengumuman').select('id, status'))
      : Promise.resolve([]),
    needsCbt
      ? safeQuery(supabase.from('cbt_sop_persetujuan').select('id, jenis_ujian, tahun_ajaran, semester, is_approved, is_tata_tertib_approved').order('id', { ascending: false }))
      : Promise.resolve([]),
    has('panitia_ujian') || has('guru_mapel')
      ? safeQuery(supabase.from('cbt_bank_soal').select('id, mapel_id, tingkat_kelas, guru_id, total_soal, jenis_ujian, tahun_pelajaran, semester'))
      : Promise.resolve([]),
    has('panitia_ujian') || has('kepsek')
      ? safeQuery(supabase.from('cbt_jadwal_ujian').select('id, nama_ujian, jenis_ujian, tanggal_ujian, jam_mulai, jam_selesai, status, mapel_id, kelas_id').order('tanggal_ujian', { ascending: true }))
      : Promise.resolve([]),
    has('panitia_ujian')
      ? safeQuery(supabase.from('cbt_sesi_siswa').select('id, jadwal_id, status'))
      : Promise.resolve([]),
    needsNgaji
      ? safeQuery(supabase.from('data_kelas_mengaji').select('id, nama_kelas, tingkat, guru_pengajar').order('nama_kelas', { ascending: true }))
      : Promise.resolve([]),
  ]);

  const activeSiswa = (allSiswa || []).filter(
    (s: any) => String(s.status_keaktifan || '').trim().toLowerCase() === 'aktif' && s.kelas !== 'Calon Siswa'
  );
  const nonaktifSiswa = (allSiswa || []).filter(
    (s: any) => String(s.status_keaktifan || '').trim().toLowerCase() !== 'aktif' && s.kelas !== 'Calon Siswa'
  );
  const totalL = activeSiswa.filter((s: any) => String(s.jenis_kelamin || '').toLowerCase().startsWith('l')).length;
  const totalP = activeSiswa.filter((s: any) => String(s.jenis_kelamin || '').toLowerCase().startsWith('p')).length;

  const classMap: Record<string, { nama_kelas: string; lk: number; pr: number; total: number }> = {};
  activeSiswa.forEach((s: any) => {
    const kName = s.kelas || 'Belum Ada Kelas';
    if (!classMap[kName]) classMap[kName] = { nama_kelas: kName, lk: 0, pr: 0, total: 0 };
    classMap[kName].total += 1;
    const jk = String(s.jenis_kelamin || '').toLowerCase();
    if (jk.startsWith('l')) classMap[kName].lk += 1;
    else if (jk.startsWith('p')) classMap[kName].pr += 1;
  });
  const classBreakdown = Object.values(classMap).sort((a, b) => a.nama_kelas.localeCompare(b.nama_kelas));

  const activeGuruCount = (allGuru || []).filter((g: any) => !g.tanggal_keluar).length;
  const nonaktifGuruCount = (allGuru || []).filter((g: any) => Boolean(g.tanggal_keluar)).length;

  const kelasById = new Map<string, any>(allKelas.map((k: any) => [String(k.id), k]));
  const kelasByName = new Map<string, any>(allKelas.map((k: any) => [String(k.nama_kelas || '').trim().toLowerCase(), k]));
  const mapelById = new Map<string, any>((allMapel || []).map((m: any) => [String(m.id), m]));
  const masterJamById = new Map<string, any>((allMasterJam || []).map((mj: any) => [String(mj.id), mj]));

  let financeSummary: any = null;
  let bosSummary: any = null;

  if (needsFinance) {
    const inPeriod = (row: any) => {
      if (row.tahun_pelajaran) {
        return String(row.tahun_pelajaran).trim() === tahunAjaran;
      }
      const tgl = String(row.tanggal || '').slice(0, 10);
      return tgl >= tpStart && tgl <= tpEnd;
    };

    const pemasukanLainTP = (pemasukanLainnya || []).filter(inPeriod);
    const pengeluaranTP = (pengeluaran || []).filter(inPeriod);

    const bayarBySiswa = new Map<string, { ganjil: number; genap: number }>();
    (pemasukanSiswa || []).forEach((p: any) => {
      const key = String(p.siswa_id);
      if (!bayarBySiswa.has(key)) bayarBySiswa.set(key, { ganjil: 0, genap: 0 });
      const entry = bayarBySiswa.get(key)!;
      const nom = Number(p.nominal) || 0;
      if (String(p.semester || '').toLowerCase() === 'genap') entry.genap += nom;
      else entry.ganjil += nom;
    });

    const saldoBySiswa = new Map<string, number>();
    (saldoSiswa || []).forEach((sb: any) => {
      const key = String(sb.siswa_id);
      const val = (Number(sb.saldo_sebelumnya) || 0) + (Number(sb.subsidi_pip) || 0);
      saldoBySiswa.set(key, (saldoBySiswa.get(key) || 0) + val);
    });

    let jumlahLunas = 0;
    let jumlahBelumLunas = 0;
    let jumlahBelumBayar = 0;
    let totalTargetSemester = 0;
    let totalBayarSemester = 0;
    let totalKekurangan = 0;
    let totalKelebihan = 0;
    const bosReplacementStudents: any[] = [];

    activeSiswa.forEach((s: any) => {
      const kObj = kelasByName.get(String(s.kelas || '').trim().toLowerCase());
      const tingkat = parseTingkatNumber(kObj?.tingkat, s.kelas) || 7;
      const resolved = resolveStudentBiayaMutu({
        siswa: s,
        allConfigs: biayaConfigs || [],
        defaultTahun: tahunAjaran,
        tingkat,
      });

      if (resolved.needsBosReplacement) {
        bosReplacementStudents.push({
          id: s.id,
          nama: s.nama,
          kelas: s.kelas || '-',
          tanggal_masuk: resolved.tanggalMasuk || s.tanggal_masuk || '-',
          nominal: resolved.bosNominal,
        });
      }

      const b = bayarBySiswa.get(String(s.id)) || { ganjil: 0, genap: 0 };
      const sAwal = saldoBySiswa.get(String(s.id)) || 0;
      const semCalc = computeSemesterTagihan({
        totalHarus1Tahun: resolved.totalHarus1Tahun,
        bayarGanjil: b.ganjil,
        bayarGenap: b.genap,
        saldoAwal: sAwal,
        selectedSemester: semester === 'Genap' ? 'Genap' : 'Ganjil',
      });

      totalTargetSemester += semCalc.targetSemester;
      totalBayarSemester += semCalc.jumlahSemester;
      totalKekurangan += semCalc.sisaTunggakan;
      totalKelebihan += semCalc.kelebihanBayar;

      if (semCalc.statusBayar === 'lunas') jumlahLunas += 1;
      else if (semCalc.statusBayar === 'belum_lunas') jumlahBelumLunas += 1;
      else jumlahBelumBayar += 1;
    });

    const totalPemasukanSiswaTP = (pemasukanSiswa || []).reduce((acc: number, p: any) => acc + (Number(p.nominal) || 0), 0);
    const totalPemasukanLainnyaTP = pemasukanLainTP.reduce((acc: number, p: any) => acc + (Number(p.nominal) || 0), 0);
    const totalPengeluaranTP = pengeluaranTP.reduce((acc: number, p: any) => acc + (Number(p.nominal) || 0), 0);
    const totalPemasukanTP = totalPemasukanSiswaTP + totalPemasukanLainnyaTP;
    const saldoKasTP = totalPemasukanTP - totalPengeluaranTP;

    const recentTx = [
      ...pemasukanLainTP.slice(0, 5).map((p: any) => ({
        id: `in-${p.id}`,
        tipe: 'masuk',
        tanggal: p.tanggal || '-',
        judul: p.sumber_dana || 'Pemasukan Lainnya',
        keterangan: p.keterangan || '-',
        nominal: Number(p.nominal) || 0,
      })),
      ...pengeluaranTP.slice(0, 5).map((p: any) => ({
        id: `out-${p.id}`,
        tipe: 'keluar',
        tanggal: p.tanggal || '-',
        judul: p.kategori || 'Pengeluaran',
        keterangan: p.keterangan || '-',
        nominal: Number(p.nominal) || 0,
      })),
    ]
      .sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)))
      .slice(0, 5);

    financeSummary = {
      totalPemasukanSiswaTP,
      totalPemasukanLainnyaTP,
      totalPemasukanTP,
      totalPengeluaranTP,
      saldoKasTP,
      jumlahLunas,
      jumlahBelumLunas,
      jumlahBelumBayar,
      totalSiswaTagihan: activeSiswa.length,
      rasioLunas: activeSiswa.length > 0 ? Math.round((jumlahLunas / activeSiswa.length) * 100) : 0,
      totalTargetSemester,
      totalBayarSemester,
      totalKekurangan,
      totalKelebihan,
      recentTx,
    };

    const bosPemasukanRows = pemasukanLainTP.filter(isBosRecord);
    const bosRegulerTotal = bosPemasukanRows
      .filter((r: any) => !String(r.sumber_dana || '').toLowerCase().includes('bosda'))
      .reduce((acc: number, r: any) => acc + (Number(r.nominal) || 0), 0);
    const bosdaTotal = bosPemasukanRows
      .filter((r: any) => String(r.sumber_dana || '').toLowerCase().includes('bosda'))
      .reduce((acc: number, r: any) => acc + (Number(r.nominal) || 0), 0);
    const totalPemasukanBos = bosRegulerTotal + bosdaTotal;

    const totalPotensiPenggantiBos = bosReplacementStudents.reduce((acc, s) => acc + (Number(s.nominal) || 0), 0);
    const bosPengeluaranRows = pengeluaranTP.filter(isBosRecord);
    const totalPengeluaranBos = bosPengeluaranRows.reduce((acc: number, r: any) => acc + (Number(r.nominal) || 0), 0);
    const estimasiSaldoBos = totalPemasukanBos + totalPotensiPenggantiBos - totalPengeluaranBos;

    const recentBosTx = [
      ...bosPemasukanRows.slice(0, 5).map((p: any) => ({
        id: `bos-in-${p.id}`,
        tipe: 'masuk',
        tanggal: p.tanggal || '-',
        judul: p.sumber_dana || 'Dana BOS',
        keterangan: p.keterangan || '-',
        nominal: Number(p.nominal) || 0,
      })),
      ...bosPengeluaranRows.slice(0, 5).map((p: any) => ({
        id: `bos-out-${p.id}`,
        tipe: 'keluar',
        tanggal: p.tanggal || '-',
        judul: p.kategori || 'Pengeluaran BOS',
        keterangan: p.keterangan || '-',
        nominal: Number(p.nominal) || 0,
      })),
    ]
      .sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)))
      .slice(0, 5);

    bosSummary = {
      bosRegulerTotal,
      bosdaTotal,
      totalPemasukanBos,
      penggantiBosCount: bosReplacementStudents.length,
      totalPotensiPenggantiBos,
      bosReplacementStudents: bosReplacementStudents.slice(0, 6),
      totalPengeluaranBos,
      estimasiSaldoBos,
      recentBosTx,
    };
  }

  const rolesData: Record<string, any> = {};

  if (has('kepsek')) {
    const guruHadirToday = (presensiGuruToday || []).filter((p: any) => String(p.status || '').toLowerCase().startsWith('hadir')).length;
    const guruIzinSakitToday = (presensiGuruToday || []).filter((p: any) => ['izin', 'sakit'].includes(String(p.status || '').toLowerCase())).length;
    const siswaSakitToday = (presensiSiswaToday || []).filter((p: any) => classifyStudentPresensiStatus(p.status) === 'sakit').length;
    const siswaIzinToday = (presensiSiswaToday || []).filter((p: any) => classifyStudentPresensiStatus(p.status) === 'izin').length;
    const siswaAlphaToday = (presensiSiswaToday || []).filter((p: any) => ['alpha', 'bolos'].includes(classifyStudentPresensiStatus(p.status))).length;
    const siswaHadirToday = (presensiSiswaToday || []).filter((p: any) => classifyStudentPresensiStatus(p.status) === 'hadir').length;

    const latestSop =
      (cbtSopRows || []).find(
        (s: any) => s.tahun_ajaran === tahunAjaran && String(s.semester || '').toLowerCase() === semester.toLowerCase()
      ) ||
      (cbtSopRows || [])[0] ||
      null;

    rolesData.kepsek = {
      totalSiswa: activeSiswa.length,
      totalL,
      totalP,
      totalGuru: activeGuruCount,
      totalKelas: allKelas.length,
      presensiGuru: {
        hadir: guruHadirToday,
        izinSakit: guruIzinSakitToday,
        belumPresensi: Math.max(0, activeGuruCount - guruHadirToday - guruIzinSakitToday),
      },
      presensiSiswa: {
        hadir: siswaHadirToday,
        sakit: siswaSakitToday,
        izin: siswaIzinToday,
        alpha: siswaAlphaToday,
        totalTercatat: (presensiSiswaToday || []).length,
      },
      finance: financeSummary,
      cbtSop: latestSop,
      showClassTable: classTableOwnerKey === 'kepsek',
    };
  }

  if (has('operator')) {
    const missingNik = activeSiswa.filter((s: any) => !String(s.nik || '').trim()).length;
    const missingNisn = activeSiswa.filter((s: any) => !String(s.nisn || '').trim()).length;
    const missingNipd = activeSiswa.filter((s: any) => !String(s.nipd || '').trim()).length;
    const missingKelas = activeSiswa.filter((s: any) => !String(s.kelas || '').trim()).length;
    const lengkapVerval = activeSiswa.filter(
      (s: any) => String(s.nik || '').trim() && String(s.nisn || '').trim() && String(s.nipd || '').trim() && String(s.kelas || '').trim()
    ).length;

    rolesData.operator = {
      totalSiswaAktif: activeSiswa.length,
      totalSiswaNonaktif: nonaktifSiswa.length,
      totalL,
      totalP,
      totalGuruAktif: activeGuruCount,
      totalGuruNonaktif: nonaktifGuruCount,
      totalKelas: allKelas.length,
      totalRuang: ruangCount,
      totalMapel: (allMapel || []).length,
      pushTokenCount,
      verval: {
        lengkap: lengkapVerval,
        persenLengkap: activeSiswa.length > 0 ? Math.round((lengkapVerval / activeSiswa.length) * 100) : 100,
        missingNik,
        missingNisn,
        missingNipd,
        missingKelas,
      },
      showClassTable: classTableOwnerKey === 'operator',
    };
  }

  if (has('bendahara_sekolah')) {
    rolesData.bendahara_sekolah = financeSummary;
  }

  if (has('bendahara_bos')) {
    rolesData.bendahara_bos = bosSummary;
  }

  if (has('kurikulum')) {
    const jadwalAktif = (allJadwal || []).filter((j: any) => !j.is_istirahat);
    const jadwalHariIniCount = jadwalAktif.filter(
      (j: any) => String(j.hari || '').trim().toLowerCase() === todayDayName.toLowerCase()
    ).length;

    const tpMapelPairs = new Set((allTp || []).map((t: any) => `${t.id_mapel}-${t.id_kelas}`));
    const nilaiPairs = new Set((allNilai || []).map((n: any) => `${n.id_kelas}-${n.id_mapel}`));
    const totalPembPairs = new Set((allPembelajaran || []).map((p: any) => `${p.kelas_id}-${p.mapel_id}`)).size;

    rolesData.kurikulum = {
      totalMapel: (allMapel || []).length,
      totalKelas: allKelas.length,
      totalJadwalMingguan: jadwalAktif.length,
      jadwalHariIniCount,
      todayDayName,
      totalTpAktif: (allTp || []).length,
      tpMapelTercakup: tpMapelPairs.size,
      nilaiPairsTerisi: nilaiPairs.size,
      totalPembPairs,
      persenNilai: totalPembPairs > 0 ? Math.round((nilaiPairs.size / totalPembPairs) * 100) : 0,
      totalKelasMengaji: (kelasMengajiRows || []).length,
      totalEkskul: (ekskulRows || []).length,
      totalKokurikuler: (kokuRows || []).length,
    };
  }

  if (has('kesiswaan')) {
    const todayS = (presensiSiswaToday || []).filter((p: any) => classifyStudentPresensiStatus(p.status) === 'sakit').length;
    const todayI = (presensiSiswaToday || []).filter((p: any) => classifyStudentPresensiStatus(p.status) === 'izin').length;
    const todayA = (presensiSiswaToday || []).filter((p: any) => ['alpha', 'bolos'].includes(classifyStudentPresensiStatus(p.status))).length;

    const alphaByNipd: Record<string, { nipd: string; nama: string; kelas: string; count: number }> = {};
    let semS = 0;
    let semI = 0;
    let semA = 0;
    let semBolos = 0;
    (presensiSiswaSemester || []).forEach((p: any) => {
      const cat = classifyStudentPresensiStatus(p.status);
      if (cat === 'sakit') semS += 1;
      else if (cat === 'izin') semI += 1;
      else if (cat === 'bolos') semBolos += 1;
      else if (cat === 'alpha') {
        semA += 1;
        const key = String(p.nipd || p.nama || '');
        if (!alphaByNipd[key]) alphaByNipd[key] = { nipd: p.nipd, nama: p.nama || p.nipd, kelas: p.kelas || '-', count: 0 };
        alphaByNipd[key].count += 1;
      }
    });
    const topAlpha = Object.values(alphaByNipd)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    rolesData.kesiswaan = {
      totalSiswa: activeSiswa.length,
      totalL,
      totalP,
      totalNonaktif: nonaktifSiswa.length,
      presensiHariIni: { sakit: todayS, izin: todayI, alpha: todayA },
      presensiSemester: { sakit: semS, izin: semI, alpha: semA, bolos: semBolos },
      topAlpha,
      totalPrestasi: (prestasiRows || []).length,
      totalEkskul: (ekskulRows || []).length,
      totalKokurikuler: (kokuRows || []).length,
      showClassTable: classTableOwnerKey === 'kesiswaan',
    };
  }

  if (has('tata_usaha')) {
    const suratBulanIni = (suratRows || []).filter((s: any) => String(s.created_at || '').startsWith(currentMonthPrefix)).length;
    const ppdbMenunggu = (ppdbRows || []).filter((p: any) => {
      const st = String(p.status || p.status_verifikasi || '').toLowerCase();
      return !st || st.includes('menunggu') || st.includes('pending') || st.includes('baru');
    }).length;
    const pengumumanAktifCount = (pengumumanAllRows || []).filter((p: any) => p.status === 'Aktif').length;

    rolesData.tata_usaha = {
      totalSurat: (suratRows || []).length,
      suratBulanIni,
      recentSurat: (suratRows || []).slice(0, 4),
      totalPpdb: (ppdbRows || []).length,
      ppdbMenunggu,
      pengumumanAktifCount,
      galeriCount,
    };
  }

  if (has('wali_kelas')) {
    const waliClassNames = waliClasses.map((c: any) => c.nama_kelas);
    const waliClassIds = new Set(waliClasses.map((c: any) => String(c.id)));
    const myStudents = activeSiswa.filter((s: any) => waliClassNames.includes(s.kelas));
    const myNipds = new Set(myStudents.map((s: any) => String(s.nipd || '').trim()).filter(Boolean));
    const myL = myStudents.filter((s: any) => String(s.jenis_kelamin || '').toLowerCase().startsWith('l')).length;
    const myP = myStudents.filter((s: any) => String(s.jenis_kelamin || '').toLowerCase().startsWith('p')).length;

    const absenHariIni = (presensiSiswaToday || []).filter(
      (p: any) =>
        (waliClassNames.includes(p.kelas) || myNipds.has(String(p.nipd || '').trim())) &&
        ['sakit', 'izin', 'alpha', 'bolos'].includes(classifyStudentPresensiStatus(p.status))
    );

    const catatanTerisi = (catatanWaliRows || []).filter(
      (c: any) => myNipds.has(String(c.nipd || '').trim()) && String(c.catatan || '').trim() !== ''
    ).length;

    const mapelTerisiSet = new Set(
      (allNilai || [])
        .filter((n: any) => waliClassIds.has(String(n.id_kelas)))
        .map((n: any) => String(n.id_mapel))
    );

    rolesData.wali_kelas = {
      classes: waliClasses,
      totalSiswa: myStudents.length,
      totalL: myL,
      totalP: myP,
      absenHariIni,
      catatanTerisi,
      persenCatatan: myStudents.length > 0 ? Math.round((catatanTerisi / myStudents.length) * 100) : 0,
      mapelSudahDinilai: mapelTerisiSet.size,
      totalMapel: (allMapel || []).length,
    };
  }

  if (has('guru_mapel')) {
    const myPemb = (allPembelajaran || []).filter((p: any) => String(p.guru_id) === String(user.id));
    const myKelasIds = new Set(myPemb.map((p: any) => String(p.kelas_id)));
    const myMapelIds = new Set(myPemb.map((p: any) => String(p.mapel_id)));
    const myPairKeys = new Set(myPemb.map((p: any) => `${p.kelas_id}-${p.mapel_id}`));

    const myJadwalAll = (allJadwal || []).filter(
      (j: any) => String(j.guru_id) === String(user.id) && !j.is_istirahat
    );

    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const jadwalHariIni = myJadwalAll
      .filter((j: any) => String(j.hari || '').trim().toLowerCase() === todayDayName.toLowerCase())
      .map((j: any) => {
        const mj = masterJamById.get(String(j.master_jam_id));
        const startStr = (mj?.waktu_mulai || String(j.waktu || '').split('-')[0] || '').trim().slice(0, 5);
        const endStr = (mj?.waktu_selesai || String(j.waktu || '').split('-')[1] || '').trim().slice(0, 5);
        const startMin = parseTimeToMinutes(startStr);
        const endMin = parseTimeToMinutes(endStr);
        let statusWaktu = 'mendatang';
        if (startMin >= 0 && endMin >= 0) {
          if (nowMin >= startMin && nowMin <= endMin) statusWaktu = 'berlangsung';
          else if (nowMin > endMin) statusWaktu = 'selesai';
        }
        return {
          id: j.id,
          urutan: Number(mj?.urutan ?? j.jam_ke ?? 99),
          jamLabel: mj?.nama_jam || (j.jam_ke ? `Jam ke-${j.jam_ke}` : 'JP'),
          waktu: startStr && endStr ? `${startStr} - ${endStr}` : j.waktu || '-',
          namaKelas: kelasById.get(String(j.kelas_id))?.nama_kelas || '-',
          namaMapel: mapelById.get(String(j.mapel_id))?.nama_mapel || '-',
          statusWaktu,
        };
      })
      .sort((a: any, b: any) => a.urutan - b.urutan);

    const nilaiMyPairsTerisi = new Set(
      (allNilai || [])
        .filter((n: any) => myPairKeys.has(`${n.id_kelas}-${n.id_mapel}`))
        .map((n: any) => `${n.id_kelas}-${n.id_mapel}`)
    ).size;

    const tpMyCount = (allTp || []).filter((t: any) => myMapelIds.has(String(t.id_mapel))).length;
    const bankSoalMyCount = (cbtBankRows || []).filter(
      (b: any) => String(b.guru_id) === String(user.id) || myMapelIds.has(String(b.mapel_id))
    ).length;

    rolesData.guru_mapel = {
      todayDayName,
      jadwalHariIni,
      totalKelasDiajar: myKelasIds.size,
      totalMapelDiampu: myMapelIds.size,
      totalJpMingguan: myJadwalAll.length,
      totalPasanganMengajar: myPairKeys.size,
      nilaiPasanganTerisi: nilaiMyPairsTerisi,
      persenNilaiTerisi: myPairKeys.size > 0 ? Math.round((nilaiMyPairsTerisi / myPairKeys.size) * 100) : 0,
      tpMyCount,
      bankSoalMyCount,
    };
  }

  if (has('guru_ngaji')) {
    const matchedGroups = (kelasMengajiRows || []).filter((km: any) =>
      isSamePersonName(km.guru_pengajar, user?.nama)
    );

    const groupsWithCounts = matchedGroups.map((km: any) => {
      const santriCount = activeSiswa.filter(
        (s: any) => String(s.kelas_mengaji || '').trim().toLowerCase() === String(km.nama_kelas || '').trim().toLowerCase()
      ).length;
      return {
        id: km.id,
        nama_kelas: km.nama_kelas,
        tingkat: km.tingkat || '-',
        santriCount,
      };
    });

    const totalSantriBinaan = groupsWithCounts.reduce((sum: number, g: any) => sum + g.santriCount, 0);

    rolesData.guru_ngaji = {
      groups: groupsWithCounts,
      totalKelompok: groupsWithCounts.length,
      totalSantriBinaan,
      totalSemuaKelompokSekolah: (kelasMengajiRows || []).length,
    };
  }

  if (has('panitia_ujian')) {
    const latestSop =
      (cbtSopRows || []).find(
        (s: any) => s.tahun_ajaran === tahunAjaran && String(s.semester || '').toLowerCase() === semester.toLowerCase()
      ) ||
      (cbtSopRows || [])[0] ||
      null;

    const jadwalTP = (cbtJadwalRows || []).filter((j: any) => {
      const tgl = String(j.tanggal_ujian || '').slice(0, 10);
      return !tgl || (tgl >= tpStart && tgl <= tpEnd);
    });
    const jadwalHariIni = jadwalTP.filter((j: any) => String(j.tanggal_ujian || '').slice(0, 10) === todayYmd);
    const jadwalMendatang = jadwalTP.filter((j: any) => String(j.tanggal_ujian || '').slice(0, 10) >= todayYmd).slice(0, 5);

    const jadwalIdsSet = new Set(jadwalTP.map((j: any) => Number(j.id)));
    const sesiTP = (cbtSesiRows || []).filter((s: any) => jadwalIdsSet.has(Number(s.jadwal_id)));
    const sesiSelesai = sesiTP.filter((s: any) => String(s.status || '').toLowerCase() === 'selesai').length;
    const sesiMengerjakan = sesiTP.filter((s: any) => String(s.status || '').toLowerCase() === 'mengerjakan').length;
    const sesiDiblokir = sesiTP.filter((s: any) => String(s.status || '').toLowerCase() === 'diblokir').length;

    const bankSoalTP = (cbtBankRows || []).filter(
      (b: any) => (!b.tahun_pelajaran || b.tahun_pelajaran === tahunAjaran) && Number(b.total_soal || 0) > 0
    );

    rolesData.panitia_ujian = {
      sop: latestSop,
      totalBankSoalSiap: bankSoalTP.length,
      totalBankSoalSemua: (cbtBankRows || []).length,
      totalJadwalUjian: jadwalTP.length,
      jadwalHariIniCount: jadwalHariIni.length,
      jadwalMendatang,
      sesi: {
        selesai: sesiSelesai,
        mengerjakan: sesiMengerjakan,
        diblokir: sesiDiblokir,
      },
    };
  }

  if (has('panitia_spmb')) {
    const allPpdb = ppdbRows || [];
    const diterima = allPpdb.filter((p: any) => {
      const st = String(p.status || p.status_verifikasi || '').toLowerCase();
      return st.includes('diterima') || st.includes('lulus') || (st.includes('verifikasi') && !st.includes('belum') && !st.includes('menunggu'));
    }).length;
    const ditolak = allPpdb.filter((p: any) => String(p.status || p.status_verifikasi || '').toLowerCase().includes('tolak')).length;
    const menungguList = allPpdb.filter((p: any) => {
      const st = String(p.status || p.status_verifikasi || '').toLowerCase();
      return !st || st.includes('menunggu') || st.includes('pending') || st.includes('baru') || st.includes('belum');
    });
    const spmbL = allPpdb.filter((p: any) => String(p.jenis_kelamin || '').toLowerCase().startsWith('l')).length;
    const spmbP = allPpdb.filter((p: any) => String(p.jenis_kelamin || '').toLowerCase().startsWith('p')).length;

    rolesData.panitia_spmb = {
      total: allPpdb.length,
      menunggu: menungguList.length,
      diterima,
      ditolak,
      lakiLaki: spmbL,
      perempuan: spmbP,
      recentMenunggu: menungguList.slice(0, 5),
    };
  }

  return {
    todayYmd,
    todayDayName,
    orderedRoles,
    allowedPermissions,
    myPresensiToday: myPresensiRes.data || null,
    pengumuman: pengumumanRes.data || [],
    classBreakdown,
    totalSiswaSummary: { total: activeSiswa.length, lk: totalL, pr: totalP },
    rolesData,
  };
}
