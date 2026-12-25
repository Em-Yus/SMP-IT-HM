import XLSX from 'xlsx-js-style';

const BORDER_THIN = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
};

const BORDER_HEADER = {
  top: { style: 'thin', color: { rgb: '14195C' } },
  bottom: { style: 'medium', color: { rgb: '14195C' } },
  left: { style: 'thin', color: { rgb: '3740A1' } },
  right: { style: 'thin', color: { rgb: '3740A1' } },
};

function getStatusStyle(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'hadir') return { fill: 'ECFDF5', text: '047857' };
  if (s === 'sakit') return { fill: 'FFFBEB', text: '92400E' };
  if (s === 'izin') return { fill: 'ECEEFF', text: '1E257F' };
  if (s === 'alpa' || s === 'alpha') return { fill: 'FEF2F2', text: 'B91C1C' };
  return { fill: 'F8FAFC', text: '64748B' };
}

function formatTanggalIndo(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Ekspor Rekap Operator Presensi Guru & Pegawai ke Excel (.xlsx) terformat rapi.
 */
export function exportPresensiGuruExcel({
  tanggal,
  pegawaiList = [],
  presensiMap = {},
  stats = {},
  schoolName = 'SMP IT HIDAYATUL MUBTADI-IEN',
}) {
  const wb = XLSX.utils.book_new();
  const rows = [];

  // Baris 1-3: Kop Judul & Ringkasan
  rows.push([`REKAP PRESENSI KEHADIRAN GURU & PEGAWAI — ${String(schoolName).toUpperCase()}`]);
  rows.push([`Tanggal: ${formatTanggalIndo(tanggal)}`]);
  rows.push([
    `Ringkasan: Hadir ${stats.hadir || 0} | Sakit ${stats.sakit || 0} | Izin ${stats.izin || 0} | Alpa ${stats.alpa || 0} | Belum Absen ${stats.belum || 0} (Total ${pegawaiList.length} Pegawai)`,
  ]);
  rows.push([]);

  // Baris 5: Header Tabel
  const headers = [
    'No',
    'Nama Guru / Pegawai',
    'Status',
    'Jam Datang',
    'Jam Pulang',
    'Honor Hadir (Rp)',
    'Keterangan',
  ];
  rows.push(headers);

  let totalHonor = 0;

  // Baris Data
  pegawaiList.forEach((peg, idx) => {
    const p = presensiMap[peg.id];
    const status = p?.status || 'Belum Absen';
    const rawDatang = p?.waktu_datang || p?.jam_datang;
    const rawPulang = p?.waktu_pulang || p?.jam_pulang;
    const jamDatang = rawDatang ? String(rawDatang).slice(0, 5) : '-';
    const jamPulang = rawPulang ? String(rawPulang).slice(0, 5) : '-';
    const honorNum = Number(p?.honor_kehadiran ?? p?.nominal_honor_hadir ?? 0);
    totalHonor += honorNum;
    const ket = p?.alasan || p?.keterangan || '-';

    rows.push([idx + 1, peg.nama || '-', status, jamDatang, jamPulang, honorNum, ket]);
  });

  // Baris Total
  rows.push(['', 'TOTAL HONOR KEHADIRAN', '', '', '', totalHonor, '']);

  const ws = XLSX.utils.aoa_to_sheet(rows);

  // Merge kop & total
  const lastRowIdx = rows.length - 1;
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 6 } },
    { s: { r: lastRowIdx, c: 0 }, e: { r: lastRowIdx, c: 4 } },
  ];

  // Styling Kop
  if (ws['A1']) {
    ws['A1'].s = {
      font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: '1E257F' } },
      alignment: { horizontal: 'left', vertical: 'center' },
    };
  }
  if (ws['A2']) {
    ws['A2'].s = {
      font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '334155' } },
      alignment: { horizontal: 'left', vertical: 'center' },
    };
  }
  if (ws['A3']) {
    ws['A3'].s = {
      font: { name: 'Calibri', sz: 10, italic: true, color: { rgb: '475569' } },
      alignment: { horizontal: 'left', vertical: 'center' },
    };
  }

  // Styling Header Tabel (baris index 4)
  for (let c = 0; c < headers.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: 4, c });
    if (!ws[addr]) continue;
    ws[addr].s = {
      font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: '1E257F' } },
      border: BORDER_HEADER,
      alignment: {
        horizontal: c === 1 || c === 6 ? 'left' : c === 5 ? 'right' : 'center',
        vertical: 'center',
        wrapText: true,
      },
    };
  }

  // Styling Data Rows (mulai index 5 s.d. lastRowIdx - 1)
  for (let r = 5; r < lastRowIdx; r++) {
    const isEven = (r - 5) % 2 === 1;
    const baseFill = isEven ? 'F8FAFC' : 'FFFFFF';
    const statusVal = rows[r][2];
    const statusTheme = getStatusStyle(statusVal);

    for (let c = 0; c < headers.length; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (!ws[addr]) continue;

      const isStatusCol = c === 2;
      const isHonorCol = c === 5;
      ws[addr].s = {
        font: {
          name: 'Calibri',
          sz: 10,
          bold: isStatusCol || isHonorCol || c === 1,
          color: { rgb: isStatusCol ? statusTheme.text : isHonorCol ? '047857' : '1E293B' },
        },
        fill: { fgColor: { rgb: isStatusCol ? statusTheme.fill : baseFill } },
        border: BORDER_THIN,
        alignment: {
          horizontal: c === 1 || c === 6 ? 'left' : isHonorCol ? 'right' : 'center',
          vertical: 'center',
          wrapText: c === 6,
        },
        ...(isHonorCol ? { numFmt: '"Rp "#,##0' } : {}),
      };
    }
  }

  // Styling Baris Total
  for (let c = 0; c < headers.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: lastRowIdx, c });
    if (!ws[addr]) ws[addr] = { v: '', t: 's' };
    ws[addr].s = {
      font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '1E257F' } },
      fill: { fgColor: { rgb: 'ECEEFF' } },
      border: BORDER_THIN,
      alignment: {
        horizontal: c === 5 ? 'right' : 'center',
        vertical: 'center',
      },
      ...(c === 5 ? { numFmt: '"Rp "#,##0' } : {}),
    };
  }

  // Lebar kolom & tinggi baris
  ws['!cols'] = [
    { wch: 6 },
    { wch: 34 },
    { wch: 15 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 30 },
  ];
  ws['!rows'] = [
    { hpt: 24 },
    { hpt: 18 },
    { hpt: 18 },
    { hpt: 8 },
    { hpt: 26 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Presensi Guru');
  const safeDate = String(tanggal || 'rekap').replace(/[^0-9-]/g, '');
  XLSX.writeFile(wb, `Rekap_Presensi_Guru_${safeDate}.xlsx`);
}

/**
 * Ekspor Rekap Operator Presensi Guru Bulanan / Per Semester ke Excel (.xlsx) terformat rapi.
 */
export function exportPresensiGuruPeriodeExcel({
  periodeLabel,
  fileSuffix,
  pegawaiList = [],
  summaryMap = {},
  schoolName = 'SMP IT HIDAYATUL MUBTADI-IEN',
}) {
  const wb = XLSX.utils.book_new();
  const rows = [];

  rows.push([`REKAP PRESENSI GURU & PEGAWAI — ${String(schoolName).toUpperCase()}`]);
  rows.push([`Periode: ${periodeLabel}`]);
  rows.push([`Total Pegawai: ${pegawaiList.length} orang`]);
  rows.push([]);

  const headers = [
    'No',
    'Nama Guru / Pegawai',
    'Hadir',
    'Sakit',
    'Izin',
    'Alpa',
    'Total Honor Hadir (Rp)',
  ];
  rows.push(headers);

  let sumH = 0;
  let sumS = 0;
  let sumI = 0;
  let sumA = 0;
  let sumHonor = 0;

  pegawaiList.forEach((peg, idx) => {
    const agg = summaryMap[peg.id] || { hadir: 0, sakit: 0, izin: 0, alpa: 0, totalHonor: 0 };
    sumH += agg.hadir;
    sumS += agg.sakit;
    sumI += agg.izin;
    sumA += agg.alpa;
    sumHonor += agg.totalHonor;
    rows.push([idx + 1, peg.nama || '-', agg.hadir, agg.sakit, agg.izin, agg.alpa, agg.totalHonor]);
  });

  rows.push(['', 'TOTAL KESELURUHAN', sumH, sumS, sumI, sumA, sumHonor]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  const lastRowIdx = rows.length - 1;
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 6 } },
    { s: { r: lastRowIdx, c: 0 }, e: { r: lastRowIdx, c: 1 } },
  ];

  if (ws['A1']) ws['A1'].s = { font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: '1E257F' } } };
  if (ws['A2']) ws['A2'].s = { font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '334155' } } };
  if (ws['A3']) ws['A3'].s = { font: { name: 'Calibri', sz: 10, italic: true, color: { rgb: '475569' } } };

  for (let c = 0; c < headers.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: 4, c });
    if (!ws[addr]) continue;
    ws[addr].s = {
      font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: '1E257F' } },
      border: BORDER_HEADER,
      alignment: { horizontal: c === 1 ? 'left' : c === 6 ? 'right' : 'center', vertical: 'center' },
    };
  }

  for (let r = 5; r < lastRowIdx; r++) {
    const baseFill = (r - 5) % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    for (let c = 0; c < headers.length; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (!ws[addr]) continue;
      const isHonor = c === 6;
      ws[addr].s = {
        font: {
          name: 'Calibri',
          sz: 10,
          bold: c === 1 || isHonor,
          color: { rgb: isHonor ? '047857' : c === 2 ? '047857' : c === 5 ? 'B91C1C' : '1E293B' },
        },
        fill: { fgColor: { rgb: baseFill } },
        border: BORDER_THIN,
        alignment: { horizontal: c === 1 ? 'left' : isHonor ? 'right' : 'center', vertical: 'center' },
        ...(isHonor ? { numFmt: '"Rp "#,##0' } : {}),
      };
    }
  }

  for (let c = 0; c < headers.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: lastRowIdx, c });
    if (!ws[addr]) ws[addr] = { v: '', t: 's' };
    ws[addr].s = {
      font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '1E257F' } },
      fill: { fgColor: { rgb: 'ECEEFF' } },
      border: BORDER_THIN,
      alignment: { horizontal: c === 6 ? 'right' : 'center', vertical: 'center' },
      ...(c === 6 ? { numFmt: '"Rp "#,##0' } : {}),
    };
  }

  ws['!cols'] = [
    { wch: 6 },
    { wch: 36 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 22 },
  ];
  ws['!rows'] = [{ hpt: 24 }, { hpt: 18 }, { hpt: 18 }, { hpt: 8 }, { hpt: 26 }];

  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Presensi Guru');
  const safeSuffix = String(fileSuffix || 'periode').replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `Rekap_Presensi_Guru_${safeSuffix}.xlsx`);
}
