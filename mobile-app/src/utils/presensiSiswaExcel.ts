import XLSX from 'xlsx-js-style';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { normalizePengaturanHari, PengaturanHariPresensi } from './presensiHariHelper';

const BULAN_NAMA = [
  'JANUARI',
  'FEBRUARI',
  'MARET',
  'APRIL',
  'MEI',
  'JUNI',
  'JULI',
  'AGUSTUS',
  'SEPTEMBER',
  'OKTOBER',
  'NOVEMBER',
  'DESEMBER',
];

const BULAN_TITLE = [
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

const BULAN_SINGKAT = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'];
const HARI_SINGKAT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const KET_CODES = ['H', 'D', 'T', 'S', 'I', 'B', 'A'] as const;
type KetCode = (typeof KET_CODES)[number];

const COLORS = {
  NAVY: '1E257F',
  NAVY_DARK: '14195C',
  HEADER_SUB: '273096',
  SOFT_INDIGO: 'ECEEFF',
  WHITE: 'FFFFFF',
  ZEBRA: 'F8FAFC',
  DARK_TEXT: '0F172A',
  MUTED_TEXT: '64748B',
  BORDER: 'CBD5E1',
  BORDER_HEADER: '5B65C2',
  HOLIDAY_HEADER_BG: 'DC2626',
  HOLIDAY_CELL_BG: 'FCA5A5',
  HOLIDAY_TEXT: '7F1D1D',
  INVALID_BG: 'E2E8F0',
  INVALID_TEXT: '94A3B8',
  GREEN_TEXT: '166534',
  YELLOW_BG: 'FEF9C3',
  YELLOW_TEXT: '713F12',
  AMBER_BG: 'FEF3C7',
  AMBER_TEXT: '92400E',
  RED_BG: 'FEE2E2',
  RED_TEXT: 'B91C1C',
};

const thin = (rgb: string) => ({ style: 'thin', color: { rgb } });
const medium = (rgb: string) => ({ style: 'medium', color: { rgb } });

const CODE_CELL_STYLE: Record<KetCode, { bg: string | null; text: string; bold: boolean }> = {
  H: { bg: null, text: COLORS.GREEN_TEXT, bold: true },
  D: { bg: COLORS.SOFT_INDIGO, text: COLORS.NAVY, bold: true },
  T: { bg: COLORS.YELLOW_BG, text: COLORS.YELLOW_TEXT, bold: true },
  S: { bg: COLORS.AMBER_BG, text: COLORS.AMBER_TEXT, bold: true },
  I: { bg: COLORS.SOFT_INDIGO, text: COLORS.NAVY, bold: true },
  B: { bg: COLORS.RED_BG, text: COLORS.RED_TEXT, bold: true },
  A: { bg: COLORS.RED_BG, text: COLORS.RED_TEXT, bold: true },
};

export interface PresensiExportSiswa {
  nipd?: string | null;
  nama?: string | null;
  kelas?: string | null;
  jenis_kelamin?: string | null;
  jk?: string | null;
}

export interface PresensiExportRecord {
  nipd?: string | null;
  tanggal?: string | null;
  status?: string | null;
}

interface DedupedRecord {
  nipd: string;
  tanggal: string;
  code: KetCode;
}

export interface PresensiExportParams {
  mode: 'harian' | 'mingguan' | 'bulanan' | 'semester';
  bulan1Based: number;
  tahun: number;
  semesterLabel?: string;
  tahunAjaran?: string;
  tahunSemester?: number;
  kelasFilter?: string;
  siswaList: PresensiExportSiswa[];
  monthlyPresensiList: PresensiExportRecord[];
  semesterPresensiList?: PresensiExportRecord[];
  schoolName?: string;
  pengaturanHari?: Partial<PengaturanHariPresensi> | null;
}

function mapStatusToCode(status?: string | null): KetCode | '' {
  const st = String(status || '').toLowerCase();
  if (!st) return '';
  if (st.includes('dispensasi')) return 'D';
  if (st.includes('terlambat')) return 'T';
  if (st.includes('hadir')) return 'H';
  if (st.includes('sakit')) return 'S';
  if (st.includes('izin')) return 'I';
  if (st.includes('bolos')) return 'B';
  if (st.includes('alfa') || st.includes('alpha') || st.includes('tanpa keterangan')) return 'A';
  return '';
}

function normalizeJK(raw?: string | null): string {
  const s = String(raw || '').trim().toUpperCase();
  if (s.startsWith('L')) return 'L';
  if (s.startsWith('P')) return 'P';
  return '-';
}

interface MonthDayInfo {
  day: number;
  valid: boolean;
  dayLabel: string;
  isHoliday: boolean;
  isCustomHoliday: boolean;
  holidayReason: string;
}

function getMonthDayInfo(
  tahun: number,
  bulan1Based: number,
  pengaturanHari?: Partial<PengaturanHariPresensi> | null
): MonthDayInfo[] {
  const daysInMonth = new Date(tahun, bulan1Based, 0).getDate();
  const cfg = pengaturanHari ? normalizePengaturanHari(pengaturanHari) : null;
  const liburMap = new Map<string, string>(
    (cfg?.hari_libur || []).map((h) => [
      String(h.tanggal || '').slice(0, 10),
      String(h.keterangan || '').trim() || 'Hari Libur Sekolah',
    ])
  );

  const info: MonthDayInfo[] = [];
  for (let d = 1; d <= 31; d++) {
    if (d > daysInMonth) {
      info.push({
        day: d,
        valid: false,
        dayLabel: '-',
        isHoliday: false,
        isCustomHoliday: false,
        holidayReason: '',
      });
      continue;
    }
    const iso = `${tahun}-${String(bulan1Based).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dow = new Date(Date.UTC(tahun, bulan1Based - 1, d)).getUTCDay();
    const hariCfg = cfg?.jadwal_hari_kerja?.[String(dow)];
    const isOffDay = hariCfg ? hariCfg.aktif === false : dow === 0;
    const customReason = liburMap.get(iso) || '';
    info.push({
      day: d,
      valid: true,
      dayLabel: HARI_SINGKAT[dow],
      isHoliday: isOffDay || Boolean(customReason),
      isCustomHoliday: Boolean(customReason),
      holidayReason: customReason || (isOffDay ? `Hari ${HARI_SINGKAT[dow]} (Libur Mingguan)` : ''),
    });
  }
  return info;
}

function formatCustomHolidaySummary(dayInfos: MonthDayInfo[]): string {
  const custom = dayInfos.filter((di) => di.valid && di.isCustomHoliday);
  if (custom.length === 0) return '';

  const segments: Array<{ startDay: number; endDay: number; reason: string }> = [];
  let start = custom[0];
  let prev = custom[0];
  for (let i = 1; i < custom.length; i++) {
    const cur = custom[i];
    if (cur.day === prev.day + 1 && cur.holidayReason === prev.holidayReason) {
      prev = cur;
    } else {
      segments.push({ startDay: start.day, endDay: prev.day, reason: prev.holidayReason });
      start = cur;
      prev = cur;
    }
  }
  segments.push({ startDay: start.day, endDay: prev.day, reason: prev.holidayReason });

  const parts = segments.map((seg) =>
    seg.startDay === seg.endDay
      ? `Tgl ${seg.startDay} (${seg.reason})`
      : `Tgl ${seg.startDay}–${seg.endDay} (${seg.reason})`
  );
  return `Hari Libur Khusus Bulan Ini: ${parts.join(', ')}`;
}

function deduplicatePresensi(records: PresensiExportRecord[]): DedupedRecord[] {
  const map = new Map<string, DedupedRecord>();
  records.forEach((p) => {
    const nipd = String(p.nipd || '').trim();
    const tgl = String(p.tanggal || '').slice(0, 10);
    const code = mapStatusToCode(p.status);
    if (!nipd || !tgl || !code) return;
    map.set(`${nipd}|${tgl}`, { nipd, tanggal: tgl, code });
  });
  return Array.from(map.values());
}

function sanitizeSheetName(rawName: string, usedNames: Set<string>): string {
  const base =
    String(rawName || 'Rekap')
      .replace(/[:\\/?*[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Rekap';

  let candidate = base;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function emptyCounts(): Record<KetCode, number> {
  return { H: 0, D: 0, T: 0, S: 0, I: 0, B: 0, A: 0 };
}

function setCell(
  ws: Record<string, any>,
  r: number,
  c: number,
  value: string | number,
  style: Record<string, any>,
  type: 's' | 'n' = 's',
  formula?: string | null
) {
  const addr = XLSX.utils.encode_cell({ r, c });
  const cell: Record<string, any> = { v: value ?? '', t: type, s: style };
  if (formula) cell.f = formula;
  ws[addr] = cell;
}

function buildMonthlyClassSheet({
  kelasName,
  bulan1Based,
  tahun,
  siswaList,
  dedupedRecords,
  schoolName = 'SMP IT Hidayatul Mubtadi-ien',
  pengaturanHari = null,
}: {
  kelasName: string;
  bulan1Based: number;
  tahun: number;
  siswaList: PresensiExportSiswa[];
  dedupedRecords: DedupedRecord[];
  schoolName?: string;
  pengaturanHari?: Partial<PengaturanHariPresensi> | null;
}) {
  const namaBulan = BULAN_NAMA[bulan1Based - 1] || String(bulan1Based);
  const monthPrefix = `${tahun}-${String(bulan1Based).padStart(2, '0')}-`;
  const dayInfos = getMonthDayInfo(tahun, bulan1Based, pengaturanHari);
  const lastCol = 4 + 31 + KET_CODES.length - 1;
  const ketStartCol = 35;

  const presensiByNipd = new Map<string, Record<number, KetCode>>();
  dedupedRecords.forEach((p) => {
    if (!p.tanggal.startsWith(monthPrefix)) return;
    const day = Number(p.tanggal.slice(8, 10));
    if (!day) return;
    if (!presensiByNipd.has(p.nipd)) presensiByNipd.set(p.nipd, {});
    presensiByNipd.get(p.nipd)![day] = p.code;
  });

  const sortedSiswa = [...siswaList].sort((a, b) =>
    String(a.nama || '').localeCompare(String(b.nama || ''), 'id')
  );

  const ws: Record<string, any> = {};
  const merges: any[] = [];
  const rowHeights: Array<{ hpt: number }> = [];
  const dateStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const titleStyle = {
    font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.NAVY } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: {
      top: medium(COLORS.NAVY_DARK),
      bottom: thin(COLORS.NAVY_DARK),
      left: medium(COLORS.NAVY_DARK),
      right: medium(COLORS.NAVY_DARK),
    },
  };
  for (let c = 0; c <= lastCol; c++) {
    setCell(ws, 0, c, c === 0 ? `REKAP PRESENSI SISWA BULAN ${namaBulan} ${tahun}` : '', titleStyle);
  }
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } });
  rowHeights[0] = { hpt: 30 };

  const subStyle = {
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: {
      top: thin(COLORS.BORDER),
      bottom: thin(COLORS.NAVY),
      left: medium(COLORS.NAVY_DARK),
      right: medium(COLORS.NAVY_DARK),
    },
  };
  const subText = `${schoolName}   |   KELAS ${String(kelasName || '-').toUpperCase()}   |   Dicetak: ${dateStr}`;
  for (let c = 0; c <= lastCol; c++) {
    setCell(ws, 1, c, c === 0 ? subText : '', subStyle);
  }
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } });
  rowHeights[1] = { hpt: 22 };
  rowHeights[2] = { hpt: 8 };

  const makeHeaderStyle = (r: number, c: number, bg = COLORS.NAVY, fontColor = COLORS.WHITE, sz = 10) => ({
    font: { name: 'Calibri', sz, bold: true, color: { rgb: fontColor } },
    fill: { patternType: 'solid', fgColor: { rgb: bg } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: {
      top: r === 3 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
      bottom: r === 5 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
      left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
      right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
    },
  });

  ['NO', 'NAMA', 'JK', 'NIPD'].forEach((label, c) => {
    for (let r = 3; r <= 5; r++) {
      setCell(ws, r, c, r === 3 ? label : '', makeHeaderStyle(r, c, COLORS.NAVY));
    }
    merges.push({ s: { r: 3, c }, e: { r: 5, c } });
  });

  for (let c = 4; c <= 34; c++) {
    setCell(ws, 3, c, c === 4 ? 'TANGGAL' : '', makeHeaderStyle(3, c, COLORS.NAVY));
  }
  merges.push({ s: { r: 3, c: 4 }, e: { r: 3, c: 34 } });

  dayInfos.forEach((di, idx) => {
    const c = 4 + idx;
    if (!di.valid) {
      setCell(ws, 4, c, di.day, makeHeaderStyle(4, c, COLORS.INVALID_BG, COLORS.INVALID_TEXT, 9), 'n');
      setCell(ws, 5, c, '-', makeHeaderStyle(5, c, COLORS.INVALID_BG, COLORS.INVALID_TEXT, 9));
    } else if (di.isHoliday) {
      setCell(ws, 4, c, di.day, makeHeaderStyle(4, c, COLORS.HOLIDAY_HEADER_BG, COLORS.WHITE, 9.5), 'n');
      setCell(ws, 5, c, di.dayLabel, makeHeaderStyle(5, c, COLORS.HOLIDAY_HEADER_BG, COLORS.WHITE, 8.5));
    } else {
      setCell(ws, 4, c, di.day, makeHeaderStyle(4, c, COLORS.HEADER_SUB, COLORS.WHITE, 9.5), 'n');
      setCell(ws, 5, c, di.dayLabel, makeHeaderStyle(5, c, COLORS.HEADER_SUB, COLORS.SOFT_INDIGO, 8.5));
    }
  });

  for (let c = ketStartCol; c <= lastCol; c++) {
    setCell(ws, 3, c, c === ketStartCol ? 'KET' : '', makeHeaderStyle(3, c, COLORS.NAVY));
  }
  merges.push({ s: { r: 3, c: ketStartCol }, e: { r: 3, c: lastCol } });

  KET_CODES.forEach((code, idx) => {
    const c = ketStartCol + idx;
    setCell(ws, 4, c, code, makeHeaderStyle(4, c, COLORS.HEADER_SUB, COLORS.WHITE, 9.5));
    setCell(ws, 5, c, '', makeHeaderStyle(5, c, COLORS.HEADER_SUB, COLORS.WHITE, 9.5));
    merges.push({ s: { r: 4, c }, e: { r: 5, c } });
  });

  rowHeights[3] = { hpt: 22 };
  rowHeights[4] = { hpt: 19 };
  rowHeights[5] = { hpt: 18 };

  const firstDataExcelRow = 7;
  let maxNameLen = 24;
  const colTotals = emptyCounts();

  sortedSiswa.forEach((siswa, idx) => {
    const r = 6 + idx;
    const excelRow = r + 1;
    const rowBg = idx % 2 === 1 ? COLORS.ZEBRA : COLORS.WHITE;
    const namaStr = String(siswa.nama || '-');
    maxNameLen = Math.max(maxNameLen, namaStr.length + 3);

    const makeBodyBorder = (c: number) => ({
      top: thin(COLORS.BORDER),
      bottom: thin(COLORS.BORDER),
      left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
      right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
    });

    const baseCenter = (c: number) => ({
      font: { name: 'Calibri', sz: 10, color: { rgb: COLORS.DARK_TEXT } },
      fill: { patternType: 'solid', fgColor: { rgb: rowBg } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: makeBodyBorder(c),
    });

    setCell(ws, r, 0, idx + 1, baseCenter(0), 'n');
    setCell(ws, r, 1, namaStr, { ...baseCenter(1), alignment: { horizontal: 'left', vertical: 'center' } });
    setCell(ws, r, 2, normalizeJK(siswa.jenis_kelamin ?? siswa.jk), baseCenter(2));
    setCell(ws, r, 3, String(siswa.nipd || ''), baseCenter(3), 's');

    const daysObj = presensiByNipd.get(String(siswa.nipd || '').trim()) || {};
    const rowCounts = emptyCounts();

    dayInfos.forEach((di, dIdx) => {
      const c = 4 + dIdx;
      if (!di.valid) {
        setCell(ws, r, c, '', {
          font: { name: 'Calibri', sz: 9, color: { rgb: COLORS.INVALID_TEXT } },
          fill: { patternType: 'solid', fgColor: { rgb: COLORS.INVALID_BG } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: makeBodyBorder(c),
        });
        return;
      }

      const code = daysObj[di.day] || '';
      if (code) {
        rowCounts[code] += 1;
        colTotals[code] += 1;
      }

      if (di.isHoliday) {
        setCell(ws, r, c, code, {
          font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.HOLIDAY_TEXT } },
          fill: { patternType: 'solid', fgColor: { rgb: COLORS.HOLIDAY_CELL_BG } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: makeBodyBorder(c),
        });
        return;
      }

      const meta = code ? CODE_CELL_STYLE[code] : null;
      setCell(ws, r, c, code, {
        font: {
          name: 'Calibri',
          sz: 10,
          bold: Boolean(meta?.bold),
          color: { rgb: meta?.text || COLORS.DARK_TEXT },
        },
        fill: { patternType: 'solid', fgColor: { rgb: meta?.bg || rowBg } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: makeBodyBorder(c),
      });
    });

    KET_CODES.forEach((code, kIdx) => {
      const c = ketStartCol + kIdx;
      const countVal = rowCounts[code];
      const highlightBad = (code === 'B' || code === 'A') && countVal > 0;
      const highlightWarn = (code === 'T' || code === 'S') && countVal > 0;
      const cellBg = highlightBad ? COLORS.RED_BG : highlightWarn ? COLORS.YELLOW_BG : rowBg;
      const textColor = highlightBad
        ? COLORS.RED_TEXT
        : highlightWarn
          ? COLORS.YELLOW_TEXT
          : COLORS.DARK_TEXT;

      setCell(
        ws,
        r,
        c,
        countVal,
        {
          font: { name: 'Calibri', sz: 10, bold: countVal > 0, color: { rgb: textColor } },
          fill: { patternType: 'solid', fgColor: { rgb: cellBg } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: makeBodyBorder(c),
          numFmt: '#,##0',
        },
        'n',
        `COUNTIF(E${excelRow}:AI${excelRow},"${code}")`
      );
    });

    rowHeights[r] = { hpt: 20 };
  });

  const totalRow = 6 + sortedSiswa.length;
  const lastDataExcelRow = firstDataExcelRow + sortedSiswa.length - 1;
  const makeTotalStyle = (c: number, align: 'center' | 'right' = 'center') => ({
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: align, vertical: 'center' },
    border: {
      top: medium(COLORS.NAVY),
      bottom: medium(COLORS.NAVY_DARK),
      left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
      right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
    },
    numFmt: '#,##0',
  });

  for (let c = 0; c <= 34; c++) {
    setCell(
      ws,
      totalRow,
      c,
      c === 0 ? `TOTAL BULAN ${namaBulan} (${sortedSiswa.length} SISWA)` : '',
      makeTotalStyle(c, 'right')
    );
  }
  merges.push({ s: { r: totalRow, c: 0 }, e: { r: totalRow, c: 34 } });

  KET_CODES.forEach((code, kIdx) => {
    const c = ketStartCol + kIdx;
    const colLetter = XLSX.utils.encode_col(c);
    const formula =
      sortedSiswa.length > 0 ? `SUM(${colLetter}${firstDataExcelRow}:${colLetter}${lastDataExcelRow})` : null;
    setCell(ws, totalRow, c, colTotals[code], makeTotalStyle(c, 'center'), 'n', formula);
  });
  rowHeights[totalRow] = { hpt: 24 };

  const noteRow = totalRow + 2;
  setCell(
    ws,
    noteRow,
    0,
    'Keterangan: H = Hadir, D = Dispensasi, T = Terlambat, S = Sakit, I = Izin, B = Bolos, A = Alfa   |   Kolom Merah = Hari Libur (Mingguan / Tanggal Merah)',
    {
      font: { name: 'Calibri', sz: 9, italic: true, color: { rgb: COLORS.MUTED_TEXT } },
      alignment: { horizontal: 'left', vertical: 'center' },
    }
  );
  merges.push({ s: { r: noteRow, c: 0 }, e: { r: noteRow, c: lastCol } });
  rowHeights[noteRow] = { hpt: 18 };

  const customHolidayNote = formatCustomHolidaySummary(dayInfos);
  let lastFooterRow = noteRow;
  if (customHolidayNote) {
    lastFooterRow = noteRow + 1;
    setCell(ws, lastFooterRow, 0, customHolidayNote, {
      font: { name: 'Calibri', sz: 9, italic: true, bold: true, color: { rgb: COLORS.HOLIDAY_TEXT } },
      alignment: { horizontal: 'left', vertical: 'center' },
    });
    merges.push({ s: { r: lastFooterRow, c: 0 }, e: { r: lastFooterRow, c: lastCol } });
    rowHeights[lastFooterRow] = { hpt: 18 };
  }

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastFooterRow, c: lastCol } });
  ws['!merges'] = merges;
  ws['!rows'] = rowHeights;
  ws['!cols'] = [
    { wch: 5 },
    { wch: Math.min(38, maxNameLen) },
    { wch: 4.5 },
    { wch: 13 },
    ...Array(31).fill({ wch: 4.2 }),
    ...KET_CODES.map(() => ({ wch: 5 })),
  ];
  ws['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
  ws['!margins'] = { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 };

  return ws;
}

function buildSemesterSummarySheet({
  kelasLabel,
  semesterLabel,
  tahunAjaran,
  siswaList,
  dedupedRecords,
  linkedMonthSheetNames = null,
  schoolName = 'SMP IT Hidayatul Mubtadi-ien',
}: {
  kelasLabel: string;
  semesterLabel: string;
  tahunAjaran: string;
  siswaList: PresensiExportSiswa[];
  dedupedRecords: DedupedRecord[];
  linkedMonthSheetNames?: string[] | null;
  schoolName?: string;
}) {
  const headers = ['NO', 'NAMA SISWA', 'JK', 'NIPD', 'KELAS', ...KET_CODES, 'TOTAL'];
  const lastCol = headers.length - 1;
  const ketStartCol = 5;
  const totalCol = lastCol;

  const countsByNipd = new Map<string, Record<KetCode, number>>();
  dedupedRecords.forEach((p) => {
    if (!countsByNipd.has(p.nipd)) countsByNipd.set(p.nipd, emptyCounts());
    countsByNipd.get(p.nipd)![p.code] += 1;
  });

  const sortedSiswa = [...siswaList].sort(
    (a, b) =>
      String(a.kelas || '').localeCompare(String(b.kelas || ''), 'id') ||
      String(a.nama || '').localeCompare(String(b.nama || ''), 'id')
  );

  const ws: Record<string, any> = {};
  const merges: any[] = [];
  const rowHeights: Array<{ hpt: number }> = [];
  const dateStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const titleStyle = {
    font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.NAVY } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: {
      top: medium(COLORS.NAVY_DARK),
      bottom: thin(COLORS.NAVY_DARK),
      left: medium(COLORS.NAVY_DARK),
      right: medium(COLORS.NAVY_DARK),
    },
  };
  for (let c = 0; c <= lastCol; c++) {
    setCell(
      ws,
      0,
      c,
      c === 0 ? `REKAP PRESENSI SEMESTER ${semesterLabel.toUpperCase()} T.A. ${tahunAjaran}` : '',
      titleStyle
    );
  }
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } });
  rowHeights[0] = { hpt: 30 };

  const subStyle = {
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: {
      top: thin(COLORS.BORDER),
      bottom: thin(COLORS.NAVY),
      left: medium(COLORS.NAVY_DARK),
      right: medium(COLORS.NAVY_DARK),
    },
  };
  const subText = `${schoolName}   |   Cakupan: ${kelasLabel}   |   Dicetak: ${dateStr}`;
  for (let c = 0; c <= lastCol; c++) {
    setCell(ws, 1, c, c === 0 ? subText : '', subStyle);
  }
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } });
  rowHeights[1] = { hpt: 22 };
  rowHeights[2] = { hpt: 8 };

  headers.forEach((h, c) => {
    setCell(ws, 3, c, h, {
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.WHITE } },
      fill: {
        patternType: 'solid',
        fgColor: { rgb: c >= ketStartCol && c < totalCol ? COLORS.HEADER_SUB : COLORS.NAVY },
      },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: {
        top: medium(COLORS.NAVY_DARK),
        bottom: medium(COLORS.NAVY_DARK),
        left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
        right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
      },
    });
  });
  rowHeights[3] = { hpt: 28 };

  const firstDataExcelRow = 5;
  let maxNameLen = 26;
  const colTotals = emptyCounts();
  let grandTotal = 0;

  sortedSiswa.forEach((siswa, idx) => {
    const r = 4 + idx;
    const excelRow = r + 1;
    const monthExcelRow = 7 + idx;
    const rowBg = idx % 2 === 1 ? COLORS.ZEBRA : COLORS.WHITE;
    const namaStr = String(siswa.nama || '-');
    maxNameLen = Math.max(maxNameLen, namaStr.length + 3);

    const borderFor = (c: number) => ({
      top: thin(COLORS.BORDER),
      bottom: thin(COLORS.BORDER),
      left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
      right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
    });

    const baseCenter = (c: number) => ({
      font: { name: 'Calibri', sz: 10, color: { rgb: COLORS.DARK_TEXT } },
      fill: { patternType: 'solid', fgColor: { rgb: rowBg } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: borderFor(c),
    });

    setCell(ws, r, 0, idx + 1, baseCenter(0), 'n');
    setCell(ws, r, 1, namaStr, { ...baseCenter(1), alignment: { horizontal: 'left', vertical: 'center' } });
    setCell(ws, r, 2, normalizeJK(siswa.jenis_kelamin ?? siswa.jk), baseCenter(2));
    setCell(ws, r, 3, String(siswa.nipd || ''), baseCenter(3), 's');
    setCell(ws, r, 4, String(siswa.kelas || '-'), baseCenter(4), 's');

    const cMap = countsByNipd.get(String(siswa.nipd || '').trim()) || emptyCounts();
    let rowSum = 0;
    KET_CODES.forEach((code, kIdx) => {
      const c = ketStartCol + kIdx;
      const val = cMap[code] || 0;
      rowSum += val;
      colTotals[code] += val;
      const isBad = (code === 'B' || code === 'A') && val > 0;
      const isWarn = (code === 'T' || code === 'S') && val > 0;

      let crossSheetFormula: string | null = null;
      if (linkedMonthSheetNames && linkedMonthSheetNames.length > 0) {
        const monthColLetter = XLSX.utils.encode_col(35 + kIdx);
        crossSheetFormula = `SUM(${linkedMonthSheetNames
          .map((sh) => `'${sh}'!${monthColLetter}${monthExcelRow}`)
          .join(',')})`;
      }

      setCell(
        ws,
        r,
        c,
        val,
        {
          font: {
            name: 'Calibri',
            sz: 10,
            bold: val > 0,
            color: { rgb: isBad ? COLORS.RED_TEXT : isWarn ? COLORS.YELLOW_TEXT : COLORS.DARK_TEXT },
          },
          fill: {
            patternType: 'solid',
            fgColor: { rgb: isBad ? COLORS.RED_BG : isWarn ? COLORS.YELLOW_BG : rowBg },
          },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: borderFor(c),
          numFmt: '#,##0',
        },
        'n',
        crossSheetFormula
      );
    });

    grandTotal += rowSum;
    setCell(
      ws,
      r,
      totalCol,
      rowSum,
      {
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
        fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: borderFor(totalCol),
        numFmt: '#,##0',
      },
      'n',
      `SUM(F${excelRow}:L${excelRow})`
    );
    rowHeights[r] = { hpt: 20 };
  });

  const totalRow = 4 + sortedSiswa.length;
  const lastDataExcelRow = firstDataExcelRow + sortedSiswa.length - 1;
  const makeTotalStyle = (c: number, align: 'center' | 'right' = 'center') => ({
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: align, vertical: 'center' },
    border: {
      top: medium(COLORS.NAVY),
      bottom: medium(COLORS.NAVY_DARK),
      left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
      right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
    },
    numFmt: '#,##0',
  });

  for (let c = 0; c < ketStartCol; c++) {
    setCell(
      ws,
      totalRow,
      c,
      c === 0 ? `TOTAL KESELURUHAN (${sortedSiswa.length} SISWA)` : '',
      makeTotalStyle(c, 'right')
    );
  }
  merges.push({ s: { r: totalRow, c: 0 }, e: { r: totalRow, c: ketStartCol - 1 } });

  KET_CODES.forEach((code, kIdx) => {
    const c = ketStartCol + kIdx;
    const colLetter = XLSX.utils.encode_col(c);
    const formula =
      sortedSiswa.length > 0 ? `SUM(${colLetter}${firstDataExcelRow}:${colLetter}${lastDataExcelRow})` : null;
    setCell(ws, totalRow, c, colTotals[code], makeTotalStyle(c), 'n', formula);
  });

  const totalColLetter = XLSX.utils.encode_col(totalCol);
  const grandFormula =
    sortedSiswa.length > 0
      ? `SUM(${totalColLetter}${firstDataExcelRow}:${totalColLetter}${lastDataExcelRow})`
      : null;
  setCell(ws, totalRow, totalCol, grandTotal, makeTotalStyle(totalCol), 'n', grandFormula);
  rowHeights[totalRow] = { hpt: 24 };

  const noteRow = totalRow + 2;
  setCell(
    ws,
    noteRow,
    0,
    'Keterangan: H = Hadir, D = Dispensasi, T = Terlambat, S = Sakit, I = Izin, B = Bolos, A = Alfa',
    {
      font: { name: 'Calibri', sz: 9, italic: true, color: { rgb: COLORS.MUTED_TEXT } },
      alignment: { horizontal: 'left', vertical: 'center' },
    }
  );
  merges.push({ s: { r: noteRow, c: 0 }, e: { r: noteRow, c: lastCol } });
  rowHeights[noteRow] = { hpt: 18 };

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: noteRow, c: lastCol } });
  ws['!merges'] = merges;
  ws['!rows'] = rowHeights;
  ws['!cols'] = [
    { wch: 5 },
    { wch: Math.min(38, maxNameLen) },
    { wch: 5 },
    { wch: 13 },
    { wch: 10 },
    ...KET_CODES.map(() => ({ wch: 6 })),
    { wch: 9 },
  ];
  ws['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
  ws['!margins'] = { left: 0.4, right: 0.4, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 };

  return ws;
}

function buildSemesterClassBreakdownSheet({
  kelasName,
  semesterLabel,
  tahunAjaran,
  semesterMonths,
  tahunSemester,
  siswaList,
  dedupedRecords,
  schoolName = 'SMP IT Hidayatul Mubtadi-ien',
}: {
  kelasName: string;
  semesterLabel: string;
  tahunAjaran: string;
  semesterMonths: number[];
  tahunSemester: number;
  siswaList: PresensiExportSiswa[];
  dedupedRecords: DedupedRecord[];
  schoolName?: string;
}) {
  const monthBuckets = ['H', 'T', 'S/I', 'B/A'];
  const monthColsStart = 4;
  const totalSemesterStart = monthColsStart + semesterMonths.length * monthBuckets.length;
  const grandTotalCol = totalSemesterStart + KET_CODES.length;
  const lastCol = grandTotalCol;

  const byNipdMonth = new Map<string, { H: number; T: number; SI: number; BA: number }>();
  const byNipdTotal = new Map<string, Record<KetCode, number>>();
  dedupedRecords.forEach((p) => {
    const m = Number(p.tanggal.slice(5, 7));
    if (!semesterMonths.includes(m)) return;

    const mKey = `${p.nipd}|${m}`;
    if (!byNipdMonth.has(mKey)) byNipdMonth.set(mKey, { H: 0, T: 0, SI: 0, BA: 0 });
    const mb = byNipdMonth.get(mKey)!;
    if (p.code === 'H' || p.code === 'D') mb.H += 1;
    else if (p.code === 'T') mb.T += 1;
    else if (p.code === 'S' || p.code === 'I') mb.SI += 1;
    else mb.BA += 1;

    if (!byNipdTotal.has(p.nipd)) byNipdTotal.set(p.nipd, emptyCounts());
    byNipdTotal.get(p.nipd)![p.code] += 1;
  });

  const sortedSiswa = [...siswaList].sort((a, b) =>
    String(a.nama || '').localeCompare(String(b.nama || ''), 'id')
  );

  const ws: Record<string, any> = {};
  const merges: any[] = [];
  const rowHeights: Array<{ hpt: number }> = [];
  const dateStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const titleStyle = {
    font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.NAVY } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: {
      top: medium(COLORS.NAVY_DARK),
      bottom: thin(COLORS.NAVY_DARK),
      left: medium(COLORS.NAVY_DARK),
      right: medium(COLORS.NAVY_DARK),
    },
  };
  for (let c = 0; c <= lastCol; c++) {
    setCell(
      ws,
      0,
      c,
      c === 0
        ? `REKAP PRESENSI BULANAN SEMESTER ${semesterLabel.toUpperCase()} — KELAS ${kelasName.toUpperCase()}`
        : '',
      titleStyle
    );
  }
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } });
  rowHeights[0] = { hpt: 30 };

  const subStyle = {
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: {
      top: thin(COLORS.BORDER),
      bottom: thin(COLORS.NAVY),
      left: medium(COLORS.NAVY_DARK),
      right: medium(COLORS.NAVY_DARK),
    },
  };
  const subText = `${schoolName}   |   T.A. ${tahunAjaran}   |   Tahun ${tahunSemester}   |   Dicetak: ${dateStr}`;
  for (let c = 0; c <= lastCol; c++) {
    setCell(ws, 1, c, c === 0 ? subText : '', subStyle);
  }
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } });
  rowHeights[1] = { hpt: 22 };
  rowHeights[2] = { hpt: 8 };

  const makeHeaderStyle = (r: number, c: number, bg = COLORS.NAVY, sz = 9.5) => ({
    font: { name: 'Calibri', sz, bold: true, color: { rgb: COLORS.WHITE } },
    fill: { patternType: 'solid', fgColor: { rgb: bg } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: {
      top: r === 3 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
      bottom: r === 4 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
      left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
      right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER_HEADER),
    },
  });

  ['NO', 'NAMA SISWA', 'JK', 'NIPD'].forEach((label, c) => {
    setCell(ws, 3, c, label, makeHeaderStyle(3, c, COLORS.NAVY, 10));
    setCell(ws, 4, c, '', makeHeaderStyle(4, c, COLORS.NAVY, 10));
    merges.push({ s: { r: 3, c }, e: { r: 4, c } });
  });

  semesterMonths.forEach((m, mIdx) => {
    const startC = monthColsStart + mIdx * 4;
    const endC = startC + 3;
    const groupBg = mIdx % 2 === 0 ? COLORS.NAVY : COLORS.HEADER_SUB;
    for (let c = startC; c <= endC; c++) {
      setCell(ws, 3, c, c === startC ? BULAN_SINGKAT[m - 1] : '', makeHeaderStyle(3, c, groupBg, 10));
    }
    merges.push({ s: { r: 3, c: startC }, e: { r: 3, c: endC } });
    monthBuckets.forEach((bLabel, bIdx) => {
      setCell(ws, 4, startC + bIdx, bLabel, makeHeaderStyle(4, startC + bIdx, COLORS.HEADER_SUB, 9));
    });
  });

  for (let c = totalSemesterStart; c <= lastCol; c++) {
    setCell(
      ws,
      3,
      c,
      c === totalSemesterStart ? 'TOTAL SEMESTER' : '',
      makeHeaderStyle(3, c, COLORS.NAVY_DARK, 10)
    );
  }
  merges.push({ s: { r: 3, c: totalSemesterStart }, e: { r: 3, c: lastCol } });
  [...KET_CODES, 'TOT'].forEach((code, idx) => {
    const c = totalSemesterStart + idx;
    setCell(ws, 4, c, code, makeHeaderStyle(4, c, COLORS.NAVY, 9));
  });

  rowHeights[3] = { hpt: 22 };
  rowHeights[4] = { hpt: 20 };

  const firstDataExcelRow = 6;
  let maxNameLen = 24;
  const colSums = new Array<number>(lastCol + 1).fill(0);

  sortedSiswa.forEach((siswa, idx) => {
    const r = 5 + idx;
    const excelRow = r + 1;
    const rowBg = idx % 2 === 1 ? COLORS.ZEBRA : COLORS.WHITE;
    const namaStr = String(siswa.nama || '-');
    maxNameLen = Math.max(maxNameLen, namaStr.length + 3);

    const borderFor = (c: number) => ({
      top: thin(COLORS.BORDER),
      bottom: thin(COLORS.BORDER),
      left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
      right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
    });

    const baseCenter = (c: number) => ({
      font: { name: 'Calibri', sz: 10, color: { rgb: COLORS.DARK_TEXT } },
      fill: { patternType: 'solid', fgColor: { rgb: rowBg } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: borderFor(c),
    });

    setCell(ws, r, 0, idx + 1, baseCenter(0), 'n');
    setCell(ws, r, 1, namaStr, { ...baseCenter(1), alignment: { horizontal: 'left', vertical: 'center' } });
    setCell(ws, r, 2, normalizeJK(siswa.jenis_kelamin ?? siswa.jk), baseCenter(2));
    setCell(ws, r, 3, String(siswa.nipd || ''), baseCenter(3), 's');

    const nipdKey = String(siswa.nipd || '').trim();
    semesterMonths.forEach((m, mIdx) => {
      const startC = monthColsStart + mIdx * 4;
      const mb = byNipdMonth.get(`${nipdKey}|${m}`) || { H: 0, T: 0, SI: 0, BA: 0 };
      [mb.H, mb.T, mb.SI, mb.BA].forEach((val, bIdx) => {
        const c = startC + bIdx;
        colSums[c] += val;
        const isBad = bIdx === 3 && val > 0;
        const isWarn = bIdx === 1 && val > 0;
        setCell(
          ws,
          r,
          c,
          val,
          {
            font: {
              name: 'Calibri',
              sz: 9.5,
              bold: val > 0,
              color: {
                rgb: isBad
                  ? COLORS.RED_TEXT
                  : isWarn
                    ? COLORS.YELLOW_TEXT
                    : val > 0 && bIdx === 0
                      ? COLORS.GREEN_TEXT
                      : COLORS.DARK_TEXT,
              },
            },
            fill: {
              patternType: 'solid',
              fgColor: { rgb: isBad ? COLORS.RED_BG : isWarn ? COLORS.YELLOW_BG : rowBg },
            },
            alignment: { horizontal: 'center', vertical: 'center' },
            border: borderFor(c),
            numFmt: '#,##0',
          },
          'n'
        );
      });
    });

    const tMap = byNipdTotal.get(nipdKey) || emptyCounts();
    let rowGrand = 0;
    KET_CODES.forEach((code, kIdx) => {
      const c = totalSemesterStart + kIdx;
      const val = tMap[code] || 0;
      rowGrand += val;
      colSums[c] += val;
      const isBad = (code === 'B' || code === 'A') && val > 0;
      const isWarn = (code === 'T' || code === 'S') && val > 0;
      setCell(
        ws,
        r,
        c,
        val,
        {
          font: {
            name: 'Calibri',
            sz: 10,
            bold: val > 0,
            color: { rgb: isBad ? COLORS.RED_TEXT : isWarn ? COLORS.YELLOW_TEXT : COLORS.DARK_TEXT },
          },
          fill: {
            patternType: 'solid',
            fgColor: { rgb: isBad ? COLORS.RED_BG : isWarn ? COLORS.YELLOW_BG : rowBg },
          },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: borderFor(c),
          numFmt: '#,##0',
        },
        'n'
      );
    });

    colSums[grandTotalCol] += rowGrand;
    const sumStartLetter = XLSX.utils.encode_col(totalSemesterStart);
    const sumEndLetter = XLSX.utils.encode_col(totalSemesterStart + KET_CODES.length - 1);
    setCell(
      ws,
      r,
      grandTotalCol,
      rowGrand,
      {
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
        fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: borderFor(grandTotalCol),
        numFmt: '#,##0',
      },
      'n',
      `SUM(${sumStartLetter}${excelRow}:${sumEndLetter}${excelRow})`
    );
    rowHeights[r] = { hpt: 20 };
  });

  const totalRow = 5 + sortedSiswa.length;
  const lastDataExcelRow = firstDataExcelRow + sortedSiswa.length - 1;
  const makeTotalStyle = (c: number, align: 'center' | 'right' = 'center') => ({
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: COLORS.NAVY } },
    fill: { patternType: 'solid', fgColor: { rgb: COLORS.SOFT_INDIGO } },
    alignment: { horizontal: align, vertical: 'center' },
    border: {
      top: medium(COLORS.NAVY),
      bottom: medium(COLORS.NAVY_DARK),
      left: c === 0 ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
      right: c === lastCol ? medium(COLORS.NAVY_DARK) : thin(COLORS.BORDER),
    },
    numFmt: '#,##0',
  });

  for (let c = 0; c < monthColsStart; c++) {
    setCell(
      ws,
      totalRow,
      c,
      c === 0 ? `TOTAL KELAS ${kelasName.toUpperCase()} (${sortedSiswa.length} SISWA)` : '',
      makeTotalStyle(c, 'right')
    );
  }
  merges.push({ s: { r: totalRow, c: 0 }, e: { r: totalRow, c: monthColsStart - 1 } });

  for (let c = monthColsStart; c <= lastCol; c++) {
    const colLetter = XLSX.utils.encode_col(c);
    const formula =
      sortedSiswa.length > 0 ? `SUM(${colLetter}${firstDataExcelRow}:${colLetter}${lastDataExcelRow})` : null;
    setCell(ws, totalRow, c, colSums[c], makeTotalStyle(c), 'n', formula);
  }
  rowHeights[totalRow] = { hpt: 24 };

  const noteRow = totalRow + 2;
  setCell(
    ws,
    noteRow,
    0,
    'Keterangan Bulanan: H = Hadir+Dispen, T = Terlambat, S/I = Sakit+Izin, B/A = Bolos+Alfa   |   Total Semester: H, D, T, S, I, B, A lengkap',
    {
      font: { name: 'Calibri', sz: 9, italic: true, color: { rgb: COLORS.MUTED_TEXT } },
      alignment: { horizontal: 'left', vertical: 'center' },
    }
  );
  merges.push({ s: { r: noteRow, c: 0 }, e: { r: noteRow, c: lastCol } });
  rowHeights[noteRow] = { hpt: 18 };

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: noteRow, c: lastCol } });
  ws['!merges'] = merges;
  ws['!rows'] = rowHeights;
  ws['!cols'] = [
    { wch: 5 },
    { wch: Math.min(36, maxNameLen) },
    { wch: 4.5 },
    { wch: 13 },
    ...Array(semesterMonths.length * 4).fill({ wch: 4.5 }),
    ...KET_CODES.map(() => ({ wch: 5 })),
    { wch: 7 },
  ];
  ws['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
  ws['!margins'] = { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 };

  return ws;
}

export async function exportRekapPresensiSiswaMobile({
  mode,
  bulan1Based,
  tahun,
  semesterLabel = 'Ganjil',
  tahunAjaran = '',
  tahunSemester,
  kelasFilter = '',
  siswaList,
  monthlyPresensiList,
  semesterPresensiList = [],
  schoolName = 'SMP IT Hidayatul Mubtadi-ien',
  pengaturanHari = null,
}: PresensiExportParams): Promise<string> {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  const normalizedKelas =
    kelasFilter && kelasFilter !== 'Semua' ? String(kelasFilter).trim() : '';

  const scopedSiswa = normalizedKelas
    ? siswaList.filter((s) => String(s.kelas || '').trim() === normalizedKelas)
    : siswaList;

  const kelasGroups = normalizedKelas
    ? [normalizedKelas]
    : [...new Set(scopedSiswa.map((s) => String(s.kelas || '').trim()).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b, 'id')
      );

  if (mode === 'semester') {
    const isGanjil = String(semesterLabel || '').toLowerCase().includes('ganjil');
    const semMonths = isGanjil ? [7, 8, 9, 10, 11, 12] : [1, 2, 3, 4, 5, 6];
    const resolvedSemYear = tahunSemester || tahun;
    const dedupedSem = deduplicatePresensi(semesterPresensiList);

    if (normalizedKelas) {
      const memberNipds = new Set(scopedSiswa.map((m) => String(m.nipd || '').trim()));
      const kelasRecords = dedupedSem.filter((p) => memberNipds.has(p.nipd));

      const summarySheetName = sanitizeSheetName('Rekap Semester', usedNames);
      const monthSheets = semMonths.map((m) => {
        const sheetName = sanitizeSheetName(`${BULAN_TITLE[m - 1]} ${resolvedSemYear}`, usedNames);
        const ws = buildMonthlyClassSheet({
          kelasName: normalizedKelas,
          bulan1Based: m,
          tahun: resolvedSemYear,
          siswaList: scopedSiswa,
          dedupedRecords: kelasRecords,
          schoolName,
          pengaturanHari,
        });
        return { sheetName, ws };
      });

      const summaryWs = buildSemesterSummarySheet({
        kelasLabel: `Kelas ${normalizedKelas}`,
        semesterLabel,
        tahunAjaran,
        siswaList: scopedSiswa,
        dedupedRecords: kelasRecords,
        linkedMonthSheetNames: monthSheets.map((s) => s.sheetName),
        schoolName,
      });

      XLSX.utils.book_append_sheet(wb, summaryWs, summarySheetName);
      monthSheets.forEach(({ sheetName, ws }) => XLSX.utils.book_append_sheet(wb, ws, sheetName));
    } else {
      const summaryWs = buildSemesterSummarySheet({
        kelasLabel: 'Semua Kelas',
        semesterLabel,
        tahunAjaran,
        siswaList: scopedSiswa,
        dedupedRecords: dedupedSem,
        schoolName,
      });
      XLSX.utils.book_append_sheet(wb, summaryWs, sanitizeSheetName('Rekap Semester', usedNames));

      kelasGroups.forEach((kelasName) => {
        const members = scopedSiswa.filter((s) => String(s.kelas || '').trim() === kelasName);
        const memberNipds = new Set(members.map((m) => String(m.nipd || '').trim()));
        const kelasRecords = dedupedSem.filter((p) => memberNipds.has(p.nipd));
        const ws = buildSemesterClassBreakdownSheet({
          kelasName,
          semesterLabel,
          tahunAjaran,
          semesterMonths: semMonths,
          tahunSemester: resolvedSemYear,
          siswaList: members,
          dedupedRecords: kelasRecords,
          schoolName,
        });
        XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(`Kelas ${kelasName}`, usedNames));
      });
    }
  } else {
    const dedupedMonthly = deduplicatePresensi(monthlyPresensiList);
    const targetGroups = kelasGroups.length > 0 ? kelasGroups : [normalizedKelas || 'Semua Kelas'];
    targetGroups.forEach((kelasName) => {
      const members =
        kelasGroups.length > 0
          ? scopedSiswa.filter((s) => String(s.kelas || '').trim() === kelasName)
          : scopedSiswa;
      const memberNipds = new Set(members.map((m) => String(m.nipd || '').trim()));
      const kelasRecords = dedupedMonthly.filter((p) => memberNipds.has(p.nipd));

      const ws = buildMonthlyClassSheet({
        kelasName,
        bulan1Based,
        tahun,
        siswaList: members,
        dedupedRecords: kelasRecords,
        schoolName,
        pengaturanHari,
      });
      const sheetLabel = targetGroups.length === 1 ? 'Rekap Presensi' : `Kelas ${kelasName}`;
      XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(sheetLabel, usedNames));
    });
  }

  const namaBulan = BULAN_NAMA[bulan1Based - 1] || String(bulan1Based);
  const safeKelas = (normalizedKelas ? `Kelas_${normalizedKelas}` : 'Semua_Kelas').replace(
    /[^a-zA-Z0-9_-]+/g,
    '_'
  );
  const safePeriod =
    mode === 'semester'
      ? `Semester_${semesterLabel}_${String(tahunAjaran || tahun).replace(/[^0-9]+/g, '-')}`
      : `${namaBulan}_${tahun}`;
  const fileName = `REKAP_PRESENSI_${safeKelas}_${safePeriod}.xlsx`;

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const dir = FileSystem.cacheDirectory || FileSystem.documentDirectory || '';
  const fileUri = `${dir}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: `Bagikan ${fileName}`,
    });
  }

  return fileName;
}
