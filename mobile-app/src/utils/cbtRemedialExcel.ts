import XLSX from 'xlsx-js-style';
import {
  formatRemedialStudentLabel,
  RemedialKelasRow,
  RemedialMapelColumn,
} from './cbtRemedialHelper';

const COLORS = {
  NAVY: '1E257F',
  NAVY_DARK: '14195C',
  HEADER_MAPEL: '273096',
  SOFT_INDIGO: 'ECEEFF',
  INDIGO_BORDER: '6366F1',
  WHITE: 'FFFFFF',
  SLATE_BG: 'F8FAFC',
  SLATE_TEXT: '64748B',
  SLATE_DARK: '334155',
  BORDER_LIGHT: 'CBD5E1',
  BORDER_GRID: 'E2E8F0',
  REMEDIAL_BG: 'FEF9C3',
  REMEDIAL_TEXT: '713F12',
  REMEDIAL_BORDER: 'EBD66C',
  SUSULAN_BG: 'FDECEC',
  SUSULAN_TEXT: '7F1D1D',
  SUSULAN_BORDER: 'F5B7B1',
};

const thin = (rgb: string) => ({ style: 'thin', color: { rgb } });
const medium = (rgb: string) => ({ style: 'medium', color: { rgb } });

function makeBorder(sides: {
  top?: any;
  bottom?: any;
  left?: any;
  right?: any;
}) {
  const b: Record<string, any> = {};
  if (sides.top) b.top = sides.top;
  if (sides.bottom) b.bottom = sides.bottom;
  if (sides.left) b.left = sides.left;
  if (sides.right) b.right = sides.right;
  return b;
}

function setStyledCell(ws: Record<string, any>, r: number, c: number, value: string, style: any) {
  const addr = XLSX.utils.encode_cell({ r, c });
  ws[addr] = {
    v: value ?? '',
    t: 's',
    s: style,
  };
}

export interface RemedialExcelParams {
  matrix: {
    visibleMapelColumns: RemedialMapelColumn[];
    rows: RemedialKelasRow[];
    mapelTotals: Record<number, number>;
  };
  schoolName?: string;
  jenisLabel?: string;
  kelasSummaryLabel?: string;
  includeBelumUjian?: boolean;
}

export function buildRemedialStyledWorkbook({
  matrix,
  schoolName = 'SMP IT Hidayatul Mubtadi-ien',
  jenisLabel = 'Semua Jenis Ujian',
  kelasSummaryLabel = 'Semua Kelas',
  includeBelumUjian = false,
}: RemedialExcelParams) {
  const mapelCols = matrix?.visibleMapelColumns || [];
  const dataRows = matrix?.rows || [];
  const mapelTotals = matrix?.mapelTotals || {};
  const lastCol = Math.max(1, mapelCols.length);

  const ws: Record<string, any> = {};
  const merges: any[] = [];
  const rowHeights: any[] = [];
  const colMaxChars = new Array<number>(lastCol + 1).fill(14);
  colMaxChars[0] = 14;

  const dateStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  // Baris 0: Judul Utama
  const titleText = `DAFTAR SISWA REMEDIAL UJIAN CBT (${String(jenisLabel).toUpperCase()})`;
  const titleStyle = {
    font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.NAVY } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: makeBorder({
      top: medium(COLORS.NAVY_DARK),
      bottom: thin(COLORS.NAVY_DARK),
      left: medium(COLORS.NAVY_DARK),
      right: medium(COLORS.NAVY_DARK),
    }),
  };
  for (let c = 0; c <= lastCol; c++) {
    setStyledCell(ws, 0, c, c === 0 ? titleText : '', titleStyle);
  }
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } });
  rowHeights[0] = { hpt: 30 };

  // Baris 1: Subjudul Lembaga & Filter
  const subParts = [
    schoolName,
    `Kelas: ${kelasSummaryLabel}`,
    includeBelumUjian ? 'Mode: Remedial (R) + Susulan (S)' : 'Mode: Remedial (R)',
    `Tanggal: ${dateStr}`,
  ];
  const subText = subParts.join('   |   ');
  const subStyle = {
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: makeBorder({
      top: thin(COLORS.BORDER_LIGHT),
      bottom: thin(COLORS.INDIGO_BORDER),
      left: medium(COLORS.NAVY_DARK),
      right: medium(COLORS.NAVY_DARK),
    }),
  };
  for (let c = 0; c <= lastCol; c++) {
    setStyledCell(ws, 1, c, c === 0 ? subText : '', subStyle);
  }
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } });
  rowHeights[1] = { hpt: 22 };

  // Baris 2: Legenda Warna
  const legendLabelStyle = {
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: COLORS.SLATE_DARK } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SLATE_BG } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: makeBorder({
      top: thin(COLORS.BORDER_LIGHT),
      bottom: thin(COLORS.BORDER_LIGHT),
      left: medium(COLORS.NAVY_DARK),
      right: thin(COLORS.BORDER_LIGHT),
    }),
  };
  const legendRemedialStyle = {
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: COLORS.REMEDIAL_TEXT } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.REMEDIAL_BG } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: makeBorder({
      top: thin(COLORS.REMEDIAL_BORDER),
      bottom: thin(COLORS.REMEDIAL_BORDER),
      left: thin(COLORS.REMEDIAL_BORDER),
      right: thin(COLORS.REMEDIAL_BORDER),
    }),
  };
  const legendSusulanStyle = {
    font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: COLORS.SUSULAN_TEXT } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SUSULAN_BG } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: makeBorder({
      top: thin(COLORS.SUSULAN_BORDER),
      bottom: thin(COLORS.SUSULAN_BORDER),
      left: thin(COLORS.SUSULAN_BORDER),
      right: thin(COLORS.SUSULAN_BORDER),
    }),
  };
  const legendTuntasStyle = {
    font: { name: 'Calibri', sz: 9.5, italic: true, color: { rgb: COLORS.SLATE_TEXT } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SLATE_BG } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: makeBorder({
      top: thin(COLORS.BORDER_LIGHT),
      bottom: thin(COLORS.BORDER_LIGHT),
      left: thin(COLORS.BORDER_LIGHT),
      right: medium(COLORS.NAVY_DARK),
    }),
  };

  if (lastCol >= 3) {
    setStyledCell(ws, 2, 0, 'Keterangan:', legendLabelStyle);
    setStyledCell(ws, 2, 1, '(R) = Remedial (Nilai < KKM)', legendRemedialStyle);
    setStyledCell(ws, 2, 2, '(S) = Susulan (Belum Ujian)', legendSusulanStyle);
    for (let c = 3; c <= lastCol; c++) {
      setStyledCell(
        ws,
        2,
        c,
        c === 3 ? '— Tuntas = Tidak ada siswa remedial' : '',
        legendTuntasStyle
      );
    }
    if (lastCol > 3) {
      merges.push({ s: { r: 2, c: 3 }, e: { r: 2, c: lastCol } });
    }
  } else if (lastCol === 2) {
    setStyledCell(ws, 2, 0, 'Keterangan:', legendLabelStyle);
    setStyledCell(ws, 2, 1, '(R) = Remedial (Nilai < KKM)', legendRemedialStyle);
    setStyledCell(ws, 2, 2, '(S) = Susulan (Belum Ujian)', {
      ...legendSusulanStyle,
      border: makeBorder({
        top: thin(COLORS.SUSULAN_BORDER),
        bottom: thin(COLORS.SUSULAN_BORDER),
        left: thin(COLORS.SUSULAN_BORDER),
        right: medium(COLORS.NAVY_DARK),
      }),
    });
  } else {
    setStyledCell(ws, 2, 0, '(R) Remedial', {
      ...legendRemedialStyle,
      border: makeBorder({
        top: thin(COLORS.REMEDIAL_BORDER),
        bottom: thin(COLORS.REMEDIAL_BORDER),
        left: medium(COLORS.NAVY_DARK),
        right: thin(COLORS.REMEDIAL_BORDER),
      }),
    });
    setStyledCell(ws, 2, 1, '(S) Susulan  |  — Tuntas', {
      ...legendSusulanStyle,
      border: makeBorder({
        top: thin(COLORS.SUSULAN_BORDER),
        bottom: thin(COLORS.SUSULAN_BORDER),
        left: thin(COLORS.SUSULAN_BORDER),
        right: medium(COLORS.NAVY_DARK),
      }),
    });
  }
  rowHeights[2] = { hpt: 22 };

  // Baris 3: Spasi pemisah tipis
  rowHeights[3] = { hpt: 8 };

  // Baris 4: Header Tabel
  setStyledCell(ws, 4, 0, 'KELAS', {
    font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.NAVY } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: makeBorder({
      top: medium(COLORS.NAVY_DARK),
      bottom: medium(COLORS.NAVY_DARK),
      left: medium(COLORS.NAVY_DARK),
      right: thin('5B65C2'),
    }),
  });

  mapelCols.forEach((m, idx) => {
    const c = idx + 1;
    const total = mapelTotals[m.mapel_id] || 0;
    const label = `${m.nama_mapel}\n(${total > 0 ? `${total} siswa` : 'Tuntas'})`;
    colMaxChars[c] = Math.max(colMaxChars[c], String(m.nama_mapel).length + 4);

    setStyledCell(ws, 4, c, label, {
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.WHITE } },
      fill: { patternType: 'solid', fgColor: { rgb: COLORS.HEADER_MAPEL } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: makeBorder({
        top: medium(COLORS.NAVY_DARK),
        bottom: medium(COLORS.NAVY_DARK),
        left: thin('5B65C2'),
        right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin('5B65C2'),
      }),
    });
  });
  rowHeights[4] = { hpt: 36 };

  // Baris 5+: Data Per Kelas
  let curR = 5;

  dataRows.forEach((row) => {
    const maxLen = Math.max(
      1,
      ...mapelCols.map((m) => (row.cellsByMapelId[m.mapel_id] || []).length)
    );
    const startR = curR;
    const endR = curR + maxLen - 1;

    const kelasText = `${row.nama_kelas}\n(${row.total_remedial_unik > 0 ? `${row.total_remedial_unik} siswa` : 'Tuntas'})`;
    if (maxLen > 1) {
      merges.push({ s: { r: startR, c: 0 }, e: { r: endR, c: 0 } });
    }

    for (let r = startR; r <= endR; r++) {
      setStyledCell(ws, r, 0, r === startR ? kelasText : '', {
        font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: COLORS.NAVY } },
        fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: makeBorder({
          top: r === startR ? thin(COLORS.INDIGO_BORDER) : undefined,
          bottom: r === endR ? medium(COLORS.INDIGO_BORDER) : undefined,
          left: medium(COLORS.NAVY_DARK),
          right: thin(COLORS.INDIGO_BORDER),
        }),
      });
    }

    const rowMaxTextLen = new Array<number>(maxLen).fill(0);

    mapelCols.forEach((m, mIdx) => {
      const c = mIdx + 1;
      const list = row.cellsByMapelId[m.mapel_id] || [];
      const isRightEdge = c === lastCol;

      if (list.length === 0) {
        if (maxLen > 1) {
          merges.push({ s: { r: startR, c }, e: { r: endR, c } });
        }
        for (let r = startR; r <= endR; r++) {
          setStyledCell(ws, r, c, r === startR ? '— Tuntas' : '', {
            font: { name: 'Calibri', sz: 9.5, italic: true, color: { rgb: COLORS.SLATE_TEXT } },
            fill: { patternType: 'solid', fgColor: { rgb: COLORS.SLATE_BG } },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: makeBorder({
              top: r === startR ? thin(COLORS.BORDER_LIGHT) : undefined,
              bottom: r === endR ? medium(COLORS.INDIGO_BORDER) : undefined,
              left: thin(COLORS.BORDER_LIGHT),
              right: isRightEdge ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_LIGHT),
            }),
          });
        }
        return;
      }

      for (let i = 0; i < maxLen; i++) {
        const r = startR + i;
        const entry = list[i];
        const isBottom = r === endR;

        if (entry) {
          const isSusulan = entry.reason === 'susulan';
          const text = formatRemedialStudentLabel(i, entry);
          colMaxChars[c] = Math.max(colMaxChars[c], text.length + 2);
          rowMaxTextLen[i] = Math.max(rowMaxTextLen[i], text.length);

          const cellBg = isSusulan ? COLORS.SUSULAN_BG : COLORS.REMEDIAL_BG;
          const cellText = isSusulan ? COLORS.SUSULAN_TEXT : COLORS.REMEDIAL_TEXT;
          const cellBorder = isSusulan ? COLORS.SUSULAN_BORDER : COLORS.REMEDIAL_BORDER;

          setStyledCell(ws, r, c, text, {
            font: { name: 'Calibri', sz: 10, bold: false, color: { rgb: cellText } },
            fill: { patternType: 'solid', fgColor: { rgb: cellBg } },
            alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
            border: makeBorder({
              top: thin(cellBorder),
              bottom: isBottom ? medium(COLORS.INDIGO_BORDER) : thin(cellBorder),
              left: thin(cellBorder),
              right: isRightEdge ? medium(COLORS.NAVY_DARK) : thin(cellBorder),
            }),
          });
        } else {
          setStyledCell(ws, r, c, '', {
            font: { name: 'Calibri', sz: 10, color: { rgb: COLORS.SLATE_DARK } },
            fill: { patternType: 'solid', fgColor: { rgb: COLORS.WHITE } },
            alignment: { horizontal: 'left', vertical: 'center' },
            border: makeBorder({
              top: thin(COLORS.BORDER_GRID),
              bottom: isBottom ? medium(COLORS.INDIGO_BORDER) : thin(COLORS.BORDER_GRID),
              left: thin(COLORS.BORDER_GRID),
              right: isRightEdge ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_GRID),
            }),
          });
        }
      }
    });

    for (let i = 0; i < maxLen; i++) {
      rowHeights[startR + i] = { hpt: rowMaxTextLen[i] > 34 ? 30 : 21 };
    }

    curR = endR + 1;
  });

  // Baris Total Bawah
  setStyledCell(ws, curR, 0, 'TOTAL', {
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.NAVY } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: makeBorder({
      top: medium(COLORS.NAVY_DARK),
      bottom: medium(COLORS.NAVY_DARK),
      left: medium(COLORS.NAVY_DARK),
      right: thin('5B65C2'),
    }),
  });

  mapelCols.forEach((m, idx) => {
    const c = idx + 1;
    const total = mapelTotals[m.mapel_id] || 0;
    setStyledCell(ws, curR, c, total > 0 ? `${total} siswa` : 'Tuntas', {
      font: {
        name: 'Calibri',
        sz: 10,
        bold: true,
        color: { rgb: total > 0 ? COLORS.NAVY : COLORS.SLATE_TEXT },
      },
      fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: makeBorder({
        top: medium(COLORS.NAVY_DARK),
        bottom: medium(COLORS.NAVY_DARK),
        left: thin(COLORS.INDIGO_BORDER),
        right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.INDIGO_BORDER),
      }),
    });
  });
  rowHeights[curR] = { hpt: 25 };

  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: curR, c: lastCol },
  });
  ws['!merges'] = merges;
  ws['!rows'] = rowHeights;
  ws['!cols'] = colMaxChars.map((ch, idx) => ({
    wch: idx === 0 ? 14 : Math.max(25, Math.min(40, ch)),
  }));
  ws['!margins'] = {
    left: 0.4,
    right: 0.4,
    top: 0.5,
    bottom: 0.5,
    header: 0.25,
    footer: 0.25,
  };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Daftar Remedial');

  const safeJenis = String(jenisLabel).replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeKelas = String(kelasSummaryLabel)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 40);
  const fileName = `Daftar_Siswa_Remedial_${safeJenis}_${safeKelas}.xlsx`;

  return { wb, ws, fileName };
}

export function generateRemedialExcelBase64(params: RemedialExcelParams): {
  base64: string;
  fileName: string;
} {
  const { wb, fileName } = buildRemedialStyledWorkbook(params);
  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  return { base64, fileName };
}
