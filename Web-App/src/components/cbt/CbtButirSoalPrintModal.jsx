import React from 'react';
import { X, Printer, FileText, KeyRound, Files } from 'lucide-react';
import CbtMathRenderer from './CbtMathRenderer';
import { groupAndNormalizeSoalList } from '../../utils/cbtSoalGroupingHelper';
import { toRomanKelas, formatKomposisiSoal } from './CbtPaketSoalPrintModal';

export const BUTIR_PRINT_MODE_OPTIONS = [
  {
    id: 'soal',
    label: 'Naskah Soal Saja',
    desc: 'Tanpa kunci jawaban & rubrik',
    icon: FileText,
  },
  {
    id: 'both',
    label: 'Soal + Kunci Terpisah',
    desc: 'Kunci jawaban mulai halaman baru',
    icon: Files,
  },
  {
    id: 'kunci',
    label: 'Kunci Jawaban Saja',
    desc: 'Kunci PG, isian, & rubrik esai',
    icon: KeyRound,
  },
];

function normalizePgOptions(rawOpsi) {
  if (Array.isArray(rawOpsi)) {
    return rawOpsi.map((op, i) => ({
      id: String(op?.id || String.fromCharCode(65 + i)).toUpperCase(),
      text: String(op?.text || ''),
      gambar_url: op?.gambar_url || '',
    }));
  }
  return [];
}

/**
 * Header ringkas khusus halaman Butir Soal (bukan kotak "Dokumen Rahasia" yang ada di halaman Paket Soal).
 */
function ButirSheetHeader({ bank, mapelName, totalButir, komposisiText, subtitle }) {
  return (
    <div
      className="border-b-2 border-black pb-2.5 mb-4 text-black"
      style={{
        fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif',
        breakInside: 'avoid',
        pageBreakInside: 'avoid',
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[13.5pt] font-bold uppercase tracking-wide leading-tight m-0">
            {subtitle}
          </h2>
          <p className="text-[10pt] text-gray-800 mt-0.5">
            {mapelName} • Kelas {toRomanKelas(bank?.tingkat_kelas)} • Semester {bank?.semester || '-'} • TP {bank?.tahun_pelajaran || '-'}
          </p>
        </div>
        <span className="font-mono text-[9pt] font-bold border border-black px-2.5 py-0.5 rounded">
          {bank?.kode_bank || '-'}
        </span>
      </div>
      <p className="text-[9pt] text-gray-600 mt-1">
        {totalButir} Butir ({komposisiText})
      </p>
    </div>
  );
}

/**
 * Lembar cetak khusus Butir Soal (A4) — terpisah dari kotak "Dokumen Rahasia" Paket Soal.
 */
export function CbtButirSoalPrintSheet({ bank, mapelName, soalList = [], mode = 'soal' }) {
  if (!bank) return null;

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

  return (
    <div className="butir-print-root text-black bg-white">
      {/* BAGIAN 1: DAFTAR BUTIR SOAL (TANPA KUNCI) */}
      {showSoal && (
        <div>
          <ButirSheetHeader
            bank={bank}
            mapelName={resolvedMapel}
            totalButir={totalButir}
            komposisiText={komposisiText}
            subtitle={`Naskah Butir Soal — ${bank?.jenis_ujian || 'CBT'}`}
          />

          {nonEmptyGroups.length === 0 ? (
            <p className="text-[10.5pt] italic text-gray-600 py-6 text-center border border-dashed border-gray-300 rounded">
              Belum ada butir soal yang tersimpan di dalam paket ini.
            </p>
          ) : (
            <div className="space-y-5">
              {nonEmptyGroups.map((sec) => (
                <section key={sec.key}>
                  <h3
                    className="text-[11pt] font-bold uppercase tracking-wide border-b border-black pb-1 mb-3 text-black"
                    style={{
                      breakAfter: 'avoid',
                      pageBreakAfter: 'avoid',
                      fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif',
                    }}
                  >
                    {sec.code}. {sec.label}
                  </h3>

                  <div className="space-y-3">
                    {sec.items.map((s) => {
                      const opts = sec.key === 'pg' ? normalizePgOptions(s.opsi_jawaban) : [];
                      const hasOptionImage = opts.some((op) => Boolean(op.gambar_url));
                      const maxOptLen = opts.reduce(
                        (mx, op) => Math.max(mx, String(op.text || '').length),
                        0
                      );
                      const useTwoCols = opts.length > 0 && !hasOptionImage && maxOptLen <= 38;

                      return (
                        <div
                          key={s.id}
                          className="flex items-start gap-2.5 text-[10.5pt] leading-[1.45] text-black"
                          style={{
                            breakInside: 'avoid',
                            pageBreakInside: 'avoid',
                            fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif',
                          }}
                        >
                          <span className="font-bold min-w-[24px] shrink-0 tabular-nums">
                            {s.displayNomor}.
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="whitespace-pre-line">
                              <CbtMathRenderer text={s.pertanyaan} />
                            </div>

                            {s.gambar_url && (
                              <img
                                src={s.gambar_url}
                                alt={`Gambar soal no ${s.displayNomor}`}
                                className="mt-2 mb-1 max-h-[180px] max-w-full object-contain border border-gray-300 rounded"
                              />
                            )}

                            {sec.key === 'pg' && opts.length > 0 && (
                              <div
                                className={`mt-1.5 ${
                                  useTwoCols
                                    ? 'grid grid-cols-2 gap-x-6 gap-y-1'
                                    : 'space-y-1'
                                }`}
                              >
                                {opts.map((op) => (
                                  <div key={op.id} className="flex items-start gap-1.5 min-w-0">
                                    <span className="font-semibold shrink-0">{op.id}.</span>
                                    <div className="flex-1 min-w-0">
                                      <span>
                                        <CbtMathRenderer text={op.text} inline />
                                      </span>
                                      {op.gambar_url && (
                                        <img
                                          src={op.gambar_url}
                                          alt={`Opsi ${op.id}`}
                                          className="mt-1 max-h-[110px] max-w-full object-contain border border-gray-300 rounded"
                                        />
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            {sec.key === 'isian' && (
                              <p className="mt-1.5 text-[9.5pt] text-gray-700">
                                Jawaban: ....................................................................................
                              </p>
                            )}

                            {sec.key === 'esai' && (
                              <div className="mt-2 space-y-2.5 text-gray-400">
                                <div className="border-b border-dotted border-gray-500 h-4" />
                                <div className="border-b border-dotted border-gray-500 h-4" />
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BAGIAN 2: KUNCI JAWABAN & PEDOMAN PENILAIAN (HALAMAN TERPISAH BILA MODE === 'both') */}
      {showKunci && (
        <div
          style={
            showSoal
              ? { breakBefore: 'page', pageBreakBefore: 'always' }
              : undefined
          }
        >
          <ButirSheetHeader
            bank={bank}
            mapelName={resolvedMapel}
            totalButir={totalButir}
            komposisiText={komposisiText}
            subtitle={`Kunci Jawaban & Pedoman Penilaian — ${bank?.jenis_ujian || 'CBT'}`}
          />

          {nonEmptyGroups.length === 0 ? (
            <p className="text-[10.5pt] italic text-gray-600 py-6 text-center border border-dashed border-gray-300 rounded">
              Belum ada butir soal sehingga kunci jawaban belum tersedia.
            </p>
          ) : (
            <div className="space-y-5">
              {nonEmptyGroups.map((sec) => (
                <section key={`kunci-${sec.key}`}>
                  <h3
                    className="text-[10.5pt] font-bold uppercase tracking-wide border-b border-black pb-1 mb-2.5 text-black"
                    style={{
                      breakAfter: 'avoid',
                      pageBreakAfter: 'avoid',
                      fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif',
                    }}
                  >
                    {sec.code}. Kunci {sec.label}
                  </h3>

                  {sec.key === 'pg' ? (
                    <div
                      className="grid grid-cols-5 gap-2 text-[10pt]"
                      style={{ fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif' }}
                    >
                      {sec.items.map((s) => (
                        <div
                          key={`kpg-${s.id}`}
                          className="flex items-center justify-between border border-gray-400 px-2.5 py-1 rounded"
                          style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                        >
                          <span className="font-semibold tabular-nums">{s.displayNomor}.</span>
                          <span className="font-bold">
                            {String(s.kunci_jawaban || '-').toUpperCase()}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <table
                      className="w-full border-collapse text-[10pt]"
                      style={{ fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif' }}
                    >
                      <thead>
                        <tr>
                          <th className="border border-black px-2.5 py-1.5 text-center w-[42px] bg-gray-100">
                            No
                          </th>
                          <th className="border border-black px-2.5 py-1.5 text-left bg-gray-100">
                            {sec.key === 'isian'
                              ? 'Kunci Jawaban Singkat'
                              : 'Pedoman Jawaban / Rubrik Penilaian'}
                          </th>
                          <th className="border border-black px-2.5 py-1.5 text-center w-[72px] bg-gray-100">
                            Bobot
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sec.items.map((s) => (
                          <tr
                            key={`krow-${s.id}`}
                            style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                          >
                            <td className="border border-black px-2.5 py-1.5 text-center font-bold align-top tabular-nums">
                              {s.displayNomor}
                            </td>
                            <td className="border border-black px-2.5 py-1.5 align-top whitespace-pre-line">
                              <CbtMathRenderer
                                text={
                                  sec.key === 'isian'
                                    ? s.kunci_jawaban || '-'
                                    : s.rubrik_esai || '-'
                                }
                              />
                            </td>
                            <td className="border border-black px-2.5 py-1.5 text-center align-top tabular-nums">
                              {Number(s.bobot_nilai || 0)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Modal Pilihan & Pratinjau Cetak Butir Soal A4.
 */
export default function CbtButirSoalPrintModal({
  isOpen,
  bank,
  mapelName,
  soalList = [],
  mode = 'soal',
  onChangeMode,
  onPrint,
  onClose,
}) {
  if (!isOpen || !bank) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 print:hidden"
      onClick={onClose}
    >
      <div
        className="bg-slate-100 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 bg-primary text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Printer size={18} className="shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">
                Cetak Butir Soal: {bank.kode_bank}
              </h3>
              <p className="text-[11px] text-indigo-200 truncate">
                Naskah soal &amp; kunci jawaban terpisah (untuk kartu Dokumen Rahasia, cetak dari menu Paket Soal)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela cetak"
            className="p-1.5 rounded-lg hover:bg-white/15 transition cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-3 bg-white border-b border-gray-200 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {BUTIR_PRINT_MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeMode(opt.id)}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                    active
                      ? 'bg-primaryContainer border-primary text-primary shadow-xs'
                      : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <Icon size={16} className="shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold leading-tight">{opt.label}</p>
                    <p className="text-[10.5px] opacity-80 leading-snug mt-0.5">{opt.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto max-w-[210mm] bg-white shadow-md border border-gray-300 rounded-sm p-6 sm:p-10">
            <CbtButirSoalPrintSheet
              bank={bank}
              mapelName={mapelName}
              soalList={soalList}
              mode={mode}
            />
          </div>
        </div>

        <div className="px-5 py-3.5 bg-white border-t border-gray-200 flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-gray-500 hidden sm:block">
            Tips: Pilih <strong>Simpan sebagai PDF</strong> pada dialog print bila ingin ekspor file PDF A4.
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={soalList.length === 0}
              onClick={onPrint}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-indigo-900 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              <Printer size={15} />
              <span>Cetak / Simpan PDF (A4)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
