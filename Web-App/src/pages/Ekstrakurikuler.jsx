import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { Tent, Plus, RefreshCw, Trash2, Edit, Users, Filter, Printer, Search, Calendar } from 'lucide-react';
import Swal from 'sweetalert2';
import EkskulFormModal from '../components/EkskulFormModal';
import AnggotaEkskulModal from '../components/AnggotaEkskulModal';
import CetakAnggotaEkskulModal from '../components/CetakAnggotaEkskulModal';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function Ekstrakurikuler() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataEkskul, setDataEkskul] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isAnggotaOpen, setIsAnggotaOpen] = useState(false);
  const [isCetakOpen, setIsCetakOpen] = useState(false);
  const [selectedEkskul, setSelectedEkskul] = useState(null);

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const initialTA = currentMonth >= 7 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const initialSem = currentMonth >= 7 ? 'Ganjil' : 'Genap';

  const [filterTA, setFilterTA] = useState(initialTA);
  const [filterSemester, setFilterSemester] = useState(initialSem);
  
  // For dropdown options
  const [availableTA, setAvailableTA] = useState([initialTA]);

  const fetchEkskul = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_ekskul')
        .select('*')
        .eq('tahun_ajaran', filterTA)
        .eq('semester', filterSemester)
        .order('nama_ekskul', { ascending: true });

      if (error) throw error;
      
      // Hitung jumlah anggota untuk setiap ekskul
      const ekskulList = data || [];
      if (ekskulList.length > 0) {
        const ekskulIds = ekskulList.map(e => e.id);
        const { data: anggota, error: errAnggota } = await supabase
          .from('anggota_ekskul')
          .select('ekskul_id')
          .in('ekskul_id', ekskulIds);
        
        if (!errAnggota && anggota) {
          const counts = {};
          anggota.forEach(a => {
            counts[a.ekskul_id] = (counts[a.ekskul_id] || 0) + 1;
          });
          
          ekskulList.forEach(e => {
            e.jumlah_anggota = counts[e.id] || 0;
          });
        }
      }
      
      setDataEkskul(ekskulList);
      
      // Fetch available Tahun Ajaran to populate the dropdown
      const { data: taData } = await supabase.from('data_ekskul').select('tahun_ajaran');
      if (taData) {
        const uniqueTA = [...new Set(taData.map(item => item.tahun_ajaran).filter(Boolean))].sort().reverse();
        if (uniqueTA.length > 0) {
          if (!uniqueTA.includes(initialTA)) uniqueTA.unshift(initialTA);
          setAvailableTA(uniqueTA);
        }
      }
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data ekstrakurikuler' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchEkskul();
  }, [filterTA, filterSemester]);

  const handleAdd = () => {
    setSelectedEkskul(null);
    setIsFormOpen(true);
  };

  const handleEdit = (ekskul) => {
    setSelectedEkskul(ekskul);
    setIsFormOpen(true);
  };

  const handleAnggota = (ekskul) => {
    setSelectedEkskul(ekskul);
    setIsAnggotaOpen(true);
  };

  const handleCetak = (ekskul) => {
    setSelectedEkskul(ekskul);
    setIsCetakOpen(true);
  };

  const handleDelete = async (id, nama) => {
    const result = await Swal.fire({
      title: 'Hapus Ekskul?',
      text: `Menghapus ekstrakurikuler ${nama} juga akan menghapus data anggotanya pada semester ini. Lanjutkan?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, Hapus!'
    });

    if (result.isConfirmed) {
      Swal.fire({ title: 'Menghapus...', allowOutsideClick: false, didOpen: () => { Swal.showLoading(); } });
      try {
        const { error } = await supabase.from('data_ekskul').delete().eq('id', id);
        if (error) throw error;
        
        Swal.fire('Terhapus!', 'Data ekstrakurikuler berhasil dihapus.', 'success');
        fetchEkskul();
      } catch (err) {
        console.error(err);
        Swal.fire('Gagal', 'Terjadi kesalahan saat menghapus data.', 'error');
      }
    }
  };

  // Filtered by search term
  const filteredEkskul = dataEkskul.filter(item => {
    const q = searchTerm.toLowerCase();
    const matchNama = (item.nama_ekskul || '').toLowerCase().includes(q);
    const matchPembina = (item.pembina_nama || '').toLowerCase().includes(q);
    const matchHari = (item.hari_pelaksanaan || '').toLowerCase().includes(q);
    return matchNama || matchPembina || matchHari;
  });

  const totalAnggotaKeseluruhan = dataEkskul.reduce((acc, curr) => acc + (curr.jumlah_anggota || 0), 0);

  return (
    <div className="space-y-[26px]">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Tent size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Ekstrakurikuler
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Kelola program ekskul & anggota per semester, serta cetak data anggota lengkap.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={fetchEkskul}
              disabled={isLoading}
              className="bg-white border border-gray-200 text-gray-700 px-3.5 py-2 rounded-xl font-bold shadow-xs hover:bg-gray-50 transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              onClick={handleAdd}
              className="bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded-xl font-bold shadow-sm transition flex items-center gap-1.5 text-xs"
            >
              <Plus size={15} /> Tambah Ekskul
            </button>
          </div>
        </div>
      </header>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Total Program Ekskul</p>
            <h3 className="text-2xl font-extrabold text-primary tabular-nums mt-1">{dataEkskul.length}</h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Tent size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Total Anggota Terdaftar</p>
            <h3 className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">
              {totalAnggotaKeseluruhan} <span className="text-xs font-semibold text-gray-500">Siswa</span>
            </h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Users size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Periode Aktif</p>
            <h3 className="text-lg font-extrabold text-gray-800 mt-1">TA {filterTA} ({filterSemester})</h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Calendar size={20} />
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-200 flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input
            type="text"
            placeholder="Cari nama ekskul atau pembina..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary focus:bg-white text-sm outline-none transition"
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto items-center">
          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-600 uppercase shrink-0">
            <Filter size={14} /> Periode:
          </div>
          <select
            value={filterTA}
            onChange={(e) => setFilterTA(e.target.value)}
            className="w-full sm:w-auto px-3.5 py-2 border border-gray-200 bg-gray-50 rounded-xl focus:ring-2 focus:ring-primary focus:bg-white text-sm font-semibold outline-none cursor-pointer"
          >
            {availableTA.map(ta => (
              <option key={ta} value={ta}>TA: {ta}</option>
            ))}
          </select>
          <select
            value={filterSemester}
            onChange={(e) => setFilterSemester(e.target.value)}
            className="w-full sm:w-auto px-3.5 py-2 border border-gray-200 bg-gray-50 rounded-xl focus:ring-2 focus:ring-primary focus:bg-white text-sm font-semibold outline-none cursor-pointer"
          >
            <option value="Ganjil">Semester Ganjil</option>
            <option value="Genap">Semester Genap</option>
          </select>
        </div>
      </div>

      {/* Main Table (Pola 1 Sticky Header) */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th className="px-3 py-3 text-center font-bold uppercase tracking-wider w-12 border-b border-indigo-900/40">No</th>
              <th className="px-3 py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nama Ekstrakurikuler</th>
              <th className="px-3 py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Pembina</th>
              <th className="px-3 py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Jadwal Pelaksanaan</th>
              <th className="px-3 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Anggota</th>
              <th className="px-3 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-3 py-3.5 text-center"><div className="h-4 w-6 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-3 py-3.5"><div className="h-4 w-44 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-3 py-3.5"><div className="h-4 w-36 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-3 py-3.5"><div className="h-4 w-28 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-3 py-3.5 text-center"><div className="h-6 w-20 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-3 py-3.5 text-center"><div className="h-7 w-48 bg-gray-200 rounded-lg animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : filteredEkskul.length === 0 ? (
              <tr>
                <td colSpan="6" className="px-6 py-12 text-center text-gray-500 font-medium">
                  {searchTerm
                    ? 'Tidak ada ekstrakurikuler yang sesuai dengan pencarian.'
                    : `Belum ada data ekstrakurikuler pada TA ${filterTA} Semester ${filterSemester}.`}
                </td>
              </tr>
            ) : (
              filteredEkskul.map((item, idx) => (
                <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-3 py-3 text-gray-500 font-medium text-center">{idx + 1}</td>
                  <td className="px-3 py-3 font-bold text-primary">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Tent size={15} />
                      </div>
                      <span>{item.nama_ekskul}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-gray-700 font-medium">{item.pembina_nama || '-'}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-1 items-center">
                      {item.hari_pelaksanaan && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {item.hari_pelaksanaan}
                        </span>
                      )}
                      {item.jam_pelaksanaan && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700">
                          {item.jam_pelaksanaan}
                        </span>
                      )}
                      {!item.hari_pelaksanaan && !item.jam_pelaksanaan && (
                        <span className="text-gray-400 italic text-xs">Belum diatur</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span className="inline-flex items-center justify-center bg-primaryContainer text-primary px-2.5 py-1 rounded-full font-bold text-xs gap-1">
                      <Users size={13} /> {item.jumlah_anggota || 0} Siswa
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <div className="flex items-center justify-center gap-1.5 flex-wrap">
                      <button
                        onClick={() => handleAnggota(item)}
                        className="text-emerald-700 hover:text-white hover:bg-emerald-600 font-bold bg-emerald-50 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-emerald-200 hover:border-transparent"
                        title="Kelola Anggota & Nilai"
                      >
                        <Users size={13} /> Anggota
                      </button>
                      <button
                        onClick={() => handleCetak(item)}
                        className="text-primary hover:text-white hover:bg-primary font-bold bg-primaryContainer px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-indigo-200 hover:border-transparent"
                        title="Cetak & Ekspor Data Anggota"
                      >
                        <Printer size={13} /> Cetak
                      </button>
                      <button
                        onClick={() => handleEdit(item)}
                        className="text-amber-800 hover:text-white hover:bg-amber-600 font-bold bg-amber-50 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-amber-200 hover:border-transparent"
                        title="Edit Ekskul"
                      >
                        <Edit size={13} /> Edit
                      </button>
                      <button
                        onClick={() => handleDelete(item.id, item.nama_ekskul)}
                        className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-red-200 hover:border-transparent"
                        title="Hapus Ekskul"
                      >
                        <Trash2 size={13} /> Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Tambah/Edit Ekskul */}
      <EkskulFormModal 
        isOpen={isFormOpen} 
        onClose={() => setIsFormOpen(false)} 
        onSuccess={() => {
          setIsFormOpen(false);
          fetchEkskul();
        }}
        initialData={selectedEkskul}
        defaultTA={filterTA}
        defaultSemester={filterSemester}
      />

      {/* Modal Kelola Anggota */}
      <AnggotaEkskulModal
        isOpen={isAnggotaOpen}
        onClose={() => {
          setIsAnggotaOpen(false);
          fetchEkskul();
        }}
        ekskulData={selectedEkskul}
        onOpenCetak={(ekskul) => {
          setSelectedEkskul(ekskul);
          setIsCetakOpen(true);
        }}
      />

      {/* Modal Cetak & Ekspor Data Anggota */}
      <CetakAnggotaEkskulModal
        isOpen={isCetakOpen}
        onClose={() => setIsCetakOpen(false)}
        ekskulData={selectedEkskul}
      />

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { height: 8px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: #f1f5f9; border-radius: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
      `}</style>
    </div>
  );
}
