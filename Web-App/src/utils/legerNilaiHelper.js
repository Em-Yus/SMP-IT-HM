import {
  parseTingkatNumber,
  filterMapelForRapor,
  resolveMapelKkm,
  isScoreBelowKkm,
  UJIAN_PRAKTIK_ALIASES,
} from './nilaiHelper';

const RAPOR_SLOT_GROUPS = [
  ['Tugas 1'],
  ['Tugas 2'],
  ['Tugas 3'],
  ['Tugas 4'],
  ['Tugas'],
  ['PTS', 'PSTS', 'UTS'],
  ['PAS', 'PAT', 'UAS', 'PSAS', 'PSAT', 'PSAJ'],
  UJIAN_PRAKTIK_ALIASES,
];

/**
 * Daftar opsi filter Jenis Nilai yang menyesuaikan semester aktif (PSAS di Ganjil; PSAT/PSAJ di Genap).
 */
export function getLegerJenisOptions(semester = 'Ganjil') {
  const isGenap = String(semester || '').trim().toLowerCase() === 'genap';
  const base = [
    { value: 'akhir', label: 'Nilai Akhir (Rapor)', shortLabel: 'Nilai Akhir' },
    { value: 'tugas1', label: 'Tugas 1', shortLabel: 'Tugas 1' },
    { value: 'tugas2', label: 'Tugas 2', shortLabel: 'Tugas 2' },
    { value: 'tugas3', label: 'Tugas 3', shortLabel: 'Tugas 3' },
    { value: 'tugas4', label: 'Tugas 4', shortLabel: 'Tugas 4' },
    { value: 'psts', label: 'PSTS', shortLabel: 'PSTS' },
  ];

  if (isGenap) {
    base.push(
      { value: 'psat_psaj', label: 'PSAT / PSAJ (Semua Tingkat)', shortLabel: 'PSAT / PSAJ' },
      { value: 'psat', label: 'PSAT (Kelas 7 & 8)', shortLabel: 'PSAT' },
      { value: 'psaj', label: 'PSAJ (Kelas 9)', shortLabel: 'PSAJ' }
    );
  } else {
    base.push({ value: 'psas', label: 'PSAS', shortLabel: 'PSAS' });
  }

  base.push({ value: 'praktik', label: 'Ujian Praktik', shortLabel: 'Ujian Praktik' });
  return base;
}

export function getLegerJenisLabel(jenisKey, semester = 'Ganjil') {
  const opts = getLegerJenisOptions(semester);
  const found = opts.find((o) => o.value === jenisKey);
  return found ? found.label : 'Nilai Akhir (Rapor)';
}

/**
 * Menentukan peran & daftar rombel yang diizinkan pada halaman Leger Nilai:
 * - Operator, Admin, Kepala Sekolah, Waka Kurikulum -> melihat & memfilter seluruh rombel
 * - Wali Kelas -> hanya melihat & memfilter rombel walinya sendiri
 */
export function resolveLegerAccess({ userObj = null, userRoles = [], permissions = [], allKelas = [] } = {}) {
  const normalizedRoles = (userRoles || []).map((r) => String(r || '').toLowerCase());
  const perms = Array.isArray(permissions) ? permissions : [];

  const canViewAllRombel =
    userObj?.role === 'admin' ||
    perms.includes('*') ||
    normalizedRoles.some(
      (r) =>
        r.includes('operator') ||
        r.includes('admin') ||
        r.includes('kepala sekolah') ||
        r.includes('kepsek') ||
        r.includes('waka') ||
        r.includes('kurikulum')
    );

  const sortedKelas = [...(allKelas || [])].sort((a, b) =>
    String(a?.nama_kelas || '').localeCompare(String(b?.nama_kelas || ''), 'id', { numeric: true })
  );

  if (canViewAllRombel) {
    return {
      hasAccess: true,
      canViewAllRombel: true,
      scopeMode: 'all',
      allowedKelas: sortedKelas,
    };
  }

  const waliKelasList = userObj?.id
    ? sortedKelas.filter((k) => String(k.wali_kelas_id) === String(userObj.id))
    : [];

  if (waliKelasList.length > 0) {
    return {
      hasAccess: true,
      canViewAllRombel: false,
      scopeMode: 'wali',
      allowedKelas: waliKelasList,
    };
  }

  if (perms.includes('/leger-nilai')) {
    return {
      hasAccess: true,
      canViewAllRombel: true,
      scopeMode: 'permission',
      allowedKelas: sortedKelas,
    };
  }

  return {
    hasAccess: false,
    canViewAllRombel: false,
    scopeMode: 'none',
    allowedKelas: [],
  };
}

function findScoreByAliases(nilaiMapel, aliases) {
  const upperSet = new Set(aliases.map((a) => String(a).trim().toUpperCase()));
  const found = (nilaiMapel || []).find((x) =>
    upperSet.has(String(x?.jenis_nilai || '').trim().toUpperCase())
  );
  if (!found || found.nilai_siswa === null || found.nilai_siswa === undefined || found.nilai_siswa === '') {
    return null;
  }
  const num = Number(found.nilai_siswa);
  return Number.isFinite(num) ? num : null;
}

/**
 * Menghitung / mengekstrak skor satu mata pelajaran sesuai jenis nilai yang dipilih di Leger.
 */
export function resolveScoreForLegerJenis(nilaiMapel = [], jenisKey = 'akhir', tingkatNum = null) {
  if (!Array.isArray(nilaiMapel) || nilaiMapel.length === 0) return null;

  if (jenisKey === 'akhir') {
    let total = 0;
    let count = 0;
    RAPOR_SLOT_GROUPS.forEach((aliases) => {
      const val = findScoreByAliases(nilaiMapel, aliases);
      if (val !== null) {
        total += val;
        count += 1;
      }
    });
    return count > 0 ? Math.round(total / count) : null;
  }

  if (jenisKey === 'tugas1') {
    const t1 = findScoreByAliases(nilaiMapel, ['Tugas 1']);
    return t1 !== null ? t1 : findScoreByAliases(nilaiMapel, ['Tugas']);
  }
  if (jenisKey === 'tugas2') return findScoreByAliases(nilaiMapel, ['Tugas 2']);
  if (jenisKey === 'tugas3') return findScoreByAliases(nilaiMapel, ['Tugas 3']);
  if (jenisKey === 'tugas4') return findScoreByAliases(nilaiMapel, ['Tugas 4']);
  if (jenisKey === 'psts') return findScoreByAliases(nilaiMapel, ['PSTS', 'PTS', 'UTS']);
  if (jenisKey === 'praktik') return findScoreByAliases(nilaiMapel, UJIAN_PRAKTIK_ALIASES);

  const finalAliases = ['PAS', 'PAT', 'UAS', 'PSAS', 'PSAT', 'PSAJ'];
  if (jenisKey === 'psas' || jenisKey === 'psat_psaj') {
    return findScoreByAliases(nilaiMapel, finalAliases);
  }
  if (jenisKey === 'psat') {
    if (tingkatNum === 9) return null;
    return findScoreByAliases(nilaiMapel, finalAliases);
  }
  if (jenisKey === 'psaj') {
    if (tingkatNum !== null && tingkatNum !== 9) return null;
    return findScoreByAliases(nilaiMapel, finalAliases);
  }

  return null;
}

function assignCompetitionRanks(items, getTarget) {
  const scored = items
    .filter((item) => item.rataRata !== null)
    .sort((a, b) => {
      if (b.rataRata !== a.rataRata) return b.rataRata - a.rataRata;
      if ((b.jumlah ?? 0) !== (a.jumlah ?? 0)) return (b.jumlah ?? 0) - (a.jumlah ?? 0);
      return String(a.nama || '').localeCompare(String(b.nama || ''), 'id');
    });

  let currentRank = 1;
  scored.forEach((item, idx) => {
    if (idx > 0) {
      const prev = scored[idx - 1];
      if (item.rataRata < prev.rataRata || (item.jumlah ?? 0) < (prev.jumlah ?? 0)) {
        currentRank = idx + 1;
      }
    }
    getTarget(item, currentRank);
  });
}

/**
 * Membangun matriks Leger Nilai lengkap (baris siswa, kolom mapel rapor ber-urutan + KKM,
 * jumlah, rata-rata, peringkat rombel, peringkat gabungan, dan rata-rata per mapel).
 */
export function buildLegerMatrix({
  siswaList = [],
  mapelList = [],
  nilaiRows = [],
  jenisKey = 'akhir',
  sortBy = 'nama',
} = {}) {
  const mapelColumns = filterMapelForRapor(mapelList).map((m) => ({
    id: String(m.id),
    nama_mapel: m.nama_mapel,
    kode_mapel: String(m.kode_mapel || '').trim() || String(m.nama_mapel || '').slice(0, 6).toUpperCase(),
    kelompok: m.kelompok || '',
    urutan: Number(m.urutan),
    kkm: resolveMapelKkm(m),
  }));

  // Index nilai_siswa berdasarkan nipd -> id_mapel -> array baris
  const nilaiIndex = new Map();
  (nilaiRows || []).forEach((n) => {
    const nipd = String(n?.nipd || '').trim();
    const mapelId = String(n?.id_mapel || '').trim();
    if (!nipd || !mapelId) return;
    if (!nilaiIndex.has(nipd)) nilaiIndex.set(nipd, new Map());
    const byMapel = nilaiIndex.get(nipd);
    if (!byMapel.has(mapelId)) byMapel.set(mapelId, []);
    byMapel.get(mapelId).push(n);
  });

  const mapelStats = {};
  mapelColumns.forEach((col) => {
    mapelStats[col.id] = { sum: 0, count: 0, belowKkmCount: 0 };
  });

  const rombelSet = new Set();
  let totalSelBelowKkm = 0;
  let siswaTuntasSemua = 0;
  let sumRataSiswa = 0;
  let countSiswaDenganNilai = 0;

  const rows = (siswaList || []).map((siswa) => {
    const nipd = String(siswa?.nipd || '').trim();
    const kelasNama = String(siswa?.kelas || '-').trim();
    const tingkatNum = parseTingkatNumber(siswa?.tingkat, kelasNama);
    rombelSet.add(kelasNama);

    const byMapel = nilaiIndex.get(nipd) || new Map();
    const scoresByMapel = {};
    let jumlah = 0;
    let filledCount = 0;
    let belowKkmCount = 0;

    mapelColumns.forEach((col) => {
      const nilaiMapel = byMapel.get(col.id) || [];
      const val = resolveScoreForLegerJenis(nilaiMapel, jenisKey, tingkatNum);
      const belowKkm = isScoreBelowKkm(val, col.kkm);

      scoresByMapel[col.id] = {
        value: val,
        belowKkm,
        kkm: col.kkm,
      };

      if (val !== null) {
        jumlah += val;
        filledCount += 1;
        mapelStats[col.id].sum += val;
        mapelStats[col.id].count += 1;
      }
      if (belowKkm) {
        belowKkmCount += 1;
        totalSelBelowKkm += 1;
        mapelStats[col.id].belowKkmCount += 1;
      }
    });

    const rataRata = filledCount > 0 ? Number((jumlah / filledCount).toFixed(2)) : null;
    if (rataRata !== null) {
      sumRataSiswa += rataRata;
      countSiswaDenganNilai += 1;
      if (belowKkmCount === 0) siswaTuntasSemua += 1;
    }

    return {
      id: siswa.id,
      nipd,
      nisn: String(siswa?.nisn || '').trim(),
      nama: String(siswa?.nama || '').trim(),
      kelas: kelasNama,
      tingkat: tingkatNum,
      scoresByMapel,
      jumlah: filledCount > 0 ? jumlah : null,
      rataRata,
      filledCount,
      belowKkmCount,
      rankRombel: null,
      rankGabungan: null,
    };
  });

  // 1. Peringkat Gabungan (seluruh siswa pada rombel terpilih)
  assignCompetitionRanks(rows, (row, rank) => {
    row.rankGabungan = rank;
  });

  // 2. Peringkat per Rombel
  const byRombel = new Map();
  rows.forEach((r) => {
    if (!byRombel.has(r.kelas)) byRombel.set(r.kelas, []);
    byRombel.get(r.kelas).push(r);
  });
  byRombel.forEach((rombelRows) => {
    assignCompetitionRanks(rombelRows, (row, rank) => {
      row.rankRombel = rank;
    });
  });

  // 3. Pengurutan baris sesuai pilihan user
  const sortedRows = [...rows].sort((a, b) => {
    if (sortBy === 'peringkat') {
      if (a.rataRata === null && b.rataRata === null) {
        return a.nama.localeCompare(b.nama, 'id');
      }
      if (a.rataRata === null) return 1;
      if (b.rataRata === null) return -1;
      if (b.rataRata !== a.rataRata) return b.rataRata - a.rataRata;
      if ((b.jumlah ?? 0) !== (a.jumlah ?? 0)) return (b.jumlah ?? 0) - (a.jumlah ?? 0);
      return a.nama.localeCompare(b.nama, 'id');
    }
    const kelasDiff = a.kelas.localeCompare(b.kelas, 'id', { numeric: true });
    if (kelasDiff !== 0) return kelasDiff;
    return a.nama.localeCompare(b.nama, 'id');
  });

  const mapelAverages = {};
  mapelColumns.forEach((col) => {
    const st = mapelStats[col.id];
    mapelAverages[col.id] = {
      avg: st.count > 0 ? Number((st.sum / st.count).toFixed(1)) : null,
      filledCount: st.count,
      belowKkmCount: st.belowKkmCount,
    };
  });

  return {
    mapelColumns,
    rows: sortedRows,
    mapelAverages,
    selectedRombelCount: rombelSet.size,
    summary: {
      totalSiswa: rows.length,
      countSiswaDenganNilai,
      avgKeseluruhan:
        countSiswaDenganNilai > 0
          ? Number((sumRataSiswa / countSiswaDenganNilai).toFixed(1))
          : null,
      totalSelBelowKkm,
      siswaTuntasSemua,
    },
  };
}
