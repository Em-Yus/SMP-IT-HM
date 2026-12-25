import React, { useState, useEffect, useMemo, useRef, useId } from 'react';
import Swal from 'sweetalert2';
import {
  ClipboardList,
  RefreshCw,
  Printer,
  Download,
  Filter,
  Search,
  Users,
  BookOpen,
  School,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Check,
  X,
} from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import {
  fetchCbtRemedialDataset,
  buildRemedialMatrix,
} from '../../utils/cbtRemedialHelper';
import { downloadRemedialExcel } from '../../utils/cbtRemedialExcel';

function MultiSelectFilterPopover({
  label,
  allLabel,
  options,
  selectedValues,
  onChange,
  searchable = false,
}) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const popoverId = `remedial-popover-${safeId}`;
  const anchorName = `--remedial-anchor-${safeId}`;

  const supportsPopover =
    typeof HTMLElement !== 'undefined' &&
    Object.hasOwn(HTMLElement.prototype, 'popover');

  const panelRef = useRef(null);
  const wrapperRef = useRef(null);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState('');

  // Fallback outside-click & Escape hanya bila browser tidak mendukung Popover API
  useEffect(() => {
    if (supportsPopover || !fallbackOpen) return undefined;
    const handleOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setFallbackOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setFallbackOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [supportsPopover, fallbackOpen]);

  const toggleOpen = () => {
    if (supportsPopover && panelRef.current?.togglePopover) {
      panelRef.current.togglePopover();
    } else {
      setFallbackOpen((prev) => !prev);
    }
  };

  const closePanel = () => {
    if (supportsPopover && panelRef.current?.hidePopover) {
      try {
        panelRef.current.hidePopover();
      } catch {
        // sudah tertutup
      }
    } else {
      setFallbackOpen(false);
    }
  };

  const toggleValue = (val) => {
    const strVal = String(val);
    if (selectedValues.includes(strVal)) {
      onChange(selectedValues.filter((v) => v !== strVal));
    } else {
      onChange([...selectedValues, strVal]);
    }
  };

  const filteredOptions = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) =>
      String(opt.label || '').toLowerCase().includes(q)
    );
  }, [options, localSearch]);

  const buttonText = useMemo(() => {
    if (selectedValues.length === 0) {
      return `${allLabel} (${options.length})`;
    }
    if (selectedValues.length === 1) {
      const found = options.find((o) => String(o.value) === selectedValues[0]);
      return found ? found.shortLabel || found.label : `1 ${label} Dipilih`;
    }
    if (selectedValues.length === 2) {
      const names = selectedValues
        .map((v) => {
          const found = options.find((o) => String(o.value) === v);
          return found ? found.shortLabel || found.label : v;
        })
        .join(', ');
      if (names.length <= 24) return names;
    }
    return `${selectedValues.length} ${label} Dipilih`;
  }, [selectedValues, options, allLabel, label]);

  const panelBody = (
    <div className="flex flex-col w-[275px] sm:w-[300px] bg-white rounded-2xl border border-gray-200 shadow-xl overflow-hidden">
      <div className="px-3.5 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-primary">
          Pilih {label}
        </span>
        <div className="flex items-center gap-1.5">
          {selectedValues.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[11px] font-bold text-rose-600 hover:text-rose-700 px-2 py-0.5 rounded-md hover:bg-rose-50 transition cursor-pointer"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={closePanel}
            className="text-gray-400 hover:text-gray-700 p-0.5 rounded-md transition cursor-pointer"
            aria-label={`Tutup pilihan ${label}`}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {searchable && options.length > 6 && (
        <div className="p-2 border-b border-gray-100 bg-white">
          <div className="relative">
            <Search
              size={13}
              aria-hidden="true"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
            />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder={`Cari ${label.toLowerCase()}...`}
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg outline-none focus:bg-white focus:ring-2 focus:ring-primary/30"
            />
          </div>
        </div>
      )}

      <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
        <button
          type="button"
          onClick={() => onChange([])}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs transition cursor-pointer ${
            selectedValues.length === 0
              ? 'bg-[#ECEEFF] text-primary font-extrabold'
              : 'text-gray-700 hover:bg-gray-50 font-semibold'
          }`}
        >
          <span
            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
              selectedValues.length === 0
                ? 'bg-primary border-primary text-white'
                : 'border-gray-300 bg-white'
            }`}
          >
            {selectedValues.length === 0 && <Check size={11} strokeWidth={3} aria-hidden="true" />}
          </span>
          <span className="truncate flex-1">{allLabel} ({options.length})</span>
        </button>

        <div className="border-t border-gray-100 my-1" />

        {filteredOptions.length === 0 ? (
          <p className="text-[11px] text-gray-400 text-center py-4">
            Tidak ada {label.toLowerCase()} yang cocok.
          </p>
        ) : (
          filteredOptions.map((opt) => {
            const valStr = String(opt.value);
            const checked = selectedValues.includes(valStr);
            return (
              <button
                key={valStr}
                type="button"
                onClick={() => toggleValue(valStr)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left text-xs transition cursor-pointer ${
                  checked
                    ? 'bg-[#ECEEFF]/80 text-primary font-bold'
                    : 'text-gray-700 hover:bg-gray-50 font-medium'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                    checked
                      ? 'bg-primary border-primary text-white'
                      : 'border-gray-300 bg-white'
                  }`}
                >
                  {checked && <Check size={11} strokeWidth={3} aria-hidden="true" />}
                </span>
                <span className="truncate flex-1">{opt.label}</span>
              </button>
            );
          })
        )}
      </div>

      <div className="px-3 py-2 bg-gray-50 border-t border-gray-200 flex items-center justify-between">
        <span className="text-[11px] text-gray-500 font-medium">
          {selectedValues.length === 0
            ? 'Semua ditampilkan'
            : `${selectedValues.length} ${label.toLowerCase()} dipilih`}
        </span>
        <button
          type="button"
          onClick={closePanel}
          className="px-3 py-1 text-[11px] font-bold text-white bg-primary hover:bg-[#14195C] rounded-lg transition cursor-pointer"
        >
          Selesai
        </button>
      </div>
    </div>
  );

  return (
    <div ref={wrapperRef} className="relative inline-block">
      <button
        type="button"
        onClick={toggleOpen}
        style={supportsPopover ? { anchorName } : undefined}
        className={`inline-flex items-center gap-2 text-xs rounded-xl px-3 py-2 border transition cursor-pointer max-w-[240px] ${
          selectedValues.length > 0
            ? 'bg-[#ECEEFF] border-indigo-300 text-primary font-bold'
            : 'bg-gray-50 border-gray-200 text-gray-700 font-semibold hover:bg-gray-100'
        }`}
      >
        <span className="truncate">{buttonText}</span>
        {selectedValues.length > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-primary text-white text-[10px] font-extrabold shrink-0">
            {selectedValues.length}
          </span>
        )}
        <ChevronDown size={14} className="shrink-0 opacity-70" aria-hidden="true" />
      </button>

      {supportsPopover ? (
        <div
          ref={panelRef}
          id={popoverId}
          popover="auto"
          className="remedial-ms-popover p-0 bg-transparent border-0 overflow-visible"
          style={{ positionAnchor: anchorName }}
        >
          {panelBody}
        </div>
      ) : (
        fallbackOpen && (
          <div className="absolute left-0 top-full mt-1.5 z-40">
            {panelBody}
          </div>
        )
      )}
    </div>
  );
}

export default function CbtDaftarRemedial() {
  const stickyHeaderRef = useStickyPageHeader();
  const [loading, setLoading] = useState(true);
  const [dataset, setDataset] = useState({
    jadwals: [],
    kelasList: [],
    siswaList: [],
    sesiList: [],
    kkmByMapelId: {},
    jenisUjianOptions: [],
  });
  const [schoolName, setSchoolName] = useState(
    () => localStorage.getItem('school_name') || 'SMP IT Hidayatul Mubtadi-ien'
  );

  // Filter aktif (Kelas & Mata Pelajaran mendukung pilih beberapa sekaligus)
  const [selectedJenisUjian, setSelectedJenisUjian] = useState('all');
  const [selectedKelasIds, setSelectedKelasIds] = useState([]);
  const [selectedMapelIds, setSelectedMapelIds] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [includeBelumUjian, setIncludeBelumUjian] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [remedialData, lembRes] = await Promise.all([
        fetchCbtRemedialDataset(supabase),
        supabase.from('data_lembaga').select('nama_lembaga').limit(1).maybeSingle(),
      ]);

      setDataset(remedialData);
      if (lembRes?.data?.nama_lembaga) {
        setSchoolName(lembRes.data.nama_lembaga);
      }

      setSelectedJenisUjian((prev) => {
        if (prev !== 'all' && remedialData.jenisUjianOptions.includes(prev)) return prev;
        return remedialData.jenisUjianOptions[0] || 'all';
      });
    } catch (err) {
      console.error('Error loading Daftar Remedial CBT:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Terjadi kesalahan saat memuat daftar siswa remedial.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const matrix = useMemo(() => {
    return buildRemedialMatrix({
      jadwals: dataset.jadwals,
      kelasList: dataset.kelasList,
      siswaList: dataset.siswaList,
      sesiList: dataset.sesiList,
      kkmByMapelId: dataset.kkmByMapelId,
      jenisUjian: selectedJenisUjian,
      kelasFilter: selectedKelasIds,
      mapelFilter: selectedMapelIds,
      searchQuery,
      includeBelumUjian,
    });
  }, [
    dataset,
    selectedJenisUjian,
    selectedKelasIds,
    selectedMapelIds,
    searchQuery,
    includeBelumUjian,
  ]);

  // Bersihkan pilihan mapel yang tidak lagi tersedia bila jenis ujian berganti
  useEffect(() => {
    if (selectedMapelIds.length === 0) return;
    const validIds = new Set(matrix.allMapelColumns.map((m) => String(m.mapel_id)));
    const next = selectedMapelIds.filter((id) => validIds.has(id));
    if (next.length !== selectedMapelIds.length) {
      setSelectedMapelIds(next);
    }
  }, [selectedMapelIds, matrix.allMapelColumns]);

  const kelasOptions = useMemo(
    () =>
      matrix.allKelasRows.map((k) => ({
        value: String(k.id),
        label: `Kelas ${k.nama_kelas}`,
        shortLabel: k.nama_kelas,
      })),
    [matrix.allKelasRows]
  );

  const mapelOptions = useMemo(
    () =>
      matrix.allMapelColumns.map((m) => ({
        value: String(m.mapel_id),
        label: m.nama_mapel,
        shortLabel: m.nama_mapel,
      })),
    [matrix.allMapelColumns]
  );

  const kelasSummaryLabel = useMemo(() => {
    if (selectedKelasIds.length === 0) return 'Semua Kelas';
    return matrix.rows.map((r) => r.nama_kelas).join(', ') || 'Semua Kelas';
  }, [selectedKelasIds, matrix.rows]);

  const jenisLabelDisplay =
    selectedJenisUjian === 'all' ? 'Semua Jenis Ujian' : selectedJenisUjian;

  const handleExportExcel = () => {
    if (matrix.visibleMapelColumns.length === 0 || matrix.rows.length === 0) {
      Swal.fire('Data Kosong', 'Belum ada data jadwal ujian atau kelas untuk diekspor.', 'info');
      return;
    }

    try {
      downloadRemedialExcel({
        matrix,
        schoolName,
        jenisLabel: jenisLabelDisplay,
        kelasSummaryLabel,
        includeBelumUjian,
      });
    } catch (err) {
      console.error('Error exporting styled Excel:', err);
      Swal.fire('Gagal Ekspor', err?.message || 'Gagal membuat berkas Excel.', 'error');
    }
  };

  const printDateStr = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const hasActiveMultiFilters = selectedKelasIds.length > 0 || selectedMapelIds.length > 0;

  return (
    <div className="min-h-screen pb-16 space-y-[26px]">
      {/* Sticky Page Header (Wajib anak pertama agar -mt-4 md:-mt-8 tidak tertimpa space-y) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <ClipboardList size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 id="remedial-table-heading" className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] font-bold text-primary tracking-[-0.015em] truncate">
                Daftar Siswa Remedial
              </h1>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-0.5 truncate">
                Daftar siswa yang belum mencapai KKM mata pelajaran, diurutkan sesuai abjad per kelas.
              </p>
            </div>
          </div>

          {/* Action Hierarchy: Maksimal 1 Primary CTA Solid (Ekspor Excel), lainnya Secondary */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] leading-none font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 disabled:opacity-60 rounded-[10px] transition cursor-pointer"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>Muat Ulang</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={loading || matrix.visibleMapelColumns.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] leading-none font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 disabled:opacity-50 rounded-[10px] transition cursor-pointer"
            >
              <Printer size={15} aria-hidden="true" />
              <span>Cetak</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loading || matrix.visibleMapelColumns.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] leading-none font-bold text-white bg-primary hover:bg-indigo-900 disabled:opacity-50 rounded-[10px] shadow-xs transition cursor-pointer"
            >
              <Download size={15} aria-hidden="true" />
              <span>Ekspor Excel</span>
            </button>
          </div>
        </div>
      </header>

      <style>{`
        .remedial-ms-popover {
          margin: auto;
        }
        @supports (position-area: block-end) {
          .remedial-ms-popover {
            inset: auto;
            margin: 6px 0 0 0;
            position-area: block-end span-inline-end;
            position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
          }
        }
        @media print {
          @page {
            size: A4 landscape;
            margin: 10mm;
          }
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .remedial-print-table {
            border-collapse: collapse !important;
          }
          .remedial-print-table th,
          .remedial-print-table td {
            border: 1px solid #cbd5e1 !important;
            padding: 4px 6px !important;
            font-size: 9px !important;
            line-height: 1.3 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .remedial-print-table tr {
            break-inside: avoid;
          }
        }
      `}</style>

      {/* Kop Khusus Cetak */}
      <div className="hidden print:block text-center border-b-2 border-gray-800 pb-3 mb-3 !mt-0">
        <h2 className="text-base font-extrabold uppercase tracking-wide text-gray-900">
          {schoolName}
        </h2>
        <h3 className="text-sm font-bold uppercase text-gray-800 mt-0.5">
          Daftar Siswa Remedial Ujian CBT &mdash; {jenisLabelDisplay}
        </h3>
        <p className="text-[11px] text-gray-600 mt-1">
          Kelas: {kelasSummaryLabel} &bull; Dicetak pada {printDateStr}
          {includeBelumUjian ? ' • Menyertakan Siswa Susulan (S)' : ''}
        </p>
      </div>

      {/* 4 Kartu Ringkasan Seragam Putih (Standar SMP IT HM 4C + Golden Ratio) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 print:hidden">
        <div className="bg-white rounded-[16px] border border-gray-200 shadow-sm p-4 sm:p-[26px]">
          <p className="text-[10px] leading-[16px] font-bold text-gray-600 uppercase tracking-[0.04em]">
            Siswa Terdampak
          </p>
          <p className="text-[26px] leading-[34px] font-extrabold text-amber-800 tabular-nums mt-1.5">
            {matrix.summary.totalUniqueStudents}
          </p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Siswa unik perlu tindak lanjut</p>
        </div>

        <div className="bg-white rounded-[16px] border border-gray-200 shadow-sm p-4 sm:p-[26px]">
          <p className="text-[10px] leading-[16px] font-bold text-gray-600 uppercase tracking-[0.04em]">
            Entri Remedial (R)
          </p>
          <div className="flex items-baseline gap-2 flex-wrap mt-1.5">
            <span className="text-[26px] leading-[34px] font-extrabold text-rose-700 tabular-nums">
              {matrix.summary.totalRemedialCases}
            </span>
            {includeBelumUjian && matrix.summary.totalSusulanCases > 0 && (
              <span className="text-[13px] font-bold text-rose-700 tabular-nums">
                +{matrix.summary.totalSusulanCases} (S)
              </span>
            )}
          </div>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Total mapel di bawah KKM</p>
        </div>

        <div className="bg-white rounded-[16px] border border-gray-200 shadow-sm p-4 sm:p-[26px]">
          <p className="text-[10px] leading-[16px] font-bold text-gray-600 uppercase tracking-[0.04em]">
            Mapel Ditampilkan
          </p>
          <p className="text-[26px] leading-[34px] font-extrabold text-primary tabular-nums mt-1.5">
            {matrix.summary.totalMapelCount}
          </p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Kolom mata pelajaran aktif</p>
        </div>

        <div className="bg-white rounded-[16px] border border-gray-200 shadow-sm p-4 sm:p-[26px]">
          <p className="text-[10px] leading-[16px] font-bold text-gray-600 uppercase tracking-[0.04em]">
            Rombel Ditampilkan
          </p>
          <p className="text-[26px] leading-[34px] font-extrabold text-gray-900 tabular-nums mt-1.5">
            {matrix.summary.totalKelasCount}
          </p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Kelas pada filter aktif</p>
        </div>
      </div>

      {/* Bar Filter (Multi-pilih Kelas & Mata Pelajaran) */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 space-y-3 print:hidden">
        <div className="flex flex-col xl:flex-row gap-3 justify-between items-stretch xl:items-center">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-gray-500">
              <Filter size={14} aria-hidden="true" />
              <span>Filter:</span>
            </div>

            <select
              aria-label="Filter Jenis Ujian"
              value={selectedJenisUjian}
              onChange={(e) => setSelectedJenisUjian(e.target.value)}
              className="text-xs border border-indigo-200 rounded-xl px-3 py-2 bg-[#ECEEFF]/60 text-primary font-bold outline-none focus:ring-2 focus:ring-primary"
            >
              {dataset.jenisUjianOptions.length > 1 && (
                <option value="all">Semua Jenis Ujian</option>
              )}
              {dataset.jenisUjianOptions.map((jenis) => (
                <option key={jenis} value={jenis}>
                  Ujian: {jenis}
                </option>
              ))}
              {dataset.jenisUjianOptions.length === 0 && (
                <option value="all">Belum Ada Jadwal Ujian</option>
              )}
            </select>

            <MultiSelectFilterPopover
              label="Kelas"
              allLabel="Semua Kelas"
              options={kelasOptions}
              selectedValues={selectedKelasIds}
              onChange={setSelectedKelasIds}
              searchable={false}
            />

            <MultiSelectFilterPopover
              label="Mata Pelajaran"
              allLabel="Semua Mapel"
              options={mapelOptions}
              selectedValues={selectedMapelIds}
              onChange={setSelectedMapelIds}
              searchable={true}
            />

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#7F1D1D] bg-[#FDECEC]/80 border border-[#F5B7B1] rounded-xl px-3 py-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeBelumUjian}
                onChange={(e) => setIncludeBelumUjian(e.target.checked)}
                className="rounded text-rose-600 focus:ring-rose-500 h-4 w-4 cursor-pointer"
              />
              <span>Sertakan Belum Ujian (S)</span>
            </label>
          </div>

          <div className="relative w-full xl:w-64">
            <Search
              size={15}
              aria-hidden="true"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa..."
              aria-label="Cari nama siswa remedial"
              className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary transition"
            />
          </div>
        </div>

        {/* Chip Filter Aktif untuk Multi-Select */}
        {hasActiveMultiFilters && (
          <div className="pt-2.5 border-t border-gray-100 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-gray-500 mr-1">Filter aktif:</span>
            {selectedKelasIds.map((kId) => {
              const found = kelasOptions.find((k) => k.value === kId);
              return (
                <button
                  key={`chip-k-${kId}`}
                  type="button"
                  onClick={() => setSelectedKelasIds((prev) => prev.filter((id) => id !== kId))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ECEEFF] text-primary border border-indigo-200 text-[11px] font-bold hover:bg-indigo-100 transition cursor-pointer"
                >
                  <span>{found?.shortLabel || kId}</span>
                  <X size={11} aria-hidden="true" />
                </button>
              );
            })}
            {selectedMapelIds.map((mId) => {
              const found = mapelOptions.find((m) => m.value === mId);
              return (
                <button
                  key={`chip-m-${mId}`}
                  type="button"
                  onClick={() => setSelectedMapelIds((prev) => prev.filter((id) => id !== mId))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 border border-slate-200 text-[11px] font-bold hover:bg-slate-200 transition cursor-pointer"
                >
                  <span>{found?.label || mId}</span>
                  <X size={11} aria-hidden="true" />
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setSelectedKelasIds([]);
                setSelectedMapelIds([]);
              }}
              className="ml-auto text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
            >
              Reset Filter Pilihan
            </button>
          </div>
        )}
      </div>

      {/* Tabel Daftar Siswa Remedial (Sel Individual Berwarna per Siswa + Legenda) */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden print:border-0 print:shadow-none print:rounded-none">
        {/* Bar Legenda Warna */}
        <div className="px-4 py-2.5 bg-gray-50/80 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-gray-500">Keterangan:</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#FEF9C3] text-[#713F12] border border-[#EBD66C] font-bold">
              <span>(R)</span>
              <span className="font-semibold">Remedial (Nilai &lt; KKM)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#FDECEC] text-[#7F1D1D] border border-[#F5B7B1] font-bold">
              <span>(S)</span>
              <span className="font-semibold">Susulan (Belum Ujian)</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-slate-50 text-slate-600 border border-slate-200 font-medium italic">
              &mdash; Tuntas
            </span>
          </div>
          <span className="text-gray-400 font-medium print:hidden">
            Urut abjad A&ndash;Z per kelas (tanpa angka nilai)
          </span>
        </div>

        {loading ? (
          <div className="py-16 text-center text-gray-400 text-sm">
            <RefreshCw size={24} className="animate-spin mx-auto mb-2.5 text-primary" aria-hidden="true" />
            Memuat daftar siswa remedial dari seluruh jadwal ujian...
          </div>
        ) : matrix.visibleMapelColumns.length === 0 ? (
          <div className="py-16 text-center text-gray-500 space-y-1.5 px-4">
            <ClipboardList size={36} className="mx-auto text-gray-300" aria-hidden="true" />
            <p className="font-bold text-sm text-gray-700">Belum Ada Jadwal Ujian CBT</p>
            <p className="text-xs text-gray-500">
              Daftar siswa remedial akan otomatis terisi setelah jadwal dan hasil ujian tersedia.
            </p>
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="remedial-table-heading"
            className="overflow-auto max-h-[68vh] print:max-h-none print:overflow-visible"
          >
            <table className="w-full text-left text-xs border-separate border-spacing-0 remedial-print-table">
              <caption className="sr-only">
                Daftar Siswa Remedial Ujian CBT {jenisLabelDisplay} diurutkan berdasarkan abjad per kelas untuk setiap mata pelajaran
              </caption>
              <thead className="sticky top-0 z-20 bg-primary text-white print:static">
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 top-0 z-[25] bg-primary text-white font-bold uppercase tracking-wider px-3.5 py-3 border-b border-r border-indigo-900/40 whitespace-nowrap min-w-[96px] print:static"
                  >
                    Kelas
                  </th>
                  {matrix.visibleMapelColumns.map((mapel) => {
                    const colTotal = matrix.mapelTotals[mapel.mapel_id] || 0;
                    return (
                      <th
                        key={mapel.mapel_id}
                        scope="col"
                        className="bg-primary text-white font-bold px-3.5 py-3 border-b border-r border-indigo-900/40 align-top min-w-[215px] max-w-[270px]"
                      >
                        <div className="leading-snug text-xs text-white">
                          {mapel.nama_mapel}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5 flex-wrap print:hidden">
                          {colTotal > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 text-white border border-white/25 text-[10px] font-bold">
                              <AlertCircle size={10} aria-hidden="true" />
                              <span>{colTotal} siswa</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-100 border border-emerald-300/35 text-[10px] font-bold">
                              <CheckCircle2 size={10} aria-hidden="true" />
                              <span>Tuntas</span>
                            </span>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {matrix.rows.map((row) => {
                  const maxLen = Math.max(
                    1,
                    ...matrix.visibleMapelColumns.map(
                      (m) => (row.cellsByMapelId[m.mapel_id] || []).length
                    )
                  );

                  return Array.from({ length: maxLen }, (_, rowSlotIdx) => {
                    const isFirstSlot = rowSlotIdx === 0;
                    const isLastSlot = rowSlotIdx === maxLen - 1;
                    const bandBottomBorder = isLastSlot
                      ? 'border-b-2 border-b-indigo-300'
                      : 'border-b border-b-gray-200/80';

                    return (
                      <tr key={`${row.kelas_id}-slot-${rowSlotIdx}`}>
                        {isFirstSlot && (
                          <th
                            scope="rowgroup"
                            rowSpan={maxLen}
                            className="sticky left-0 z-10 bg-[#ECEEFF] text-[#1E257F] font-extrabold px-3.5 py-3 border-b-2 border-b-indigo-300 border-r border-r-indigo-200 whitespace-nowrap align-middle text-center print:static"
                          >
                            <div className="text-sm font-black leading-tight">
                              {row.nama_kelas}
                            </div>
                            <div className="text-[10.5px] font-semibold text-indigo-700/85 mt-1 print:hidden">
                              {row.total_remedial_unik > 0
                                ? `${row.total_remedial_unik} siswa`
                                : 'Tuntas'}
                            </div>
                          </th>
                        )}

                        {matrix.visibleMapelColumns.map((mapel) => {
                          const students = row.cellsByMapelId[mapel.mapel_id] || [];

                          if (students.length === 0) {
                            if (!isFirstSlot) return null;
                            return (
                              <td
                                key={`${row.kelas_id}-${mapel.mapel_id}-tuntas`}
                                rowSpan={maxLen}
                                className="px-3 py-2.5 bg-slate-50/70 text-slate-400 italic text-center align-middle border-b-2 border-b-indigo-300 border-r border-r-gray-200"
                              >
                                &mdash; Tuntas
                              </td>
                            );
                          }

                          const st = students[rowSlotIdx];
                          if (!st) {
                            return (
                              <td
                                key={`${row.kelas_id}-${mapel.mapel_id}-empty-${rowSlotIdx}`}
                                className={`px-3 py-2 bg-white border-r border-r-gray-200 ${bandBottomBorder}`}
                              >
                                &nbsp;
                              </td>
                            );
                          }

                          const isSusulan = st.reason === 'susulan';
                          return (
                            <td
                              key={`${row.kelas_id}-${mapel.mapel_id}-${st.siswa_id}`}
                              className={`px-3 py-2 border-r ${
                                isSusulan
                                  ? 'bg-[#FDECEC] text-[#7F1D1D] border-r-[#F5B7B1]'
                                  : 'bg-[#FEF9C3] text-[#713F12] border-r-[#EBD66C]'
                              } ${
                                isLastSlot
                                  ? 'border-b-2 border-b-indigo-300'
                                  : isSusulan
                                  ? 'border-b border-b-[#F5B7B1]/80'
                                  : 'border-b border-b-[#EBD66C]/80'
                              }`}
                            >
                              <div className="flex items-start gap-1.5 leading-snug">
                                <span
                                  className={`font-bold tabular-nums shrink-0 min-w-[1.25rem] ${
                                    isSusulan ? 'text-rose-500/80' : 'text-[#A16207]'
                                  }`}
                                >
                                  {rowSlotIdx + 1}.
                                </span>
                                <span className="font-semibold">
                                  {st.nama}{' '}
                                  <span
                                    className={`font-extrabold ${
                                      isSusulan ? 'text-rose-700' : 'text-[#854D0E]'
                                    }`}
                                  >
                                    {isSusulan ? '(S)' : '(R)'}
                                  </span>
                                </span>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  });
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
