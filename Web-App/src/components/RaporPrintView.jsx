import React from 'react';
import { isScoreBelowKkm, resolveMapelKkm } from '../utils/nilaiHelper';

const escapeCssString = (val) =>
  String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ')
    .trim();

export const buildRaporPrintStyles = (printDataList = []) => {
  const studentRules = (printDataList || [])
    .map((item, idx) => {
      const pageName = `rapor_student_${idx}`;
      const counterName = `rapor_page_${idx}`;
      const kelasNama = item?.kelas?.nama_kelas || '-';
      const siswaNama = String(item?.siswa?.nama || '').toUpperCase();
      const siswaNipd = item?.siswa?.nipd || '-';
      const footerLeft = escapeCssString(`${kelasNama} | ${siswaNama} | ${siswaNipd}`);

      return `
  @page ${pageName} {
    size: A4 portrait;
    margin: 15mm 15mm 24mm 15mm;
    counter-increment: ${counterName};
    @top-left { content: ""; }
    @top-center { content: ""; }
    @top-right { content: ""; }
    @bottom-left {
      content: "${footerLeft}";
      font-family: 'AmiriArabic', Arial, Helvetica, sans-serif;
      font-size: 9pt;
      color: #000000;
      border-top: 1.5px solid #000000;
      vertical-align: top;
      padding-top: 4pt;
      margin-top: 4mm;
      margin-bottom: 10mm;
      white-space: nowrap;
    }
    @bottom-center {
      content: "";
      border-top: 1.5px solid #000000;
      vertical-align: top;
      padding-top: 4pt;
      margin-top: 4mm;
      margin-bottom: 10mm;
    }
    @bottom-right {
      content: "Halaman : " counter(${counterName});
      font-family: 'AmiriArabic', Arial, Helvetica, sans-serif;
      font-size: 9pt;
      color: #000000;
      border-top: 1.5px solid #000000;
      vertical-align: top;
      padding-top: 4pt;
      margin-top: 4mm;
      margin-bottom: 10mm;
      white-space: nowrap;
    }
  }
  .rapor-student-sheet-${idx} {
    page: ${pageName};
  }`;
    })
    .join('\n');

  return `
@media print {
  html,
  body,
  #root,
  #root > div,
  #root > div > div,
  main {
    display: block !important;
    height: auto !important;
    min-height: 0 !important;
    overflow: visible !important;
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
  }

  .rapor-print-container,
  .rapor-print-container * {
    font-family: 'AmiriArabic', Arial, Helvetica, sans-serif !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  .rapor-cell-below-kkm {
    background-color: #fee2e2 !important;
    color: #b91c1c !important;
    font-weight: 700 !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  .rapor-print-section-break {
    break-before: page;
    page-break-before: always;
  }

  .rapor-print-container table {
    border-collapse: collapse;
  }

  .rapor-print-container thead {
    display: table-header-group;
  }

  .rapor-print-container tr,
  .rapor-print-avoid-break {
    break-inside: avoid;
    page-break-inside: avoid;
  }
${studentRules}
}
`;
};

const renderCapaianParagraphs = (m) => {
  const parts = [];
  if (m?.capaian_kompetensi_parts) {
    if (m.capaian_kompetensi_parts.optimal) parts.push(m.capaian_kompetensi_parts.optimal);
    if (m.capaian_kompetensi_parts.peningkatan) parts.push(m.capaian_kompetensi_parts.peningkatan);
  } else if (m?.capaian_kompetensi) {
    String(m.capaian_kompetensi)
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s) => parts.push(s));
  }

  if (parts.length === 0) return '-';

  return (
    <div className="space-y-1.5">
      {parts.map((paragraph, pIdx) => (
        <p key={pIdx} className="m-0 indent-0 leading-snug" style={{ textIndent: 0 }}>
          {paragraph}
        </p>
      ))}
    </div>
  );
};

const RaporPrintView = ({
  data,
  studentIndex = 0,
  includeHarianPsts = true,
  selectedSections = null,
}) => {
  if (!data) return null;

  const showHarianPsts = selectedSections ? Boolean(selectedSections.harianPsts) : Boolean(includeHarianPsts);
  const showHasilBelajar = selectedSections ? Boolean(selectedSections.hasilBelajar) : true;
  const showPelengkapTtd = selectedSections ? Boolean(selectedSections.pelengkapTtd) : true;

  if (!showHarianPsts && !showHasilBelajar && !showPelengkapTtd) return null;

  const {
    siswa, lembaga, kelas, waliKelas, kepalaSekolah,
    tahunAjaran, semester, mapelGroups, mapelWajib, mapelPilihan,
    ekskul, kokurikuler, presensi, catatanWali
  } = data;

  const resolvedMapelGroups =
    Array.isArray(mapelGroups) && mapelGroups.length > 0
      ? mapelGroups
      : [
          ...(mapelWajib?.length ? [{ kelompok: 'Mata Pelajaran Wajib', items: mapelWajib }] : []),
          ...(mapelPilihan?.length ? [{ kelompok: 'Mata Pelajaran Pilihan / Muatan Lokal', items: mapelPilihan }] : []),
        ];

  const formatScoreCell = (val) => (val !== null && val !== undefined && val !== '' ? val : '-');

  const getScoreCellClass = (val, kkm, extraClass = '') => {
    const below = isScoreBelowKkm(val, kkm);
    return `border border-black px-2 py-1 text-center align-top ${extraClass} ${
      below ? 'bg-red-100 text-red-700 font-bold rapor-cell-below-kkm' : ''
    }`.trim();
  };

  const renderIdentitasSiswa = () => (
    <div className="mb-4">
      <table className="w-full text-sm">
        <tbody>
          <tr>
            <td className="w-32 py-0.5">Nama Murid</td>
            <td className="w-4 py-0.5">:</td>
            <td className="py-0.5 uppercase font-semibold">{siswa?.nama}</td>

            <td className="w-32 py-0.5 pl-4">Kelas</td>
            <td className="w-4 py-0.5">:</td>
            <td className="py-0.5">{kelas?.nama_kelas || '-'}</td>
          </tr>
          <tr>
            <td className="py-0.5">NIS/NISN</td>
            <td className="py-0.5">:</td>
            <td className="py-0.5">{siswa?.nipd} / {siswa?.nisn}</td>

            <td className="py-0.5 pl-4">Fase</td>
            <td className="py-0.5">:</td>
            <td className="py-0.5">D</td>
          </tr>
          <tr>
            <td className="py-0.5">Sekolah</td>
            <td className="py-0.5">:</td>
            <td className="py-0.5">{lembaga?.nama_lembaga}</td>

            <td className="py-0.5 pl-4">Semester</td>
            <td className="py-0.5">:</td>
            <td className="py-0.5">{semester === 'Ganjil' ? '1 (Ganjil)' : '2 (Genap)'}</td>
          </tr>
          <tr>
            <td className="py-0.5 align-top">Alamat</td>
            <td className="py-0.5 align-top">:</td>
            <td className="py-0.5 capitalize">{lembaga?.alamat}</td>

            <td className="py-0.5 pl-4 align-top">Tahun Ajaran</td>
            <td className="py-0.5 align-top">:</td>
            <td className="py-0.5 align-top">{tahunAjaran}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  // Render baris tabel Halaman 1: Nilai Harian 1-4 & PSTS
  const renderHarianRow = (m, index) => {
    const kkm = m.kkm ?? resolveMapelKkm(m);
    return (
      <tr key={`harian-${m.id ?? index}`}>
        <td className="border border-black px-2 py-1 text-center align-top">{index + 1}</td>
        <td className="border border-black px-2 py-1 align-top">{m.nama_mapel}</td>
        <td className={getScoreCellClass(m.nilai_harian_1, kkm)}>{formatScoreCell(m.nilai_harian_1)}</td>
        <td className={getScoreCellClass(m.nilai_harian_2, kkm)}>{formatScoreCell(m.nilai_harian_2)}</td>
        <td className={getScoreCellClass(m.nilai_harian_3, kkm)}>{formatScoreCell(m.nilai_harian_3)}</td>
        <td className={getScoreCellClass(m.nilai_harian_4, kkm)}>{formatScoreCell(m.nilai_harian_4)}</td>
        <td className={getScoreCellClass(m.nilai_psts, kkm, 'font-semibold')}>
          {formatScoreCell(m.nilai_psts)}
        </td>
      </tr>
    );
  };

  // Render baris tabel Halaman 2: Nilai Akhir & Capaian Kompetensi
  const renderMapelRow = (m, index) => {
    const kkm = m.kkm ?? resolveMapelKkm(m);
    return (
      <tr key={`akhir-${m.id ?? index}`}>
        <td className="border border-black px-2 py-1 text-center align-top">{index + 1}</td>
        <td className="border border-black px-2 py-1 align-top">{m.nama_mapel}</td>
        <td className={getScoreCellClass(m.nilai_akhir, kkm, 'font-semibold')}>
          {formatScoreCell(m.nilai_akhir)}
        </td>
        <td className="border border-black px-2 py-1 align-top text-justify text-sm">
          {renderCapaianParagraphs(m)}
        </td>
      </tr>
    );
  };

  const today = new Date();
  const dateString = today.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const lokasi = lembaga?.alamat?.split('Kec.')[0]?.split('Desa ')[1]?.trim() || 'Subang';

  return (
    <div
      className={`w-full bg-white rapor-print-container text-black rapor-student-sheet-${studentIndex}`}
      style={{ fontFamily: "'AmiriArabic', Arial, Helvetica, sans-serif", fontSize: '10.5pt' }}
    >
      {/* Bagian 1: Nilai Harian 1-4 & PSTS (opsional sesuai ceklis) */}
      {showHarianPsts && (
        <div className="print-page">
          {renderIdentitasSiswa()}

          <h2 className="text-center font-bold text-lg mb-4 mt-6">LAPORAN NILAI HARIAN DAN PSTS</h2>

          <table className="w-full border-collapse border border-black text-sm mb-4">
            <thead>
              <tr className="bg-gray-100 font-bold">
                <th rowSpan={2} className="border border-black py-1.5 w-10 text-center align-middle">No</th>
                <th rowSpan={2} className="border border-black py-1.5 text-center align-middle">Mata Pelajaran</th>
                <th colSpan={4} className="border border-black py-1.5 text-center">Nilai Harian</th>
                <th rowSpan={2} className="border border-black py-1.5 w-16 text-center align-middle">PSTS</th>
              </tr>
              <tr className="bg-gray-100 font-bold">
                <th className="border border-black py-1 w-14 text-center">1</th>
                <th className="border border-black py-1 w-14 text-center">2</th>
                <th className="border border-black py-1 w-14 text-center">3</th>
                <th className="border border-black py-1 w-14 text-center">4</th>
              </tr>
            </thead>
            <tbody>
              {resolvedMapelGroups.length > 0 ? (
                resolvedMapelGroups.map((group, gIdx) => (
                  <React.Fragment key={`h-grp-${group.kelompok}-${gIdx}`}>
                    <tr>
                      <td colSpan={7} className="border border-black px-2 py-1 font-bold bg-gray-50">
                        {group.kelompok}
                      </td>
                    </tr>
                    {group.items?.length > 0 ? (
                      group.items.map((m, i) => renderHarianRow(m, i))
                    ) : (
                      <tr>
                        <td colSpan={7} className="border border-black px-2 py-1 text-center italic">
                          Tidak ada data
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="border border-black px-2 py-1 text-center italic">
                    Tidak ada data
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Bagian 2: Laporan Hasil Belajar (opsional sesuai ceklis) */}
      {showHasilBelajar && (
        <div className={`print-page ${showHarianPsts ? 'rapor-print-section-break' : ''}`.trim()}>
          {renderIdentitasSiswa()}

          <h2 className="text-center font-bold text-lg mb-4 mt-6">LAPORAN HASIL BELAJAR</h2>

          <table className="w-full border-collapse border border-black text-sm mb-4">
            <thead>
              <tr className="bg-gray-100 font-bold">
                <th className="border border-black py-2 w-10 text-center">No</th>
                <th className="border border-black py-2 w-48 text-center">Mata Pelajaran</th>
                <th className="border border-black py-2 w-20 text-center">Nilai Akhir</th>
                <th className="border border-black py-2 text-center">Capaian Kompetensi</th>
              </tr>
            </thead>
            <tbody>
              {resolvedMapelGroups.length > 0 ? (
                resolvedMapelGroups.map((group, gIdx) => (
                  <React.Fragment key={`grp-${group.kelompok}-${gIdx}`}>
                    <tr>
                      <td colSpan={4} className="border border-black px-2 py-1 font-bold bg-gray-50">
                        {group.kelompok}
                      </td>
                    </tr>
                    {group.items?.length > 0 ? (
                      group.items.map((m, i) => renderMapelRow(m, i))
                    ) : (
                      <tr>
                        <td colSpan={4} className="border border-black px-2 py-1 text-center italic">
                          Tidak ada data
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="border border-black px-2 py-1 text-center italic">
                    Tidak ada data
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Bagian 3: Kokurikuler, Ekskul, Absensi, Catatan, TTD (opsional sesuai ceklis) */}
      {showPelengkapTtd && (
        <div className={`print-page ${(showHarianPsts || showHasilBelajar) ? 'rapor-print-section-break' : ''} pt-2`.trim()}>
        {/* KOKURIKULER */}
        <table className="w-full border-collapse border border-black text-sm mb-6">
          <thead>
            <tr className="bg-gray-100 font-bold">
              <th className="border border-black py-2 text-center">Kokurikuler</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black px-4 py-4 min-h-[60px] align-top">
                {kokurikuler?.length > 0 ? (
                  <ul className="list-disc pl-5">
                    {kokurikuler.map((k, i) => (
                      <li key={i} className="mb-1">{k.nama_kegiatan}</li>
                    ))}
                  </ul>
                ) : (
                  <span className="italic text-gray-500">Tidak ada catatan kegiatan kokurikuler.</span>
                )}
              </td>
            </tr>
          </tbody>
        </table>

        {/* EKSTRAKURIKULER */}
        <table className="w-full border-collapse border border-black text-sm mb-6">
          <thead>
            <tr className="bg-gray-100 font-bold">
              <th className="border border-black py-2 w-10 text-center">No</th>
              <th className="border border-black py-2 w-48 text-center">Ekstrakurikuler</th>
              <th className="border border-black py-2 text-center">Keterangan</th>
            </tr>
          </thead>
          <tbody>
            {ekskul?.length > 0 ? (
              ekskul.map((e, i) => (
                <tr key={i}>
                  <td className="border border-black px-2 py-1 text-center">{i + 1}</td>
                  <td className="border border-black px-2 py-1">{e.nama_ekskul}</td>
                  <td className="border border-black px-2 py-1">{e.keterangan || 'Baik'}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="border border-black px-2 py-1 text-center">1</td>
                <td className="border border-black px-2 py-1">-</td>
                <td className="border border-black px-2 py-1">-</td>
              </tr>
            )}
          </tbody>
        </table>

        <div className="flex gap-4 mb-6 rapor-print-avoid-break">
          {/* KETIDAKHADIRAN */}
          <div className="w-1/3">
            <table className="w-full border-collapse border border-black text-sm">
              <thead>
                <tr className="bg-gray-100 font-bold">
                  <th colSpan={3} className="border border-black py-2 text-center">Ketidakhadiran</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-black px-2 py-1">Sakit</td>
                  <td className="border border-black px-2 py-1 text-center w-6">:</td>
                  <td className="border border-black px-2 py-1 text-right">{presensi?.sakit || 0} hari</td>
                </tr>
                <tr>
                  <td className="border border-black px-2 py-1">Izin</td>
                  <td className="border border-black px-2 py-1 text-center">:</td>
                  <td className="border border-black px-2 py-1 text-right">{presensi?.izin || 0} hari</td>
                </tr>
                <tr>
                  <td className="border border-black px-2 py-1">Tanpa Keterangan</td>
                  <td className="border border-black px-2 py-1 text-center">:</td>
                  <td className="border border-black px-2 py-1 text-right">{presensi?.alpha || 0} hari</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* CATATAN WALI KELAS */}
          <div className="w-2/3">
            <table className="w-full border-collapse border border-black text-sm h-full">
              <thead>
                <tr className="bg-gray-100 font-bold">
                  <th className="border border-black py-2 text-center">Catatan Wali Kelas</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-black px-3 py-2 align-top h-[76px]">
                    {catatanWali?.catatan || ''}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* KENAIKAN KELAS (HANYA GENAP) */}
        {semester === 'Genap' && (
          <div className="border border-black p-3 mb-6 text-center font-bold text-sm rapor-print-avoid-break">
            Keterangan Kenaikan Kelas : {catatanWali?.kenaikan_kelas || '...........................................'}
          </div>
        )}

        {/* TANGGAPAN ORTU */}
        <table className="w-full border-collapse border border-black text-sm mb-8 rapor-print-avoid-break">
          <thead>
            <tr className="bg-gray-100 font-bold">
              <th className="border border-black py-2 text-center">Tanggapan Orang Tua/Wali Murid</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black px-2 py-1 h-[80px]"></td>
            </tr>
          </tbody>
        </table>

        {/* TANDA TANGAN */}
        <div className="rapor-print-avoid-break text-sm">
          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <td className="w-1/2 text-center align-top px-4">
                  <div className="inline-block min-w-[210px]">
                    <p className="m-0 leading-snug">&nbsp;</p>
                    <p className="m-0 leading-snug">Orang Tua Murid</p>
                    <div className="h-20" />
                    <p className="m-0 border-b border-black pb-0.5 min-h-[22px]">&nbsp;</p>
                  </div>
                </td>
                <td className="w-1/2 text-center align-top px-4">
                  <div className="inline-block min-w-[210px]">
                    <p className="m-0 leading-snug whitespace-nowrap">
                      {lokasi}, {dateString}
                    </p>
                    <p className="m-0 leading-snug">Wali Kelas</p>
                    <div className="h-20" />
                    <p className="m-0 border-b border-black pb-0.5 min-h-[22px] font-bold">
                      {waliKelas?.nama || '\u00A0'}
                    </p>
                  </div>
                </td>
              </tr>
              <tr>
                <td colSpan={2} className="text-center align-top pt-8">
                  <div className="inline-block min-w-[230px]">
                    <p className="m-0 leading-snug">Mengetahui,</p>
                    <p className="m-0 leading-snug">Kepala Sekolah</p>
                    <div className="h-20" />
                    <p className="m-0 font-bold underline underline-offset-2 leading-snug">
                      {kepalaSekolah?.nama || lembaga?.kepala_sekolah || '\u00A0'}
                    </p>
                    <p className="m-0 mt-0.5 leading-snug">
                      NIP. {kepalaSekolah?.nip || lembaga?.nip_kepsek || '-'}
                    </p>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
};

export default RaporPrintView;
