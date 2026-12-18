import React, { useState } from 'react';
import { PHOTO_SILHOUETTE_DATA_URI } from '../utils/sampulIdentitasHelper';

/**
 * Stylesheet presisi A4 Portrait (210mm x 297mm) untuk Sampul Rapor & Identitas Peserta Didik.
 * Ukuran & koordinat dikalibrasi 1:1 terhadap hasil scan resmi e-Rapor SMP Kemendikdasmen.
 */
export const buildSampulIdentitasPrintStyles = () => `
.si-doc-root,
.si-doc-root * {
  box-sizing: border-box;
  font-family: 'AmiriArabic', Tahoma, 'Segoe UI', Arial, Helvetica, sans-serif;
  color: #111111;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

.si-sheet {
  width: 210mm;
  height: 297mm;
  background: #ffffff;
  position: relative;
  overflow: hidden;
  margin: 0 auto;
}

.si-sheet-break {
  break-after: page;
  page-break-after: always;
}

/* ==================== HALAMAN 1: SAMPUL RAPOR ==================== */
.si-sampul {
  padding-top: 23.5mm;
  padding-left: 16mm;
  padding-right: 16mm;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.si-logo-tutwuri {
  width: 49mm;
  height: 49mm;
  object-fit: contain;
  display: block;
}

.si-title-jenjang {
  margin-top: 9.5mm;
  font-size: 18.5pt;
  font-weight: 700;
  line-height: 1.38;
  letter-spacing: 0.01em;
  color: #1a1a1a;
  text-transform: uppercase;
}

.si-title-short {
  margin-top: 1.5mm;
  font-size: 18.5pt;
  font-weight: 700;
  line-height: 1.3;
  color: #1a1a1a;
}

.si-logo-sekolah {
  margin-top: 14.5mm;
  width: 49mm;
  height: 49mm;
  object-fit: contain;
  display: block;
}

.si-field-label {
  margin-top: 14mm;
  font-size: 14pt;
  font-weight: 700;
  line-height: 1.2;
  color: #1a1a1a;
}

.si-field-label-nisn {
  margin-top: 12mm;
}

.si-field-box {
  margin-top: 3.2mm;
  width: 118mm;
  min-height: 10.2mm;
  border: 0.8pt solid #222222;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.6mm 4mm;
  font-size: 14pt;
  font-weight: 700;
  line-height: 1.2;
  color: #111111;
  text-align: center;
  word-break: break-word;
}

.si-field-box-nisn {
  min-height: 11.4mm;
}

.si-field-box-compact {
  font-size: 12pt;
}

.si-footer-kementerian {
  margin-top: 16mm;
  font-size: 16pt;
  font-weight: 700;
  line-height: 1.68;
  letter-spacing: 0.01em;
  color: #1a1a1a;
  text-transform: uppercase;
}

/* ==================== HALAMAN 2: IDENTITAS PESERTA DIDIK ==================== */
.si-identitas {
  padding-top: 25.5mm;
  padding-left: 22mm;
  padding-right: 18mm;
  padding-bottom: 18mm;
  position: relative;
}

.si-id-heading {
  text-align: center;
  font-size: 12.5pt;
  font-weight: 700;
  letter-spacing: 0.015em;
  color: #111111;
  margin: 0 0 11mm 0;
  text-transform: uppercase;
}

.si-id-table-wrap {
  min-height: 187mm;
}

.si-id-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 10.5pt;
  line-height: 1.32;
  color: #111111;
}

.si-id-table td {
  vertical-align: top;
  padding-top: 1.15mm;
  padding-bottom: 1.15mm;
  padding-left: 0;
  padding-right: 0;
}

.si-col-no {
  width: 10mm;
  text-align: left;
  white-space: nowrap;
}

.si-col-label {
  width: 54mm;
  text-align: left;
  padding-right: 2mm !important;
}

.si-col-sep {
  width: 5mm;
  text-align: left;
  white-space: nowrap;
}

.si-col-val {
  width: auto;
  text-align: left;
  word-break: break-word;
}

.si-row-tall td {
  padding-bottom: 7.2mm;
}

.si-bottom-area {
  position: relative;
  width: 100%;
  height: 46mm;
  margin-top: 1mm;
}

.si-photo-wrap {
  position: absolute;
  left: 45mm;
  top: 2mm;
  width: 30mm;
  height: 38mm;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #ffffff;
}

.si-photo-wrap-real {
  height: 40mm;
  border: 0.6pt solid #9ca3af;
}

.si-photo-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center top;
  display: block;
}

.si-photo-silhouette {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

.si-ttd-block {
  position: absolute;
  left: 93mm;
  top: 0;
  width: 77mm;
  text-align: left;
  font-size: 10.5pt;
  line-height: 1.38;
  color: #111111;
}

.si-ttd-space {
  height: 19.5mm;
}

.si-ttd-name {
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.si-ttd-nip {
  font-weight: 700;
  margin-top: 0.5mm;
}

@media print {
  @page {
    size: A4 portrait;
    margin: 0;
  }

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

  .si-sheet {
    width: 210mm !important;
    height: 297mm !important;
    margin: 0 !important;
    box-shadow: none !important;
  }
}
`;

function StudentPhotoBox({ fotoUrl, showFotoSiswa }) {
  const [imgFailed, setImgFailed] = useState(false);
  const useRealPhoto = Boolean(showFotoSiswa && fotoUrl && !imgFailed);

  return (
    <div className={`si-photo-wrap ${useRealPhoto ? 'si-photo-wrap-real' : ''}`}>
      {useRealPhoto ? (
        <img
          src={fotoUrl}
          alt="Pas Foto Siswa"
          className="si-photo-img"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <img
          src={PHOTO_SILHOUETTE_DATA_URI}
          alt="Pas Foto 3x4"
          className="si-photo-silhouette"
        />
      )}
    </div>
  );
}

function SampulSheet({ item, addBreakAfter }) {
  const namaUpper = String(item?.nama_lengkap || '').trim();
  const isLongName = namaUpper.length > 29;
  const tutWuriUrl = '/icons/tut-wuri-handayani.png';
  const tutWuriFallbackUrl =
    'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQiJpMIL_nin8TWVbh5GjPpdWalF0-wUzN4upPDUY-Eyg&s';
  const schoolLogoUrl = item?.logo_sekolah_url || '/icons/smpithm-logo-512.png';

  return (
    <div className={`si-sheet si-sampul ${addBreakAfter ? 'si-sheet-break' : ''}`}>
      <img
        src={tutWuriUrl}
        alt="Tut Wuri Handayani"
        className="si-logo-tutwuri"
        onError={(e) => {
          if (e.currentTarget.src !== tutWuriFallbackUrl) {
            e.currentTarget.src = tutWuriFallbackUrl;
          }
        }}
      />

      <div className="si-title-jenjang">
        <div>{item?.jenjang?.title || 'SEKOLAH MENENGAH PERTAMA'}</div>
        <div className="si-title-short">{item?.jenjang?.short || '( SMP )'}</div>
      </div>

      <img
        src={schoolLogoUrl}
        alt="Logo Sekolah"
        className="si-logo-sekolah"
        onError={(e) => {
          if (!e.currentTarget.src.includes('/icons/smpithm-logo-512.png')) {
            e.currentTarget.src = '/icons/smpithm-logo-512.png';
          }
        }}
      />

      <div className="si-field-label">Nama Peserta Didik</div>
      <div className={`si-field-box ${isLongName ? 'si-field-box-compact' : ''}`}>
        {namaUpper || '\u00A0'}
      </div>

      <div className="si-field-label si-field-label-nisn">NISN / NIS</div>
      <div className="si-field-box si-field-box-nisn">
        {item?.nisn_nis || '\u00A0'}
      </div>

      <div className="si-footer-kementerian">
        <div>KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH</div>
        <div>REPUBLIK INDONESIA</div>
      </div>
    </div>
  );
}

function IdentitasSheet({ item, showFotoSiswa, addBreakAfter }) {
  const alamatWaliHasContent = Boolean(String(item?.alamat_wali || '').trim());

  const rows = [
    { no: '1.', label: 'Nama Lengkap Peserta Didik', sep: ':', val: item?.nama_lengkap },
    { no: '2.', label: 'Nomor Induk/NISN', sep: ':', val: item?.nomor_induk_nisn },
    { no: '3.', label: 'Tempat ,Tanggal Lahir', sep: ':', val: item?.ttl },
    { no: '4.', label: 'Jenis Kelamin', sep: ':', val: item?.jenis_kelamin },
    { no: '5.', label: 'Agama', sep: ':', val: item?.agama },
    { no: '6.', label: 'Status dalam Keluarga', sep: ':', val: item?.status_keluarga },
    { no: '7.', label: 'Anak ke', sep: ':', val: item?.anak_ke },
    { no: '8.', label: 'Alamat Peserta Didik', sep: ':', val: item?.alamat_siswa },
    { no: '9.', label: 'Nomor Telepon Rumah', sep: ':', val: item?.telp_siswa },
    { no: '10.', label: 'Sekolah Asal', sep: ':', val: item?.sekolah_asal },
    { no: '11.', label: 'Diterima di sekolah ini', sep: ':', val: '' },
    { no: '', label: 'Di kelas', sep: ':', val: item?.di_kelas },
    { no: '', label: 'Pada tanggal', sep: ':', val: item?.tanggal_diterima },
    { no: '12.', label: 'Nama Orang Tua', sep: '', val: '' },
    { no: '', label: 'a. Ayah', sep: ':', val: item?.nama_ayah },
    { no: '', label: 'b. Ibu', sep: ':', val: item?.nama_ibu },
    { no: '13.', label: 'Alamat Orang Tua', sep: ':', val: item?.alamat_ortu },
    { no: '', label: 'Nomor Telepon Rumah', sep: ':', val: item?.telp_ortu },
    { no: '14.', label: 'Pekerjaan Orang Tua :', sep: '', val: '' },
    { no: '', label: 'a. Ayah', sep: ':', val: item?.pekerjaan_ayah },
    { no: '', label: 'b. Ibu', sep: ':', val: item?.pekerjaan_ibu },
    { no: '15.', label: 'Nama Wali Siswa', sep: ':', val: item?.nama_wali },
    {
      no: '16.',
      label: 'Alamat Wali Peserta Didik',
      sep: ':',
      val: item?.alamat_wali,
      tall: !alamatWaliHasContent,
    },
    { no: '', label: 'Nomor Telepon Rumah', sep: ':', val: item?.telp_wali },
    { no: '17.', label: 'Pekerjaan Wali Peserta Didik', sep: ':', val: item?.pekerjaan_wali },
  ];

  const ttdTanggalLine = [item?.lokasi_ttd || 'Compreng', item?.tanggal_ttd]
    .filter(Boolean)
    .join(', ');

  return (
    <div className={`si-sheet si-identitas ${addBreakAfter ? 'si-sheet-break' : ''}`}>
      <h1 className="si-id-heading">IDENTITAS PESERTA DIDIK</h1>

      <div className="si-id-table-wrap">
        <table className="si-id-table">
          <tbody>
            {rows.map((r, idx) => (
              <tr key={idx} className={r.tall ? 'si-row-tall' : undefined}>
                <td className="si-col-no">{r.no}</td>
                <td className="si-col-label">{r.label}</td>
                <td className="si-col-sep">{r.sep}</td>
                <td className="si-col-val">{r.val || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="si-bottom-area">
        <StudentPhotoBox
          fotoUrl={item?.fotoUrl}
          showFotoSiswa={showFotoSiswa}
        />

        <div className="si-ttd-block">
          <div>{ttdTanggalLine}</div>
          <div>Kepala Sekolah</div>
          <div className="si-ttd-space" />
          <div className="si-ttd-name">{item?.kepala_sekolah || '\u00A0'}</div>
          <div className="si-ttd-nip">
            NIP.{item?.nip_kepsek ? ` ${item.nip_kepsek}` : ''}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Komponen cetak & preview Sampul Rapor dan/atau Identitas Peserta Didik.
 * @param {object} props
 * @param {Array} props.items - Array hasil `buildIdentitasData(...)`
 * @param {'both'|'sampul'|'identitas'} props.printScope
 * @param {boolean} props.showFotoSiswa
 */
export default function SampulIdentitasPrintView({
  items = [],
  printScope = 'both',
  showFotoSiswa = true,
}) {
  const showSampul = printScope === 'both' || printScope === 'sampul';
  const showIdentitas = printScope === 'both' || printScope === 'identitas';

  return (
    <div className="si-doc-root">
      {items.map((item, idx) => {
        const isLastStudent = idx === items.length - 1;
        return (
          <React.Fragment key={item?.siswaId || item?.nipd || idx}>
            {showSampul && (
              <SampulSheet
                item={item}
                addBreakAfter={showIdentitas || !isLastStudent}
              />
            )}
            {showIdentitas && (
              <IdentitasSheet
                item={item}
                showFotoSiswa={showFotoSiswa}
                addBreakAfter={!isLastStudent}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
