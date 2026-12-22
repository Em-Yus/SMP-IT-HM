import { useState, useEffect, useMemo } from 'react';
import {
  Printer,
  Search,
  CheckSquare,
  Square,
  Users,
  RefreshCw,
  CreditCard,
  Scissors,
  X,
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

const CARDS_PER_PAGE = 12; // 2 kolom x 6 baris (ukuran 8,5 x 4 cm pada A4 Portrait)

const chunkArray = (arr, size) => {
  const pages = [];
  for (let i = 0; i < arr.length; i += size) {
    pages.push(arr.slice(i, i + size));
  }
  return pages;
};

export default function KartuSampulRapor() {
  const stickyHeaderRef = useStickyPageHeader();

  const [dataKelas, setDataKelas] = useState([]);
  const [allSiswa, setAllSiswa] = useState([]);
  const [selectedKelas, setSelectedKelas] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [frameStyle, setFrameStyle] = useState('double'); // 'double' | 'single'
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAdminOrAllKelas, setIsAdminOrAllKelas] = useState(false);

  const fetchData = async ({ silent = false } = {}) => {
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      const [kelasRes, siswaRes] = await Promise.all([
        supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true }),
        supabase
          .from('data_siswa')
          .select('id, nama, nisn, nipd, kelas, status_keaktifan')
          .eq('status_keaktifan', 'Aktif')
          .order('kelas', { ascending: true })
          .order('nama', { ascending: true }),
      ]);

      if (kelasRes.error) throw kelasRes.error;
      if (siswaRes.error) throw siswaRes.error;

      let kelasList = kelasRes.data || [];
      const userSession = localStorage.getItem('user_guru');
      const userPerms = localStorage.getItem('user_permissions');
      const permissions = userPerms ? JSON.parse(userPerms) : [];

      let canSeeAll = permissions.includes('*') || permissions.includes('/kartu-siswa');
      if (userSession) {
        const userObj = JSON.parse(userSession);
        if (userObj?.role === 'admin') canSeeAll = true;
        if (!canSeeAll && userObj?.id) {
          const waliKelas = kelasList.filter(
            (k) => String(k.wali_kelas_id) === String(userObj.id)
          );
          if (waliKelas.length > 0) {
            kelasList = waliKelas;
          }
        }
      }

      const allowedKelasNames = new Set(kelasList.map((k) => k.nama_kelas));
      const siswaList = (siswaRes.data || []).filter((s) =>
        canSeeAll ? true : allowedKelasNames.has(s.kelas)
      );

      setIsAdminOrAllKelas(canSeeAll);
      setDataKelas(kelasList);
      setAllSiswa(siswaList);

      const defaultKelas =
        selectedKelas && (selectedKelas === 'SEMUA' || allowedKelasNames.has(selectedKelas))
          ? selectedKelas
          : kelasList.length > 0
            ? kelasList[0].nama_kelas
            : '';
      setSelectedKelas(defaultKelas);

      const initialSiswa =
        defaultKelas && defaultKelas !== 'SEMUA'
          ? siswaList.filter((s) => s.kelas === defaultKelas)
          : siswaList;
      setSelectedIds(new Set(initialSiswa.map((s) => s.id)));
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal memuat data siswa.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData({ silent: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const kelasSiswaList = useMemo(() => {
    if (!selectedKelas || selectedKelas === 'SEMUA') return allSiswa;
    return allSiswa.filter((s) => s.kelas === selectedKelas);
  }, [allSiswa, selectedKelas]);

  const visibleSiswaList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return kelasSiswaList;
    return kelasSiswaList.filter(
      (s) =>
        String(s.nama || '').toLowerCase().includes(q) ||
        String(s.nipd || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q)
    );
  }, [kelasSiswaList, searchQuery]);

  const selectedSiswaList = useMemo(
    () => kelasSiswaList.filter((s) => selectedIds.has(s.id)),
    [kelasSiswaList, selectedIds]
  );

  const printPages = useMemo(
    () => chunkArray(selectedSiswaList, CARDS_PER_PAGE),
    [selectedSiswaList]
  );

  const handleKelasChange = (nextKelas) => {
    setSelectedKelas(nextKelas);
    setSearchQuery('');
    const nextList =
      !nextKelas || nextKelas === 'SEMUA'
        ? allSiswa
        : allSiswa.filter((s) => s.kelas === nextKelas);
    setSelectedIds(new Set(nextList.map((s) => s.id)));
  };

  const toggleStudent = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleSiswaList.forEach((s) => next.add(s.id));
      return next;
    });
  };

  const handleClearAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleSiswaList.forEach((s) => next.delete(s.id));
      return next;
    });
  };

  const handlePrint = () => {
    if (selectedSiswaList.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Perhatian',
        text: 'Pilih minimal 1 siswa terlebih dahulu sebelum mencetak.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    window.print();
  };

  const renderCard = (siswa) => {
    const namaUpper = String(siswa?.nama || '-').toUpperCase();
    const isLongName = namaUpper.length > 26;
    return (
      <div
        key={siswa.id}
        className={`sampul-card ${frameStyle === 'double' ? 'sampul-card-double' : 'sampul-card-single'}`}
      >
        <div className="sampul-card-inner">
          <div className="sampul-label-top">NAMA PESERTA DIDIK</div>
          <div className={`sampul-nama ${isLongName ? 'sampul-nama-compact' : ''}`}>
            {namaUpper}
          </div>
          <div className="sampul-divider" />
          <table className="sampul-meta-table">
            <tbody>
              <tr>
                <td className="sampul-meta-key">NISN</td>
                <td className="sampul-meta-sep">:</td>
                <td className="sampul-meta-val">{siswa?.nisn || '-'}</td>
              </tr>
              <tr>
                <td className="sampul-meta-key">NIPD</td>
                <td className="sampul-meta-sep">:</td>
                <td className="sampul-meta-val">{siswa?.nipd || '-'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-full bg-bgSoft">
      {/* HEADER & CONTROLS (Hanya tampil di layar) */}
      <div className="no-print">
        {/* Sticky Page Header (Standar SMP IT HM 4B) */}
        <header
          ref={stickyHeaderRef}
          className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
        >
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <CreditCard className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                  Kartu Sampul Rapor
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                  Cetak label Nama, NISN, dan NIPD ukuran presisi 8,5 &times; 4 cm (12 kartu/A4)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => fetchData({ silent: true })}
                disabled={isLoading || isRefreshing}
                aria-busy={isRefreshing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`}
                  aria-hidden="true"
                />
                <span>{isRefreshing ? 'Memuat...' : 'Muat Ulang'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrint}
                disabled={isLoading || selectedSiswaList.length === 0}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Cetak Kartu ({selectedSiswaList.length})</span>
              </button>
            </div>
          </div>
        </header>

        <div className="space-y-6 pb-8">
          {/* KPI Seragam Putih */}
          <section
            aria-label="Ringkasan kartu sampul rapor"
            className="grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Kartu Terpilih
              </p>
              <p className="mt-1.5 text-2xl font-extrabold text-primary tabular-nums">
                {isLoading ? '—' : selectedSiswaList.length}
                {!isLoading && (
                  <span className="text-xs font-semibold text-gray-500 ml-1">
                    / {kelasSiswaList.length} siswa
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs text-gray-600 truncate">
                {selectedKelas === 'SEMUA'
                  ? 'Semua Kelas Aktif'
                  : selectedKelas
                    ? `Kelas ${selectedKelas}`
                    : 'Belum ada kelas'}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Estimasi Lembar A4
              </p>
              <p className="mt-1.5 text-2xl font-extrabold text-gray-900 tabular-nums">
                {isLoading ? '—' : `${printPages.length} Lembar`}
              </p>
              <p className="mt-1 text-xs text-gray-600">Tata letak 2 kolom &times; 6 baris (12/hal)</p>
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Ukuran &amp; Bingkai
              </p>
              <p className="mt-1.5 text-lg sm:text-xl font-extrabold text-emerald-700 tabular-nums">
                8,5 &times; 4 cm
              </p>
              <p className="mt-1 text-xs text-gray-600">
                {frameStyle === 'double'
                  ? 'Bingkai Garis Ganda (Resmi)'
                  : 'Bingkai Garis Tunggal (Minimalis)'}
              </p>
            </div>
          </section>

          {/* FILTER BAR */}
          <section
            aria-label="Filter kartu sampul rapor"
            className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
              <div className="lg:col-span-3">
                <label
                  htmlFor="ksr-filter-kelas"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Pilih Kelas
                </label>
                <select
                  id="ksr-filter-kelas"
                  value={selectedKelas}
                  onChange={(e) => handleKelasChange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
                >
                  {isAdminOrAllKelas && <option value="SEMUA">Semua Kelas Aktif</option>}
                  {dataKelas.map((k) => (
                    <option key={k.id} value={k.nama_kelas}>
                      Kelas {k.nama_kelas}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-4">
                <label
                  htmlFor="ksr-filter-bingkai"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Gaya Bingkai
                </label>
                <select
                  id="ksr-filter-bingkai"
                  value={frameStyle}
                  onChange={(e) => setFrameStyle(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
                >
                  <option value="double">Bingkai Garis Ganda (Resmi)</option>
                  <option value="single">Bingkai Garis Tunggal (Minimalis)</option>
                </select>
              </div>

              <div className="sm:col-span-2 lg:col-span-5">
                <label
                  htmlFor="ksr-search-siswa"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Cari Siswa
                </label>
                <search className="relative">
                  <Search
                    className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="ksr-search-siswa"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama, NISN, atau NIPD..."
                    className="w-full min-h-[42px] pl-9 pr-8 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-xs sm:text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </search>
              </div>
            </div>
          </section>

          {isLoading ? (
            <div
              className="grid grid-cols-1 xl:grid-cols-12 gap-6"
              aria-busy="true"
              aria-label="Memuat data siswa"
            >
              <div className="xl:col-span-4 rounded-2xl bg-white border border-gray-200 p-4 space-y-3">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="h-12 rounded-xl bg-gray-100 animate-pulse" />
                ))}
              </div>
              <div className="xl:col-span-8 rounded-2xl bg-white border border-gray-200 p-6">
                <div className="h-[420px] rounded-xl bg-gray-100 animate-pulse" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* PANEL PILIH SISWA */}
              <section
                aria-label="Daftar pilihan siswa"
                className="xl:col-span-4 bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden"
              >
                <div className="px-4 py-3.5 border-b border-gray-100 bg-bgSoft/70 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-gray-800 text-sm">
                    <Users className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span className="tabular-nums">
                      Pilih Siswa ({selectedSiswaList.length}/{kelasSiswaList.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAllVisible}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold bg-primaryContainer text-primary hover:bg-primaryContainer/80 transition"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAllVisible}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold bg-gray-100 text-gray-600 hover:bg-gray-200 transition"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                <div className="max-h-[560px] overflow-y-auto divide-y divide-gray-100">
                  {visibleSiswaList.length === 0 ? (
                    <div className="p-8 text-center text-xs sm:text-sm text-gray-500">
                      Tidak ada siswa yang sesuai filter.
                    </div>
                  ) : (
                    visibleSiswaList.map((s) => {
                      const checked = selectedIds.has(s.id);
                      return (
                        <button
                          type="button"
                          key={s.id}
                          onClick={() => toggleStudent(s.id)}
                          className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition hover:bg-primaryContainer/30 ${
                            checked ? 'bg-primaryContainer/20' : 'bg-white'
                          }`}
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                          ) : (
                            <Square className="w-4 h-4 text-gray-300 shrink-0" aria-hidden="true" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-gray-900 truncate">{s.nama}</div>
                            <div className="text-[11px] text-gray-500 tabular-nums">
                              NISN: {s.nisn || '-'} &bull; NIPD: {s.nipd || '-'}
                            </div>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 shrink-0">
                            {s.kelas}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>

              {/* PREVIEW LEMBAR CETAK A4 */}
              <section
                aria-label="Pratinjau lembar cetak A4"
                className="xl:col-span-8 bg-gray-100 rounded-2xl border border-gray-200 p-4 sm:p-6 overflow-x-auto"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                  <span className="font-bold text-gray-800 flex items-center gap-1.5">
                    <Scissors className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Pratinjau Lembar Cetak A4 (Skala Asli 8,5 &times; 4 cm per Kartu)</span>
                  </span>
                  <span>
                    Tips cetak: skala browser = <strong>100% (Default)</strong> &amp; kertas{' '}
                    <strong>A4</strong>.
                  </span>
                </div>

                {printPages.length === 0 ? (
                  <div className="bg-white rounded-xl p-12 text-center text-gray-500 border border-dashed border-gray-300 text-sm">
                    Pilih minimal 1 siswa di panel sebelah kiri untuk menampilkan pratinjau kartu.
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-6">
                    {printPages.map((pageCards, pIdx) => (
                      <div key={`prev-page-${pIdx}`} className="w-full flex flex-col items-center">
                        <div className="text-[11px] font-bold text-gray-600 mb-1.5 tabular-nums">
                          Lembar {pIdx + 1} dari {printPages.length} ({pageCards.length} kartu)
                        </div>
                        <div className="sampul-a4-sheet shadow-lg border border-gray-300">
                          <div className="sampul-card-grid">
                            {pageCards.map((siswa) => renderCard(siswa))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      {/* AREA CETAK KHUSUS PRINT */}
      <div id="sampulPrintSheets" className="hidden print:block bg-white">
        {printPages.map((pageCards, pIdx) => (
          <div key={`print-page-${pIdx}`} className="sampul-a4-sheet">
            <div className="sampul-card-grid">
              {pageCards.map((siswa) => renderCard(siswa))}
            </div>
          </div>
        ))}
      </div>

      <style>{`
        .sampul-a4-sheet {
          width: 210mm;
          min-height: 297mm;
          background: #ffffff;
          padding: 13.5mm 16mm;
          box-sizing: border-box;
          font-family: 'AmiriArabic', Arial, Helvetica, sans-serif;
          color: #000000;
        }

        .sampul-card-grid {
          display: grid;
          grid-template-columns: repeat(2, 8.5cm);
          column-gap: 0.8cm;
          row-gap: 0.6cm;
          justify-content: center;
          align-content: start;
        }

        .sampul-card {
          width: 8.5cm;
          height: 4cm;
          box-sizing: border-box;
          background: #ffffff;
          border: 1.25px solid #000000;
          padding: 2mm;
          display: flex;
          align-items: stretch;
          justify-content: stretch;
          overflow: hidden;
          page-break-inside: avoid;
          break-inside: avoid;
        }

        .sampul-card-double .sampul-card-inner {
          border: 1px solid #1f2937;
          padding: 2.2mm 3.5mm;
        }

        .sampul-card-single .sampul-card-inner {
          border: none;
          padding: 2.5mm 3.5mm;
        }

        .sampul-card-inner {
          width: 100%;
          height: 100%;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
        }

        .sampul-label-top {
          font-size: 6.5pt;
          font-weight: 600;
          letter-spacing: 0.1em;
          color: #4b5563;
          margin-bottom: 1.2mm;
          line-height: 1;
        }

        .sampul-nama {
          font-size: 11pt;
          font-weight: 700;
          line-height: 1.2;
          color: #000000;
          word-break: break-word;
          max-width: 100%;
        }

        .sampul-nama-compact {
          font-size: 9.5pt;
          line-height: 1.15;
        }

        .sampul-divider {
          width: 85%;
          border-bottom: 1px solid #111827;
          margin: 2mm 0 1.8mm 0;
        }

        .sampul-meta-table {
          border-collapse: collapse;
          margin: 0 auto;
          font-size: 9.2pt;
          line-height: 1.3;
          color: #000000;
        }

        .sampul-meta-key {
          text-align: left;
          font-weight: 600;
          padding: 0 4px 0 0;
        }

        .sampul-meta-sep {
          text-align: center;
          padding: 0 4px 0 0;
        }

        .sampul-meta-val {
          text-align: left;
          font-weight: 500;
          letter-spacing: 0.02em;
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
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .no-print,
          .no-print * {
            display: none !important;
          }

          #sampulPrintSheets {
            display: block !important;
            width: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
          }

          #sampulPrintSheets .sampul-a4-sheet {
            width: 210mm !important;
            height: 297mm !important;
            min-height: 297mm !important;
            margin: 0 !important;
            box-shadow: none !important;
            border: none !important;
            break-after: page;
            page-break-after: always;
          }

          #sampulPrintSheets .sampul-a4-sheet:last-child {
            break-after: auto;
            page-break-after: auto;
          }
        }
      `}</style>
    </div>
  );
}
