import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { Mail, RefreshCw, Search, Filter, ArrowDownUp } from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function DataSurat() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataSurat, setDataSurat] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  
  // Filters and Sorts
  const [filterJenis, setFilterJenis] = useState('');
  const [filterTahun, setFilterTahun] = useState('');
  const [sortOrder, setSortOrder] = useState('terbaru');

  useEffect(() => {
    fetchTableData();
  }, []);

  const fetchTableData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_surat')
        .select('*');

      if (error) throw error;
      
      const { data: dataSiswa } = await supabase.from('data_siswa').select('nipd, nama, id');
      const mapSiswa = {};
      if (dataSiswa) {
        dataSiswa.forEach(s => {
          if (s.nipd) mapSiswa[s.nipd] = s.nama;
          mapSiswa[s.id] = s.nama;
        });
      }
      
      const mappedData = (data || []).map(item => ({
        ...item,
        nama_siswa: mapSiswa[item.nipd] || item.nipd || '-'
      }));

      setDataSurat(mappedData);
    } catch (err) {
      console.error(err);
      Swal.fire('Error', 'Gagal memuat data surat', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Get unique years
  const availableYears = [...new Set(dataSurat.map(item => item.tahun))].sort().reverse();

  // Filter and Sort Data
  let processedData = dataSurat.filter(item => {
    const term = searchTerm.toLowerCase();
    const noSurat = item.meta_data?.no_surat?.toLowerCase() || '';
    const nama = item.nama_siswa?.toLowerCase() || '';
    const matchSearch = noSurat.includes(term) || nama.includes(term);
    
    const matchJenis = filterJenis ? item.jenis_surat === filterJenis : true;
    const matchTahun = filterTahun ? item.tahun.toString() === filterTahun : true;

    return matchSearch && matchJenis && matchTahun;
  });

  processedData = processedData.sort((a, b) => {
    if (sortOrder === 'terbaru') {
      return new Date(b.created_at) - new Date(a.created_at);
    } else if (sortOrder === 'terlama') {
      return new Date(a.created_at) - new Date(b.created_at);
    } else if (sortOrder === 'nourut_asc') {
      return a.nomor_urut - b.nomor_urut;
    } else if (sortOrder === 'nourut_desc') {
      return b.nomor_urut - a.nomor_urut;
    }
    return 0;
  });

  return (
    <div className="space-y-[26px]">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Mail size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Referensi Data Surat
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Daftar seluruh surat yang pernah diterbitkan sebagai acuan nomor surat ({processedData.length} surat).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-[10px]">
            <button
              onClick={fetchTableData}
              disabled={isLoading}
              className="bg-white border border-gray-200 text-gray-700 px-[16px] py-[10px] rounded-[10px] font-bold hover:bg-gray-50 transition flex items-center gap-[6px] text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>
      </header>

      {/* Filter & Search Card */}
      <div className="bg-white p-[16px] rounded-[16px] shadow-sm border border-gray-200 flex flex-col lg:flex-row gap-[16px] justify-between items-center">
        <div className="flex-1 w-full lg:w-1/3 relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nomor surat atau nama siswa..."
            className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-[13px] font-medium transition text-gray-800"
          />
        </div>

        <div className="flex w-full lg:w-auto gap-[10px] flex-wrap">
          <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-[10px] px-3 py-2 flex-1 min-w-[140px]">
            <Filter size={14} className="text-gray-400 shrink-0" />
            <select value={filterJenis} onChange={e => setFilterJenis(e.target.value)} className="w-full bg-transparent outline-none text-xs font-semibold text-gray-700 cursor-pointer">
              <option value="">Semua Jenis</option>
              <option value="TAGIHAN">Tagihan Siswa</option>
              <option value="PENERIMAAN">Penerimaan</option>
              <option value="PINDAH">Pindah</option>
              <option value="KELULUSAN">Kelulusan</option>
            </select>
          </div>

          <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-[10px] px-3 py-2 flex-1 min-w-[120px]">
            <Filter size={14} className="text-gray-400 shrink-0" />
            <select value={filterTahun} onChange={e => setFilterTahun(e.target.value)} className="w-full bg-transparent outline-none text-xs font-semibold text-gray-700 cursor-pointer">
              <option value="">Semua Tahun</option>
              {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-[10px] px-3 py-2 flex-1 min-w-[160px]">
            <ArrowDownUp size={14} className="text-gray-400 shrink-0" />
            <select value={sortOrder} onChange={e => setSortOrder(e.target.value)} className="w-full bg-transparent outline-none text-xs font-semibold text-gray-700 cursor-pointer">
              <option value="terbaru">Tanggal (Terbaru)</option>
              <option value="terlama">Tanggal (Terlama)</option>
              <option value="nourut_desc">No. Urut (Tertinggi)</option>
              <option value="nourut_asc">No. Urut (Terendah)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Table (Pola 1 Sticky Header) */}
      <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nomor Surat</th>
              <th className="px-[16px] py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Tipe Surat</th>
              <th className="px-[16px] py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Tahun</th>
              <th className="px-[16px] py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">No. Urut</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Ditujukan / Nama Siswa</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Tanggal Dicetak</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-[13px]">
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-44 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-5 w-20 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-4 w-12 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-4 w-10 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-40 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse" /></td>
                </tr>
              ))
            ) : processedData.length === 0 ? (
              <tr>
                <td colSpan="6" className="px-6 py-12 text-center text-gray-500 font-medium">
                  Data surat tidak ditemukan.
                </td>
              </tr>
            ) : (
              processedData.map((item, idx) => (
                <tr key={item.id || idx} className="hover:bg-slate-50 transition-colors">
                  <td className="px-[16px] py-3 font-bold text-gray-800 font-mono text-xs">{item.meta_data?.no_surat || '-'}</td>
                  <td className="px-[16px] py-3 text-center">
                    <span className={`inline-flex px-[10px] py-[4px] rounded-full text-[11px] font-bold border ${
                      item.jenis_surat === 'TAGIHAN'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : item.jenis_surat === 'KELULUSAN'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-primaryContainer text-primary border-indigo-200'
                    }`}>
                      {item.jenis_surat}
                    </span>
                  </td>
                  <td className="px-[16px] py-3 text-gray-600 font-semibold text-center tabular-nums">{item.tahun}</td>
                  <td className="px-[16px] py-3 text-gray-600 font-semibold text-center tabular-nums">{item.nomor_urut}</td>
                  <td className="px-[16px] py-3 text-gray-700 font-medium">{item.nama_siswa}</td>
                  <td className="px-[16px] py-3 text-gray-600">{item.meta_data?.tgl_surat || '-'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
