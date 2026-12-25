import React from 'react';
import { X, Printer, Loader2 } from 'lucide-react';
import { groupAndNormalizeSoalList } from '../../utils/cbtSoalGroupingHelper';

export function toRomanKelas(tingkat) {
  const clean = String(tingkat || '').trim().toUpperCase();
  if (clean === '7') return 'VII';
  if (clean === '8') return 'VIII';
  if (clean === '9') return 'IX';
  if (clean === '10') return 'X';
  if (clean === '11') return 'XI';
  if (clean === '12') return 'XII';
  return clean || '-';
}

export function formatKomposisiSoal(pgCount, isianCount, esaiCount) {
  const parts = [];
  if (pgCount > 0) parts.push(`${pgCount} Pilihan Ganda`);
  if (isianCount > 0) parts.push(`${isianCount} Jawaban Singkat`);
  if (esaiCount > 0) parts.push(`${esaiCount} Esai`);
  if (parts.length === 0) return 'Belum ada butir soal';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} dan ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, dan ${parts[parts.length - 1]}`;
}

/**
 * Kotak header "Dokumen Rahasia" persis mengikuti template Format Layout Paket Soal.docx.
 */
export function DokumenRahasiaBox({
  kodePaket,
  namaMapel,
  kelasRomawi,
  semester,
  tahunPelajaran,
  totalButir,
  komposisiText,
}) {
  return (
    <div
      className="border-[1.5px] border-black px-5 py-4 bg-white text-black"
      style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
    >
      <div className="flex items-center justify-between gap-4 mb-3">
        <div
          className="text-[20pt] font-normal text-black leading-none tracking-tight"
          style={{ fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif' }}
        >
          Dokumen Rahasia
        </div>
        <div
          className="paket-rahasia-pill bg-black text-white rounded-full px-6 py-1.5 text-[9pt] font-bold uppercase tracking-wider text-center min-w-[190px]"
          style={{
            backgroundColor: '#000000',
            color: '#FFFFFF',
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
            fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif',
          }}
        >
          {kodePaket || 'KODE PAKET SOAL'}
        </div>
      </div>

      <table
        className="w-full border-collapse text-[10.5pt] text-black"
        style={{ fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif' }}
      >
        <tbody>
          <tr>
            <td className="py-[2px] pr-2 w-[148px] align-top">Mata Pelajaran</td>
            <td className="py-[2px] w-[14px] align-top">:</td>
            <td className="py-[2px] align-top font-bold underline underline-offset-2">
              {namaMapel}
            </td>
          </tr>
          <tr>
            <td className="py-[2px] pr-2 align-top">Kelas</td>
            <td className="py-[2px] align-top">:</td>
            <td className="py-[2px] align-top font-bold underline underline-offset-2">
              {kelasRomawi}
            </td>
          </tr>
          <tr>
            <td className="py-[2px] pr-2 align-top">Semester</td>
            <td className="py-[2px] align-top">:</td>
            <td className="py-[2px] align-top font-bold underline underline-offset-2">
              {semester}
            </td>
          </tr>
          <tr>
            <td className="py-[2px] pr-2 align-top">Tahun Pelajaran</td>
            <td className="py-[2px] align-top">:</td>
            <td className="py-[2px] align-top font-bold underline underline-offset-2">
              {tahunPelajaran}
            </td>
          </tr>
          <tr>
            <td className="py-[2px] pr-2 align-top">Jumlah Soal</td>
            <td className="py-[2px] align-top">:</td>
            <td className="py-[2px] align-top">{totalButir} Butir</td>
          </tr>
          <tr>
            <td className="py-[2px] pr-2 align-top">Terdiri dari</td>
            <td className="py-[2px] align-top">:</td>
            <td className="py-[2px] align-top">{komposisiText}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * Khusus mencetak data kotak Paket Soal ("Dokumen Rahasia") saja — tanpa butir soal & kunci.
 */
export function CbtPaketSoalPrintSheet({ items = [] }) {
  if (!Array.isArray(items) || items.length === 0) return null;

  return (
    <div className="paket-print-root text-black bg-white space-y-6">
      {items.map((entry, pkgIdx) => {
        const { bank, mapelName, counts } = entry;
        let pgCount = 0;
        let isianCount = 0;
        let esaiCount = 0;

        if (counts) {
          pgCount = Number(counts.pg || 0);
          isianCount = Number(counts.isian || 0);
          esaiCount = Number(counts.esai || 0);
        } else if (Array.isArray(entry.soalList)) {
          const { groups } = groupAndNormalizeSoalList(entry.soalList);
          pgCount = groups.find((g) => g.key === 'pg')?.count || 0;
          isianCount = groups.find((g) => g.key === 'isian')?.count || 0;
          esaiCount = groups.find((g) => g.key === 'esai')?.count || 0;
        }

        const totalButir = pgCount + isianCount + esaiCount || Number(bank?.total_soal || 0);

        return (
          <DokumenRahasiaBox
            key={bank?.id || pkgIdx}
            kodePaket={bank?.kode_bank || '-'}
            namaMapel={mapelName || bank?.data_mapel?.nama_mapel || '-'}
            kelasRomawi={toRomanKelas(bank?.tingkat_kelas)}
            semester={bank?.semester || '-'}
            tahunPelajaran={bank?.tahun_pelajaran || '-'}
            totalButir={totalButir}
            komposisiText={formatKomposisiSoal(pgCount, isianCount, esaiCount)}
          />
        );
      })}
    </div>
  );
}

/**
 * Modal Pratinjau Cetak khusus Data Paket Soal (Kotak "Dokumen Rahasia").
 */
export default function CbtPaketSoalPrintModal({
  isOpen,
  isLoading,
  items = [],
  onPrint,
  onClose,
}) {
  if (!isOpen) return null;

  const isMulti = items.length > 1;
  const headerTitle = isMulti
    ? `Cetak Data Paket Soal (${items.length} Kotak)`
    : `Cetak Data Paket: ${items[0]?.bank?.kode_bank || ''}`;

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
              <h3 className="text-sm font-bold truncate">{headerTitle}</h3>
              <p className="text-[11px] text-indigo-200 truncate">
                Khusus mencetak kotak identitas &amp; komposisi paket soal (format A4 Dokumen Rahasia)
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

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {isLoading ? (
            <div className="bg-white rounded-xl border border-gray-200 p-12 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 size={28} className="text-primary animate-spin" />
              <div>
                <p className="text-sm font-bold text-gray-800">Menyiapkan Kartu Paket Soal...</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  Menghitung komposisi Pilihan Ganda, Jawaban Singkat, &amp; Esai
                </p>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-[210mm] bg-white shadow-md border border-gray-300 rounded-sm p-6 sm:p-10">
              <CbtPaketSoalPrintSheet items={items} />
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-white border-t border-gray-200 flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-gray-500 hidden sm:block">
            Untuk mencetak naskah soal &amp; kunci jawaban, buka halaman <strong>Butir Soal</strong>.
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
              disabled={isLoading || items.length === 0}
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
