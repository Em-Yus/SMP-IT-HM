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
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';

const CARDS_PER_PAGE = 12; // 2 kolom x 6 baris (ukuran 8,5 x 4 cm pada A4 Portrait)

const chunkArray = (arr, size) => {
  const pages = [];
  for (let i = 0; i < arr.length; i += size) {
    pages.push(arr.slice(i, i + size));
  }
  return pages;
};

export default function KartuSampulRapor() {
  const [dataKelas, setDataKelas] = useState([]);
  const [allSiswa, setAllSiswa] = useState([]);
  const [selectedKelas, setSelectedKelas] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [frameStyle, setFrameStyle] = useState('double'); // 'double' | 'single'
  const [isLoading, setIsLoading] = useState(true);
  const [isAdminOrAllKelas, setIsAdminOrAllKelas] = useState(false);

  const fetchData = async () => {
    setIsLoading(true);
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
          const waliKelas = kelasList.filter((k) => String(k.wali_kelas_id) === String(userObj.id));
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

      const defaultKelas = kelasList.length > 0 ? kelasList[0].nama_kelas : '';
      setSelectedKelas(defaultKelas);

      const initialSiswa = defaultKelas
        ? siswaList.filter((s) => s.kelas === defaultKelas)
        : siswaList;
      setSelectedIds(new Set(initialSiswa.map((s) => s.id)));
    } catch (err) {
      console.error(err);
      Swal.fire('Error', `Gagal memuat data siswa: ${err.message || 'kesalahan jaringan'}`, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Siswa sesuai filter kelas
  const kelasSiswaList = useMemo(() => {
    if (!selectedKelas || selectedKelas === 'SEMUA') return allSiswa;
    return allSiswa.filter((s) => s.kelas === selectedKelas);
  }, [allSiswa, selectedKelas]);

  // Siswa sesuai filter kelas + pencarian (untuk daftar pilih di kiri)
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

  // Siswa yang akan dicetak (terpilih di dalam filter kelas aktif)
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
      Swal.fire('Perhatian', 'Pilih minimal 1 siswa terlebih dahulu sebelum mencetak.', 'warning');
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
    <div>
      {/* HEADER & CONTROLS (Hanya tampil di layar) */}
      <div className="no-print">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
          <div>
            <h2 className="text-2xl font-bold text-primary flex items-center gap-2">
              <CreditCard className="text-primary" /> Cetak Kartu Sampul Rapor
            </h2>
            <p className="text-gray-500 text-sm mt-1">
              Cetak label nama sampul rapor berisi Nama, NISN, dan NIPD dengan ukuran presisi{' '}
              <strong>8,5 &times; 4 cm</strong> (12 kartu / lembar A4).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <button
              type="button"
              onClick={fetchData}
              disabled={isLoading}
              className="px-4 py-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-semibold text-sm flex items-center gap-2 transition"
            >
              <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} /> Muat Ulang
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={isLoading || selectedSiswaList.length === 0}
              className="flex-1 md:flex-none bg-primary hover:bg-blue-900 disabled:bg-gray-400 text-white px-5 py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 shadow-md transition"
            >
              <Printer size={17} /> Cetak Kartu ({selectedSiswaList.length})
            </button>
          </div>
        </div>

        {/* FILTER BAR */}
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 mb-6 flex flex-col lg:flex-row gap-4 items-stretch lg:items-end">
          <div className="w-full lg:w-56">
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Pilih Kelas</label>
            <select
              value={selectedKelas}
              onChange={(e) => handleKelasChange(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm font-semibold"
            >
              {isAdminOrAllKelas && <option value="SEMUA">Semua Kelas Aktif</option>}
              {dataKelas.map((k) => (
                <option key={k.id} value={k.nama_kelas}>
                  Kelas {k.nama_kelas}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full lg:w-60">
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Gaya Bingkai</label>
            <select
              value={frameStyle}
              onChange={(e) => setFrameStyle(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm font-semibold"
            >
              <option value="double">Bingkai Garis Ganda (Resmi)</option>
              <option value="single">Bingkai Garis Tunggal (Minimalis)</option>
            </select>
          </div>

          <div className="flex-1">
            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Cari Siswa</label>
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NISN, atau NIPD..."
                className="w-full pl-9 pr-3 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none text-sm"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 rounded-lg shrink-0">
            <Scissors size={15} className="text-indigo-600 shrink-0" />
            <span>
              {selectedSiswaList.length} kartu &bull; {printPages.length} lembar A4 (8,5 &times; 4 cm)
            </span>
          </div>
        </div>

        {isLoading ? (
          <div className="bg-white p-12 rounded-xl border border-gray-100 text-center text-gray-500">
            <RefreshCw size={28} className="animate-spin mx-auto text-primary mb-2" />
            <p className="text-sm font-medium">Memuat data siswa...</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* PANEL PILIH SISWA */}
            <div className="xl:col-span-4 bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="p-4 border-b border-gray-100 bg-gray-50/70 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-gray-700 text-sm">
                  <Users size={16} className="text-primary" />
                  <span>Pilih Siswa ({selectedSiswaList.length}/{kelasSiswaList.length})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSelectAllVisible}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition"
                  >
                    Pilih Semua
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAllVisible}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold bg-gray-100 text-gray-600 hover:bg-gray-200 transition"
                  >
                    Kosongkan
                  </button>
                </div>
              </div>

              <div className="max-h-[540px] overflow-y-auto divide-y divide-gray-100 scrollbar-custom">
                {visibleSiswaList.length === 0 ? (
                  <div className="p-8 text-center text-sm text-gray-400">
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
                        className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition hover:bg-indigo-50/40 ${
                          checked ? 'bg-indigo-50/30' : 'bg-white'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare size={18} className="text-primary shrink-0" />
                        ) : (
                          <Square size={18} className="text-gray-300 shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-gray-800 truncate">{s.nama}</div>
                          <div className="text-[11px] text-gray-500">
                            NISN: {s.nisn || '-'} &bull; NIPD: {s.nipd || '-'}
                          </div>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-gray-100 text-gray-600 shrink-0">
                          {s.kelas}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* PREVIEW LEMBAR CETAK A4 */}
            <div className="xl:col-span-8 bg-gray-100 rounded-xl border border-gray-200 p-4 sm:p-6 overflow-x-auto">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                <span className="font-bold text-gray-700">
                  Pratinjau Lembar Cetak A4 (Skala Asli 8,5 &times; 4 cm per Kartu)
                </span>
                <span>Tips cetak: pastikan skala cetak di browser = <strong>100% (Default)</strong> &amp; ukuran kertas <strong>A4</strong>.</span>
              </div>

              {printPages.length === 0 ? (
                <div className="bg-white rounded-xl p-12 text-center text-gray-400 border border-dashed border-gray-300">
                  Pilih minimal 1 siswa di panel sebelah kiri untuk menampilkan pratinjau kartu.
                </div>
              ) : (
                <div className="flex flex-col items-center gap-6">
                  {printPages.map((pageCards, pIdx) => (
                    <div key={`prev-page-${pIdx}`} className="w-full flex flex-col items-center">
                      <div className="text-[11px] font-semibold text-gray-500 mb-1.5">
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
            </div>
          </div>
        )}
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
