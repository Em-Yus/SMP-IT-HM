import AsyncStorage from '@react-native-async-storage/async-storage';
import { TUT_WURI_DATA_URI } from './tutWuriAsset';

export type SampulPrintScope = 'both' | 'sampul' | 'identitas';

const STORAGE_KEY = 'smpithm_rapor_identitas_overrides_v1';
const FALLBACK_SCHOOL_LOGO = 'https://smpithm.sch.id/icons/smpithm-logo-512.png';

const BULAN_ID = [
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

export const PHOTO_SILHOUETTE_DATA_URI =
  'data:image/svg+xml;charset=UTF-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150" width="120" height="150">
      <rect width="120" height="150" fill="#ffffff"/>
      <path d="M60 14c-11.8 0-20.2 9.4-20.2 22.8 0 2.6.4 5.2 1.1 7.6-.9.9-1.5 2.4-1.3 4.6.3 3.2 1.9 5.5 3.6 6.1 1.6 5.6 4.7 10.2 8.4 13.1v10.2c-2.6 2.5-8.4 5.4-16.8 8.3-11.5 3.9-22.8 8.4-25.6 15.6C7.6 106.5 6 122 6 146h108c0-24-1.6-39.5-3.2-43.7-2.8-7.2-14.1-11.7-25.6-15.6-8.4-2.9-14.2-5.8-16.8-8.3V68.2c3.7-2.9 6.8-7.5 8.4-13.1 1.7-.6 3.3-2.9 3.6-6.1.2-2.2-.4-3.7-1.3-4.6.7-2.4 1.1-5 1.1-7.6C80.2 23.4 71.8 14 60 14z" fill="#c7c9cc"/>
    </svg>`
  );

export function formatTanggalIndonesia(raw: any): string {
  if (!raw) return '';
  const str = String(raw).trim();
  if (!str || str === '-') return '';

  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const year = isoMatch[1];
    const monthIdx = Number(isoMatch[2]) - 1;
    const day = String(Number(isoMatch[3])).padStart(2, '0');
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${BULAN_ID[monthIdx]} ${year}`;
    }
  }

  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = String(Number(dmyMatch[1])).padStart(2, '0');
    const monthIdx = Number(dmyMatch[2]) - 1;
    const year = dmyMatch[3];
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${BULAN_ID[monthIdx]} ${year}`;
    }
  }

  return str;
}

export function formatNomorTelepon(raw: any): string {
  if (raw === null || raw === undefined) return '';
  const cleaned = String(raw).trim();
  if (!cleaned || cleaned === '-' || cleaned === '0') return '';

  const digits = cleaned.replace(/[^\d]/g, '');
  if (!digits || digits.length < 6 || /^0+$/.test(digits)) return '';

  if (digits.startsWith('62')) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function formatJenisKelamin(raw: any): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'l' || s.startsWith('laki')) return 'Laki-Laki';
  if (s === 'p' || s.startsWith('perempuan') || s.startsWith('wanita')) return 'Perempuan';
  return String(raw).trim();
}

export function formatAlamatSiswa(siswa: any): string {
  if (!siswa) return '';
  const parts: string[] = [];
  const detail = String(siswa.alamat_detail || '').trim();
  const rt = String(siswa.rt || '').trim();
  const rw = String(siswa.rw || '').trim();
  const desa = String(siswa.desa || '').trim();
  const kec = String(siswa.kecamatan || '').trim();
  const kab = String(siswa.kabupaten || '').trim();

  if (detail && detail !== '-') {
    parts.push(detail);
  }

  const rtClean = rt && rt !== '-' && rt !== '0' ? rt.padStart(2, '0') : '';
  const rwClean = rw && rw !== '-' && rw !== '0' ? rw.padStart(2, '0') : '';
  if (rtClean || rwClean) {
    const rtRw = [rtClean ? `RT ${rtClean}` : '', rwClean ? `RW ${rwClean}` : ''].filter(Boolean).join('/');
    if (rtRw && !detail.toLowerCase().includes('rt')) {
      parts.push(rtRw);
    }
  }

  if (desa && desa !== '-' && !detail.toLowerCase().includes(desa.toLowerCase())) {
    parts.push(`Desa ${desa}`);
  }
  if (kec && kec !== '-') {
    parts.push(`Kec. ${kec}`);
  }
  if (kab && kab !== '-') {
    parts.push(`Kab. ${kab}`);
  }

  return parts.join(', ');
}

export function resolveDefaultDiterimaKelas(siswa: any): string {
  const status = String(siswa?.status_siswa || '').trim().toLowerCase();
  if (status.includes('pindah') || status.includes('mutasi')) {
    const kls = String(siswa?.kelas || '').trim().toUpperCase();
    if (kls.startsWith('IX') || kls.startsWith('9')) return 'IX';
    if (kls.startsWith('VIII') || kls.startsWith('8')) return 'VIII';
    if (kls.startsWith('VII') || kls.startsWith('7')) return 'VII';
  }
  return 'VII';
}

export function resolveLokasiSekolah(lembaga: any): string {
  const kec = String(lembaga?.kecamatan || '').trim();
  if (kec && kec !== '-') return kec;
  const desa = String(lembaga?.desa || '').trim();
  if (desa && desa !== '-') return desa;
  const kab = String(lembaga?.kabupaten || '').trim();
  if (kab && kab !== '-') return kab;
  return 'Compreng';
}

export function resolveJenjangSampul(lembaga: any): { title: string; short: string } {
  const bentuk = String(lembaga?.bentuk_pendidikan || 'SMP').trim().toUpperCase();
  if (bentuk === 'MTS') {
    return { title: 'MADRASAH TSANAWIYAH', short: '( MTs )' };
  }
  if (bentuk === 'SMA') {
    return { title: 'SEKOLAH MENENGAH ATAS', short: '( SMA )' };
  }
  return { title: 'SEKOLAH MENENGAH PERTAMA', short: '( SMP )' };
}

export function getStudentOverrideKey(siswa: any): string {
  const nipd = String(siswa?.nipd || '').trim();
  if (nipd) return `nipd_${nipd}`;
  return `id_${siswa?.id || 'unknown'}`;
}

export async function readAllIdentitasOverrides(): Promise<Record<string, Record<string, string>>> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function loadIdentitasOverrides(siswa: any): Promise<Record<string, string>> {
  const all = await readAllIdentitasOverrides();
  return all[getStudentOverrideKey(siswa)] || {};
}

export async function saveIdentitasOverrides(siswa: any, values: Record<string, string>): Promise<void> {
  try {
    const all = await readAllIdentitasOverrides();
    all[getStudentOverrideKey(siswa)] = values;
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch (err) {
    console.warn('Gagal menyimpan override identitas rapor:', err);
  }
}

export interface IdentitasRaporItem {
  siswaId: any;
  nipd: string;
  nisn: string;
  fotoUrl: string;
  nama_lengkap: string;
  nomor_induk_nisn: string;
  nisn_nis: string;
  ttl: string;
  jenis_kelamin: string;
  agama: string;
  status_keluarga: string;
  anak_ke: string;
  alamat_siswa: string;
  telp_siswa: string;
  sekolah_asal: string;
  di_kelas: string;
  tanggal_diterima: string;
  nama_ayah: string;
  nama_ibu: string;
  alamat_ortu: string;
  telp_ortu: string;
  pekerjaan_ayah: string;
  pekerjaan_ibu: string;
  nama_wali: string;
  alamat_wali: string;
  telp_wali: string;
  pekerjaan_wali: string;
  lokasi_ttd: string;
  tanggal_ttd: string;
  kepala_sekolah: string;
  nip_kepsek: string;
  logo_sekolah_url: string;
  jenjang: { title: string; short: string };
}

export function buildIdentitasData(
  siswa: any,
  lembaga: any,
  overrides: Record<string, string> = {},
  massalDefaults: { defaultDiKelas?: string; defaultTanggalDiterima?: string } = {}
): IdentitasRaporItem {
  const safeVal = (overrideVal: any, fallbackVal: any) =>
    overrideVal !== undefined && overrideVal !== null ? String(overrideVal) : String(fallbackVal ?? '');

  const namaLengkap = String(siswa?.nama || '').trim().toUpperCase();
  const nipd = String(siswa?.nipd || '').trim();
  const nisn = String(siswa?.nisn || '').trim();

  const tempatLahir = String(siswa?.tempat_lahir || '').trim().toUpperCase();
  const tglLahirFmt = formatTanggalIndonesia(siswa?.tanggal_lahir);
  const defaultTtl = [tempatLahir, tglLahirFmt].filter(Boolean).join(', ');

  const defaultAlamat = formatAlamatSiswa(siswa);
  const defaultTelpSiswa = formatNomorTelepon(siswa?.wa_ortu) || formatNomorTelepon(siswa?.wa_siswa);
  const defaultTelpOrtu = formatNomorTelepon(siswa?.wa_ortu);

  const defaultTglMasuk =
    formatTanggalIndonesia(siswa?.tanggal_masuk) ||
    formatTanggalIndonesia(massalDefaults?.defaultTanggalDiterima || '');

  const defaultDiKelas = massalDefaults?.defaultDiKelas || resolveDefaultDiterimaKelas(siswa);

  const rawKepsek = String(lembaga?.kepala_sekolah || '').trim();
  const rawNip = String(lembaga?.nip_kepsek || '').trim();
  const cleanNip = rawNip && rawNip !== '-' ? rawNip : '';

  const tanggalDiterima = safeVal(overrides.tanggal_diterima, defaultTglMasuk);

  return {
    siswaId: siswa?.id,
    nipd,
    nisn,
    fotoUrl: String(siswa?.foto_url || '').trim(),
    nama_lengkap: safeVal(overrides.nama_lengkap, namaLengkap),
    nomor_induk_nisn: nipd || nisn ? `${nipd || '-'} / ${nisn || '-'}` : '',
    nisn_nis: nisn || nipd ? `${nisn || '-'} / ${nipd || '-'}` : '',
    ttl: safeVal(overrides.ttl, defaultTtl),
    jenis_kelamin: safeVal(overrides.jenis_kelamin, formatJenisKelamin(siswa?.jenis_kelamin)),
    agama: safeVal(overrides.agama, 'Islam'),
    status_keluarga: safeVal(overrides.status_keluarga, ''),
    anak_ke: safeVal(overrides.anak_ke, ''),
    alamat_siswa: safeVal(overrides.alamat_siswa, defaultAlamat),
    telp_siswa: safeVal(overrides.telp_siswa, defaultTelpSiswa),
    sekolah_asal: safeVal(overrides.sekolah_asal, String(siswa?.sekolah_asal || '').trim().toUpperCase()),
    di_kelas: safeVal(overrides.di_kelas, defaultDiKelas),
    tanggal_diterima: tanggalDiterima,
    nama_ayah: safeVal(overrides.nama_ayah, String(siswa?.nama_ayah || '').trim().toUpperCase()),
    nama_ibu: safeVal(overrides.nama_ibu, String(siswa?.nama_ibu || '').trim().toUpperCase()),
    alamat_ortu: safeVal(overrides.alamat_ortu, defaultAlamat),
    telp_ortu: safeVal(overrides.telp_ortu, defaultTelpOrtu),
    pekerjaan_ayah: safeVal(overrides.pekerjaan_ayah, ''),
    pekerjaan_ibu: safeVal(overrides.pekerjaan_ibu, ''),
    nama_wali: safeVal(overrides.nama_wali, String(siswa?.nama_wali || '').trim().toUpperCase()),
    alamat_wali: safeVal(overrides.alamat_wali, ''),
    telp_wali: safeVal(overrides.telp_wali, ''),
    pekerjaan_wali: safeVal(overrides.pekerjaan_wali, ''),
    lokasi_ttd: safeVal(overrides.lokasi_ttd, resolveLokasiSekolah(lembaga)),
    tanggal_ttd: safeVal(overrides.tanggal_ttd, tanggalDiterima),
    kepala_sekolah: safeVal(overrides.kepala_sekolah, rawKepsek),
    nip_kepsek: safeVal(overrides.nip_kepsek, cleanNip),
    logo_sekolah_url: String(lembaga?.logo_url || '').trim() || FALLBACK_SCHOOL_LOGO,
    jenjang: resolveJenjangSampul(lembaga),
  };
}

const escapeHtml = (val: any): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Menghasilkan HTML A4 Portrait (210mm x 297mm) presisi 1:1 dengan scan resmi e-Rapor SMP Kemendikdasmen
 * untuk expo-print PDF (baik 1 siswa maupun massal sekelas).
 */
export function generateSampulIdentitasHtml(
  items: IdentitasRaporItem[],
  printScope: SampulPrintScope = 'both',
  showFotoSiswa = true
): string {
  const showSampul = printScope === 'both' || printScope === 'sampul';
  const showIdentitas = printScope === 'both' || printScope === 'identitas';

  const pagesHtml = items
    .map((item, idx) => {
      const isLastStudent = idx === items.length - 1;
      const chunks: string[] = [];

      if (showSampul) {
        const isLongName = item.nama_lengkap.length > 29;
        const addBreak = showIdentitas || !isLastStudent;
        chunks.push(`
          <div class="si-sheet si-sampul ${addBreak ? 'si-sheet-break' : ''}">
            <img src="${TUT_WURI_DATA_URI}" alt="Tut Wuri Handayani" class="si-logo-tutwuri" />
            <div class="si-title-jenjang">
              <div>${escapeHtml(item.jenjang.title)}</div>
              <div class="si-title-short">${escapeHtml(item.jenjang.short)}</div>
            </div>
            <img
              src="${escapeHtml(item.logo_sekolah_url)}"
              alt="Logo Sekolah"
              class="si-logo-sekolah"
              onerror="this.onerror=null;this.src='${FALLBACK_SCHOOL_LOGO}';"
            />
            <div class="si-field-label">Nama Peserta Didik</div>
            <div class="si-field-box ${isLongName ? 'si-field-box-compact' : ''}">
              ${escapeHtml(item.nama_lengkap) || '&nbsp;'}
            </div>
            <div class="si-field-label si-field-label-nisn">NISN / NIS</div>
            <div class="si-field-box si-field-box-nisn">
              ${escapeHtml(item.nisn_nis) || '&nbsp;'}
            </div>
            <div class="si-footer-kementerian">
              <div>KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH</div>
              <div>REPUBLIK INDONESIA</div>
            </div>
          </div>
        `);
      }

      if (showIdentitas) {
        const alamatWaliHasContent = Boolean(item.alamat_wali.trim());
        const rows: Array<{ no: string; label: string; sep: string; val: string; tall?: boolean }> = [
          { no: '1.', label: 'Nama Lengkap Peserta Didik', sep: ':', val: item.nama_lengkap },
          { no: '2.', label: 'Nomor Induk/NISN', sep: ':', val: item.nomor_induk_nisn },
          { no: '3.', label: 'Tempat ,Tanggal Lahir', sep: ':', val: item.ttl },
          { no: '4.', label: 'Jenis Kelamin', sep: ':', val: item.jenis_kelamin },
          { no: '5.', label: 'Agama', sep: ':', val: item.agama },
          { no: '6.', label: 'Status dalam Keluarga', sep: ':', val: item.status_keluarga },
          { no: '7.', label: 'Anak ke', sep: ':', val: item.anak_ke },
          { no: '8.', label: 'Alamat Peserta Didik', sep: ':', val: item.alamat_siswa },
          { no: '9.', label: 'Nomor Telepon Rumah', sep: ':', val: item.telp_siswa },
          { no: '10.', label: 'Sekolah Asal', sep: ':', val: item.sekolah_asal },
          { no: '11.', label: 'Diterima di sekolah ini', sep: ':', val: '' },
          { no: '', label: 'Di kelas', sep: ':', val: item.di_kelas },
          { no: '', label: 'Pada tanggal', sep: ':', val: item.tanggal_diterima },
          { no: '12.', label: 'Nama Orang Tua', sep: '', val: '' },
          { no: '', label: 'a. Ayah', sep: ':', val: item.nama_ayah },
          { no: '', label: 'b. Ibu', sep: ':', val: item.nama_ibu },
          { no: '13.', label: 'Alamat Orang Tua', sep: ':', val: item.alamat_ortu },
          { no: '', label: 'Nomor Telepon Rumah', sep: ':', val: item.telp_ortu },
          { no: '14.', label: 'Pekerjaan Orang Tua :', sep: '', val: '' },
          { no: '', label: 'a. Ayah', sep: ':', val: item.pekerjaan_ayah },
          { no: '', label: 'b. Ibu', sep: ':', val: item.pekerjaan_ibu },
          { no: '15.', label: 'Nama Wali Siswa', sep: ':', val: item.nama_wali },
          { no: '16.', label: 'Alamat Wali Peserta Didik', sep: ':', val: item.alamat_wali, tall: !alamatWaliHasContent },
          { no: '', label: 'Nomor Telepon Rumah', sep: ':', val: item.telp_wali },
          { no: '17.', label: 'Pekerjaan Wali Peserta Didik', sep: ':', val: item.pekerjaan_wali },
        ];

        const useRealPhoto = Boolean(showFotoSiswa && item.fotoUrl);
        const photoHtml = useRealPhoto
          ? `<div class="si-photo-wrap si-photo-wrap-real">
               <img src="${escapeHtml(item.fotoUrl)}" alt="Pas Foto" class="si-photo-img" onerror="this.onerror=null;this.className='si-photo-silhouette';this.parentNode.className='si-photo-wrap';this.src='${PHOTO_SILHOUETTE_DATA_URI}';" />
             </div>`
          : `<div class="si-photo-wrap">
               <img src="${PHOTO_SILHOUETTE_DATA_URI}" alt="Pas Foto 3x4" class="si-photo-silhouette" />
             </div>`;

        const ttdTanggalLine = [item.lokasi_ttd || 'Compreng', item.tanggal_ttd]
          .filter(Boolean)
          .join(', ');

        chunks.push(`
          <div class="si-sheet si-identitas ${!isLastStudent ? 'si-sheet-break' : ''}">
            <h1 class="si-id-heading">IDENTITAS PESERTA DIDIK</h1>
            <div class="si-id-table-wrap">
              <table class="si-id-table">
                <tbody>
                  ${rows
                    .map(
                      (r) => `
                    <tr class="${r.tall ? 'si-row-tall' : ''}">
                      <td class="si-col-no">${escapeHtml(r.no)}</td>
                      <td class="si-col-label">${escapeHtml(r.label)}</td>
                      <td class="si-col-sep">${escapeHtml(r.sep)}</td>
                      <td class="si-col-val">${escapeHtml(r.val)}</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
            <div class="si-bottom-area">
              ${photoHtml}
              <div class="si-ttd-block">
                <div>${escapeHtml(ttdTanggalLine)}</div>
                <div>Kepala Sekolah</div>
                <div class="si-ttd-space"></div>
                <div class="si-ttd-name">${escapeHtml(item.kepala_sekolah) || '&nbsp;'}</div>
                <div class="si-ttd-nip">NIP.${item.nip_kepsek ? ` ${escapeHtml(item.nip_kepsek)}` : ''}</div>
              </div>
            </div>
          </div>
        `);
      }

      return chunks.join('');
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      font-family: Tahoma, 'Segoe UI', Arial, Helvetica, sans-serif;
      color: #111111;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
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
      padding-right: 2mm;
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
  </style>
</head>
<body>${pagesHtml}</body>
</html>`;
}
