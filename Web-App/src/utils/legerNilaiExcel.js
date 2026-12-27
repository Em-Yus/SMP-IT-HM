import XLSX from 'xlsx-js-style';

const COLORS = {
  NAVY: '1E257F',
  NAVY_DARK: '14195C',
  HEADER_SUB: '2A349C',
  SOFT_INDIGO: 'ECEEFF',
  WHITE: 'FFFFFF',
  ZEBRA: 'F8FAFC',
  SLATE_TEXT: '475569',
  DARK_TEXT: '0F172A',
  BORDER: 'CBD5E1',
  RED_BG: 'FEE2E2',
  RED_TEXT: 'B91C1C',
  RED_BORDER: 'FCA5A5',
  GREEN_BG: 'DCFCE7',
  GREEN_TEXT: '166534',
  AMBER_BG: 'FEF3C7',
  AMBER_TEXT: '92400E',
};

const thin = (rgb) => ({ style: 'thin', color: { rgb } });
const medium = (rgb) => ({ style: 'medium', color: { rgb } });

function setCell(ws, r, c, value, style, type = 's') {
  const addr = XLSX.utils.encode_cell({ r, c });
  ws[addr] = {
    v: value ?? '',
    t: type,
    s: style,
  };
}

/**
 * Membangun dan mengunduh file Excel (.xlsx) Leger Nilai Semester yang terformat rapi:
 * - Kop judul sekolah, periode, jenis nilai, dan cakupan rombel
 * - Header 2 baris: nama/kode mapel + KKM per mapel
 * - Nilai < KKM otomatis berwarna merah lembut + teks merah tebal
 * - Kolom Jumlah, Rata-rata, Rank Rombel, dan Rank Gabungan (saat >1 rombel)
 * - Baris Rata-rata per Mapel di bagian bawah tabel
 */
export function downloadLegerNilaiExcel({
  matrix,
  schoolName = 'SMP IT Hidayatul Mubtadi-ien',
  tahunAjaran = '',
  semester = 'Ganjil',
  jenisLabel = 'Nilai Akhir (Rapor)',
  rombelLabel = 'Semua Rombel',
}) {
  const mapelCols = matrix?.mapelColumns || [];
  const rows = matrix?.rows || [];
  const mapelAverages = matrix?.mapelAverages || {};
  const showGabunganRank = (matrix?.selectedRombelCount || 0) > 1;

  // Kolom: 0:No, 1:NIPD, 2:Nama Siswa, 3:Kelas, 4..(4+M-1):Mapel, lalu Jumlah, Rata-rata, Rank Rombel, [Rank Gabungan]
  const mapelStartCol = 4;
  const jumlahCol = mapelStartCol + mapelCols.length;
  const rataCol = jumlahCol + 1;
  const rankRombelCol = rataCol + 1;
  const lastCol = showGabunganRank ? rankRombelCol + 1 : rankRombelCol;

  const ws = {};
  const merges = [];
  const rowHeights = [];

  const dateStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  // Baris 0: Judul Utama
  const titleStyle = {
    font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.NAVY } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: { top: medium(COLORS.NAVY_DARK), bottom: thin(COLORS.NAVY_DARK), left: medium(COLORS.NAVY_DARK), right: medium(COLORS.NAVY_DARK) },
  };
  for (let c = 0; c <= lastCol; c++) {
    setCell(ws, 0, c, c === 0 ? `LEGER NILAI SEMESTER — ${String(jenisLabel).toUpperCase()}` : '', titleStyle);
  }
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } });
  rowHeights[0] = { hpt: 28 };

  // Baris 1: Subjudul Metadata
  const subStyle = {
    font: { name: 'Calibri', sz: 12, italic: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: { top: thin(COLORS.BORDER), bottom: thin(COLORS.NAVY), left: medium(COLORS.NAVY_DARK), right: medium(COLORS.NAVY_DARK) },
  };
  const subText = `${schoolName}  |  TP ${tahunAjaran} • Semester ${semester}  |  Rombel: ${rombelLabel}  |  Dicetak: ${dateStr}`;
  for (let c = 0; c <= lastCol; c++) {
    setCell(ws, 1, c, c === 0 ? subText : '', subStyle);
  }
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } });
  rowHeights[1] = { hpt: 20 };

  // Baris 2: Keterangan Warna
  const legendStyle = {
    font: { name: 'Calibri', sz: 12, italic: true, color: { rgb: COLORS.RED_TEXT } },
    alignment: { horizontal: 'left', vertical: 'center' },
  };
  setCell(ws, 2, 0, 'Keterangan: Sel berwarna merah menandakan nilai belum mencapai KKM mata pelajaran tersebut.', legendStyle);
  merges.push({ s: { r: 2, c: 0 }, e: { r: 2, c: lastCol } });
  rowHeights[2] = { hpt: 18 };

  // Baris 3 & 4: Header 2 tingkat
  const headerMainStyle = {
    font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.NAVY } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: { top: medium(COLORS.NAVY_DARK), bottom: thin(COLORS.WHITE), left: thin(COLORS.BORDER), right: thin(COLORS.BORDER) },
  };
  const headerKkmStyle = {
    font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: COLORS.SOFT_INDIGO } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.HEADER_SUB } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: { top: thin(COLORS.WHITE), bottom: medium(COLORS.NAVY_DARK), left: thin(COLORS.BORDER), right: thin(COLORS.BORDER) },
  };

  const fixedLeftHeaders = ['No', 'NIPD', 'Nama Siswa', 'Kelas'];
  fixedLeftHeaders.forEach((h, idx) => {
    setCell(ws, 3, idx, h, headerMainStyle);
    setCell(ws, 4, idx, '', headerMainStyle);
    merges.push({ s: { r: 3, c: idx }, e: { r: 4, c: idx } });
  });

  mapelCols.forEach((col, i) => {
    const c = mapelStartCol + i;
    setCell(ws, 3, c, col.nama_mapel, headerMainStyle);
    setCell(ws, 4, c, `KKM ${col.kkm}`, headerKkmStyle);
  });

  const rightHeaders = [
    { col: jumlahCol, label: 'Jumlah' },
    { col: rataCol, label: 'Rata-rata' },
    { col: rankRombelCol, label: 'Rank Rombel' },
  ];
  if (showGabunganRank) {
    rightHeaders.push({ col: lastCol, label: 'Rank Gabungan' });
  }
  rightHeaders.forEach(({ col, label }) => {
    setCell(ws, 3, col, label, headerMainStyle);
    setCell(ws, 4, col, '', headerMainStyle);
    merges.push({ s: { r: 3, c: col }, e: { r: 4, c: col } });
  });

  rowHeights[3] = { hpt: 28 };
  rowHeights[4] = { hpt: 18 };

  // Baris Data Siswa
  let maxNameLen = 22;
  rows.forEach((row, idx) => {
    const r = 5 + idx;
    const rowBg = idx % 2 === 1 ? COLORS.ZEBRA : COLORS.WHITE;
    maxNameLen = Math.max(maxNameLen, String(row.nama || '').length + 3);

    const baseBorder = {
      top: thin(COLORS.BORDER),
      bottom: thin(COLORS.BORDER),
      left: thin(COLORS.BORDER),
      right: thin(COLORS.BORDER),
    };

    const centerCell = {
      font: { name: 'Calibri', sz: 12, color: { rgb: COLORS.DARK_TEXT } },
      fill: { patternType: 'solid', fgColor: { rgb: rowBg } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: baseBorder,
    };
    const leftCell = {
      ...centerCell,
      font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: COLORS.DARK_TEXT } },
      alignment: { horizontal: 'left', vertical: 'center' },
    };
    const redScoreCell = {
      font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: COLORS.RED_TEXT } },
      fill: { patternType: 'solid', fgColor: { rgb: COLORS.RED_BG } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: {
        top: thin(COLORS.RED_BORDER),
        bottom: thin(COLORS.RED_BORDER),
        left: thin(COLORS.RED_BORDER),
        right: thin(COLORS.RED_BORDER),
      },
    };
    const summaryNumCell = {
      font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: COLORS.NAVY } },
      fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: baseBorder,
    };
    const rankCell = {
      font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: COLORS.AMBER_TEXT } },
      fill: { patternType: 'solid', fgColor: { rgb: COLORS.AMBER_BG } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: baseBorder,
    };

    setCell(ws, r, 0, idx + 1, centerCell, 'n');
    setCell(ws, r, 1, row.nipd || '-', centerCell, 's');
    setCell(ws, r, 2, row.nama, leftCell, 's');
    setCell(ws, r, 3, row.kelas, centerCell, 's');

    mapelCols.forEach((col, i) => {
      const c = mapelStartCol + i;
      const cellInfo = row.scoresByMapel?.[col.id];
      if (cellInfo && cellInfo.value !== null && cellInfo.value !== undefined) {
        setCell(ws, r, c, cellInfo.value, cellInfo.belowKkm ? redScoreCell : centerCell, 'n');
      } else {
        setCell(ws, r, c, '-', { ...centerCell, font: { name: 'Calibri', sz: 12, color: { rgb: COLORS.SLATE_TEXT } } }, 's');
      }
    });

    if (row.jumlah !== null) {
      setCell(ws, r, jumlahCol, row.jumlah, summaryNumCell, 'n');
    } else {
      setCell(ws, r, jumlahCol, '-', summaryNumCell, 's');
    }

    if (row.rataRata !== null) {
      setCell(ws, r, rataCol, Number(row.rataRata.toFixed(1)), { ...summaryNumCell, numFmt: '0.0' }, 'n');
    } else {
      setCell(ws, r, rataCol, '-', summaryNumCell, 's');
    }

    setCell(ws, r, rankRombelCol, row.rankRombel !== null ? row.rankRombel : '-', rankCell, row.rankRombel !== null ? 'n' : 's');
    if (showGabunganRank) {
      setCell(
        ws,
        r,
        lastCol,
        row.rankGabungan !== null ? row.rankGabungan : '-',
        summaryNumCell,
        row.rankGabungan !== null ? 'n' : 's'
      );
    }

    rowHeights[r] = { hpt: 20 };
  });

  // Baris Kaki: Rata-rata per Mata Pelajaran
  const footerRow = 5 + rows.length;
  const footerStyle = {
    font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: {
      top: medium(COLORS.NAVY),
      bottom: medium(COLORS.NAVY_DARK),
      left: thin(COLORS.BORDER),
      right: thin(COLORS.BORDER),
    },
  };
  for (let c = 0; c <= 3; c++) {
    setCell(ws, footerRow, c, c === 0 ? 'RATA-RATA PER MATA PELAJARAN' : '', footerStyle);
  }
  merges.push({ s: { r: footerRow, c: 0 }, e: { r: footerRow, c: 3 } });

  mapelCols.forEach((col, i) => {
    const c = mapelStartCol + i;
    const avg = mapelAverages[col.id]?.avg;
    if (avg !== null && avg !== undefined) {
      setCell(ws, footerRow, c, avg, { ...footerStyle, numFmt: '0.0' }, 'n');
    } else {
      setCell(ws, footerRow, c, '-', footerStyle, 's');
    }
  });
  setCell(ws, footerRow, jumlahCol, '', footerStyle);
  if (matrix?.summary?.avgKeseluruhan !== null && matrix?.summary?.avgKeseluruhan !== undefined) {
    setCell(ws, footerRow, rataCol, matrix.summary.avgKeseluruhan, { ...footerStyle, numFmt: '0.0' }, 'n');
  } else {
    setCell(ws, footerRow, rataCol, '-', footerStyle);
  }
  setCell(ws, footerRow, rankRombelCol, '', footerStyle);
  if (showGabunganRank) setCell(ws, footerRow, lastCol, '', footerStyle);
  rowHeights[footerRow] = { hpt: 24 };

  // Range, lebar kolom, dan page setup Landscape
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: footerRow, c: lastCol } });
  ws['!merges'] = merges;
  ws['!rows'] = rowHeights;

  const cols = [
    { wch: 5 },
    { wch: 13 },
    { wch: Math.min(36, maxNameLen) },
    { wch: 9 },
  ];
  mapelCols.forEach((col) => {
    cols.push({ wch: Math.min(18, Math.max(10, col.kode_mapel.length + 5)) });
  });
  cols.push({ wch: 10 }, { wch: 10 }, { wch: 12 });
  if (showGabunganRank) cols.push({ wch: 14 });
  ws['!cols'] = cols;

  ws['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Leger Nilai');

  const safeTahun = String(tahunAjaran || '').replace(/[^0-9]/g, '-');
  const safeJenis = String(jenisLabel || 'nilai').replace(/[^a-zA-Z0-9]+/g, '_');
  const filename = `Leger_Nilai_${safeJenis}_${semester}_${safeTahun}.xlsx`;
  XLSX.writeFile(wb, filename);
}
