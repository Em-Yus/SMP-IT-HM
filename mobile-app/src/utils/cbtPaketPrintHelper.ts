import { groupAndNormalizeSoalList, normalizeJenisSoal } from './cbtSoalGroupingHelper';

export type PaketPrintMode = 'soal' | 'both' | 'kunci';

export interface PaketBoxPrintEntry {
  bank: any;
  mapelName: string;
  counts: { pg: number; isian: number; esai: number };
}

export interface ButirPrintEntry {
  bank: any;
  mapelName: string;
  soalList: any[];
}

export function toRomanKelas(tingkat: any): string {
  const clean = String(tingkat || '').trim().toUpperCase();
  if (clean === '7') return 'VII';
  if (clean === '8') return 'VIII';
  if (clean === '9') return 'IX';
  if (clean === '10') return 'X';
  if (clean === '11') return 'XI';
  if (clean === '12') return 'XII';
  return clean || '-';
}

export function formatKomposisiSoal(pgCount: number, isianCount: number, esaiCount: number): string {
  const parts: string[] = [];
  if (pgCount > 0) parts.push(`${pgCount} Pilihan Ganda`);
  if (isianCount > 0) parts.push(`${isianCount} Jawaban Singkat`);
  if (esaiCount > 0) parts.push(`${esaiCount} Esai`);
  if (parts.length === 0) return 'Belum ada butir soal';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} dan ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, dan ${parts[parts.length - 1]}`;
}

export function countSoalByJenis(rows: any[]): { pg: number; isian: number; esai: number } {
  const c = { pg: 0, isian: 0, esai: 0 };
  (rows || []).forEach((r) => {
    const k = normalizeJenisSoal(r?.jenis_soal);
    c[k] += 1;
  });
  return c;
}

function escapeHtml(raw: any): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMultilineHtml(raw: any): string {
  return escapeHtml(raw).replace(/\r?\n/g, '<br/>');
}

function normalizePgOptions(rawOpsi: any): { id: string; text: string; gambar_url?: string }[] {
  if (!Array.isArray(rawOpsi)) return [];
  return rawOpsi.map((op: any, idx: number) => ({
    id: String(op?.id || String.fromCharCode(65 + idx)).toUpperCase(),
    text: String(op?.text || ''),
    gambar_url: op?.gambar_url || '',
  }));
}

/**
 * Khusus mencetak kotak data Paket Soal ("Dokumen Rahasia") — tanpa butir soal & tanpa kunci.
 */
export function buildPaketSoalBoxPrintHtml(items: PaketBoxPrintEntry[]): string {
  const boxesHtml = (items || [])
    .map((entry) => {
      const { bank, mapelName, counts } = entry;
      const totalButir =
        (counts.pg || 0) + (counts.isian || 0) + (counts.esai || 0) || Number(bank?.total_soal || 0);
      const komposisiText = formatKomposisiSoal(counts.pg || 0, counts.isian || 0, counts.esai || 0);

      return `
        <div class="rahasia-box">
          <div class="rahasia-top">
            <div class="rahasia-title">Dokumen Rahasia</div>
            <div class="rahasia-pill">${escapeHtml(bank?.kode_bank || 'KODE PAKET SOAL')}</div>
          </div>
          <table class="meta-table">
            <tr>
              <td class="meta-label">Mata Pelajaran</td>
              <td class="meta-colon">:</td>
              <td class="meta-val-u">${escapeHtml(mapelName || bank?.data_mapel?.nama_mapel || '-')}</td>
            </tr>
            <tr>
              <td class="meta-label">Kelas</td>
              <td class="meta-colon">:</td>
              <td class="meta-val-u">${escapeHtml(toRomanKelas(bank?.tingkat_kelas))}</td>
            </tr>
            <tr>
              <td class="meta-label">Semester</td>
              <td class="meta-colon">:</td>
              <td class="meta-val-u">${escapeHtml(bank?.semester || '-')}</td>
            </tr>
            <tr>
              <td class="meta-label">Tahun Pelajaran</td>
              <td class="meta-colon">:</td>
              <td class="meta-val-u">${escapeHtml(bank?.tahun_pelajaran || '-')}</td>
            </tr>
            <tr>
              <td class="meta-label">Jumlah Soal</td>
              <td class="meta-colon">:</td>
              <td>${totalButir} Butir</td>
            </tr>
            <tr>
              <td class="meta-label">Terdiri dari</td>
              <td class="meta-colon">:</td>
              <td>${escapeHtml(komposisiText)}</td>
            </tr>
          </table>
        </div>
      `;
    })
    .join('');

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="utf-8" />
      <style>
        @page { size: A4 portrait; margin: 15mm; }
        * { box-sizing: border-box; }
        body {
          font-family: Calibri, "Segoe UI", Arial, Helvetica, sans-serif;
          color: #000000;
          margin: 0;
          padding: 0;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .rahasia-box {
          border: 1.5px solid #000;
          padding: 14px 18px 16px 18px;
          margin-bottom: 18px;
          page-break-inside: avoid;
          break-inside: avoid;
        }
        .rahasia-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          margin-bottom: 10px;
        }
        .rahasia-title {
          font-size: 20pt;
          font-weight: 400;
          line-height: 1.15;
          letter-spacing: -0.01em;
        }
        .rahasia-pill {
          background-color: #000000;
          color: #ffffff;
          border-radius: 9999px;
          padding: 6px 24px;
          font-size: 9pt;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          text-align: center;
          min-width: 170px;
        }
        .meta-table { width: 100%; border-collapse: collapse; font-size: 10.5pt; }
        .meta-table td { padding: 2px 0; vertical-align: top; }
        .meta-label { width: 140px; }
        .meta-colon { width: 14px; }
        .meta-val-u { font-weight: 700; text-decoration: underline; text-underline-offset: 2px; }
      </style>
    </head>
    <body>${boxesHtml}</body>
    </html>
  `;
}

/**
 * Khusus mencetak Butir Soal & opsional Kunci Jawaban terpisah (tanpa kotak "Dokumen Rahasia").
 */
export function buildButirSoalPrintHtml(entry: ButirPrintEntry, mode: PaketPrintMode = 'soal'): string {
  const { bank, mapelName, soalList } = entry;
  const showSoal = mode === 'soal' || mode === 'both';
  const showKunci = mode === 'kunci' || mode === 'both';

  const { groups } = groupAndNormalizeSoalList(soalList || []);
  const pgCount = groups.find((g) => g.key === 'pg')?.count || 0;
  const isianCount = groups.find((g) => g.key === 'isian')?.count || 0;
  const esaiCount = groups.find((g) => g.key === 'esai')?.count || 0;
  const totalButir = pgCount + isianCount + esaiCount;
  const komposisiText = formatKomposisiSoal(pgCount, isianCount, esaiCount);
  const resolvedMapel = mapelName || bank?.data_mapel?.nama_mapel || '-';
  const nonEmptyGroups = groups.filter((g) => g.items.length > 0);

  const renderHeader = (subtitle: string) => `
    <div class="sheet-header">
      <div class="sheet-header-top">
        <div>
          <div class="sheet-title">${escapeHtml(subtitle)}</div>
          <div class="sheet-meta">${escapeHtml(resolvedMapel)} • Kelas ${escapeHtml(toRomanKelas(bank?.tingkat_kelas))} • Semester ${escapeHtml(bank?.semester || '-')} • TP ${escapeHtml(bank?.tahun_pelajaran || '-')}</div>
        </div>
        <div class="sheet-kode">${escapeHtml(bank?.kode_bank || '-')}</div>
      </div>
      <div class="sheet-count">${totalButir} Butir (${escapeHtml(komposisiText)})</div>
    </div>
  `;

  let soalHtml = '';
  if (showSoal) {
    const inner =
      nonEmptyGroups.length === 0
        ? '<div class="empty-note">Belum ada butir soal yang tersimpan di dalam paket ini.</div>'
        : nonEmptyGroups
            .map((sec) => {
              const rows = sec.items
                .map((s: any) => {
                  const opts = sec.key === 'pg' ? normalizePgOptions(s.opsi_jawaban) : [];
                  const hasOptImg = opts.some((o) => Boolean(o.gambar_url));
                  const maxLen = opts.reduce((mx, o) => Math.max(mx, o.text.length), 0);
                  const useTwoCols = opts.length > 0 && !hasOptImg && maxLen <= 38;
                  const qImg = s.gambar_url
                    ? `<img class="q-img" src="${escapeHtml(s.gambar_url)}" />`
                    : '';

                  let detailHtml = '';
                  if (sec.key === 'pg' && opts.length > 0) {
                    detailHtml = `<div class="${useTwoCols ? 'opsi-grid' : 'opsi-list'}">${opts
                      .map((op) => {
                        const opImg = op.gambar_url
                          ? `<img class="opt-img" src="${escapeHtml(op.gambar_url)}" />`
                          : '';
                        return `<div class="opsi-item"><span class="opsi-id">${escapeHtml(op.id)}.</span><div class="opsi-body">${formatMultilineHtml(op.text)}${opImg}</div></div>`;
                      })
                      .join('')}</div>`;
                  } else if (sec.key === 'isian') {
                    detailHtml = `<div class="isian-line">Jawaban: ............................................................................</div>`;
                  } else if (sec.key === 'esai') {
                    detailHtml = `<div class="esai-lines"><div class="dot-line"></div><div class="dot-line"></div></div>`;
                  }

                  return `
                    <div class="soal-item">
                      <div class="soal-no">${s.displayNomor}.</div>
                      <div class="soal-content">
                        <div class="soal-text">${formatMultilineHtml(s.pertanyaan)}</div>
                        ${qImg}
                        ${detailHtml}
                      </div>
                    </div>
                  `;
                })
                .join('');

              return `<div class="sec-block"><div class="sec-heading">${escapeHtml(sec.code)}. ${escapeHtml(sec.label)}</div>${rows}</div>`;
            })
            .join('');

    soalHtml = `<div>${renderHeader(`Naskah Butir Soal — ${bank?.jenis_ujian || 'CBT'}`)}${inner}</div>`;
  }

  let kunciHtml = '';
  if (showKunci) {
    const inner =
      nonEmptyGroups.length === 0
        ? '<div class="empty-note">Belum ada butir soal sehingga kunci jawaban belum tersedia.</div>'
        : nonEmptyGroups
            .map((sec) => {
              if (sec.key === 'pg') {
                const cells = sec.items
                  .map(
                    (s: any) =>
                      `<div class="kunci-pg-cell"><span>${s.displayNomor}.</span><strong>${escapeHtml(String(s.kunci_jawaban || '-').toUpperCase())}</strong></div>`
                  )
                  .join('');
                return `<div class="sec-block"><div class="sec-heading">${escapeHtml(sec.code)}. Kunci ${escapeHtml(sec.label)}</div><div class="kunci-pg-grid">${cells}</div></div>`;
              }
              const tableRows = sec.items
                .map((s: any) => {
                  const val = sec.key === 'isian' ? s.kunci_jawaban || '-' : s.rubrik_esai || '-';
                  return `<tr><td class="k-no">${s.displayNomor}</td><td>${formatMultilineHtml(val)}</td><td class="k-bobot">${Number(s.bobot_nilai || 0)}</td></tr>`;
                })
                .join('');
              return `
                <div class="sec-block">
                  <div class="sec-heading">${escapeHtml(sec.code)}. Kunci ${escapeHtml(sec.label)}</div>
                  <table class="kunci-table">
                    <thead><tr><th style="width:40px;text-align:center;">No</th><th>${sec.key === 'isian' ? 'Kunci Jawaban Singkat' : 'Pedoman Jawaban / Rubrik Penilaian'}</th><th style="width:68px;text-align:center;">Bobot</th></tr></thead>
                    <tbody>${tableRows}</tbody>
                  </table>
                </div>
              `;
            })
            .join('');

    kunciHtml = `<div class="${showSoal ? 'page-break' : ''}">${renderHeader(`Kunci Jawaban & Pedoman Penilaian — ${bank?.jenis_ujian || 'CBT'}`)}${inner}</div>`;
  }

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="utf-8" />
      <style>
        @page { size: A4 portrait; margin: 15mm 15mm 18mm 15mm; }
        * { box-sizing: border-box; }
        body {
          font-family: Calibri, "Segoe UI", Arial, Helvetica, sans-serif;
          color: #000000;
          font-size: 10.5pt;
          line-height: 1.45;
          margin: 0;
          padding: 0;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .page-break { page-break-before: always; break-before: page; }
        .sheet-header {
          border-bottom: 2px solid #000;
          padding-bottom: 8px;
          margin-bottom: 14px;
          page-break-inside: avoid;
        }
        .sheet-header-top {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
        }
        .sheet-title { font-size: 13pt; font-weight: 700; text-transform: uppercase; }
        .sheet-meta { font-size: 9.5pt; color: #1e293b; margin-top: 2px; }
        .sheet-kode {
          font-family: monospace;
          font-size: 8.5pt;
          font-weight: 700;
          border: 1px solid #000;
          padding: 2px 8px;
          border-radius: 4px;
          white-space: nowrap;
        }
        .sheet-count { font-size: 8.5pt; color: #475569; margin-top: 4px; }
        .sec-block { margin-bottom: 16px; }
        .sec-heading {
          font-size: 11pt;
          font-weight: 700;
          text-transform: uppercase;
          border-bottom: 1px solid #000;
          padding-bottom: 3px;
          margin-bottom: 10px;
          page-break-after: avoid;
        }
        .soal-item {
          display: flex;
          align-items: flex-start;
          gap: 8px;
          margin-bottom: 10px;
          page-break-inside: avoid;
        }
        .soal-no { width: 24px; font-weight: 700; flex-shrink: 0; }
        .soal-content { flex: 1; min-width: 0; }
        .q-img { max-height: 180px; max-width: 100%; margin-top: 6px; border: 1px solid #cbd5e1; border-radius: 4px; }
        .opsi-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; margin-top: 6px; }
        .opsi-list { margin-top: 6px; }
        .opsi-item { display: flex; align-items: flex-start; gap: 6px; margin-bottom: 3px; }
        .opsi-id { font-weight: 700; flex-shrink: 0; }
        .opsi-body { flex: 1; min-width: 0; }
        .opt-img { display: block; max-height: 110px; max-width: 100%; margin-top: 4px; border: 1px solid #cbd5e1; border-radius: 4px; }
        .isian-line { margin-top: 6px; font-size: 9.5pt; color: #334155; }
        .esai-lines { margin-top: 6px; }
        .dot-line { border-bottom: 1px dotted #64748b; height: 16px; }
        .kunci-pg-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; font-size: 10pt; }
        .kunci-pg-cell { display: flex; justify-content: space-between; border: 1px solid #94a3b8; padding: 4px 8px; border-radius: 4px; page-break-inside: avoid; }
        .kunci-table { width: 100%; border-collapse: collapse; font-size: 10pt; }
        .kunci-table th, .kunci-table td { border: 1px solid #000; padding: 5px 8px; vertical-align: top; }
        .kunci-table th { background: #f1f5f9; }
        .k-no { text-align: center; font-weight: 700; }
        .k-bobot { text-align: center; }
        .empty-note { text-align: center; font-style: italic; color: #475569; border: 1px dashed #94a3b8; padding: 14px; }
      </style>
    </head>
    <body>${soalHtml}${kunciHtml}</body>
    </html>
  `;
}
