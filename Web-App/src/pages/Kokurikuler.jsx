import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { BookOpen, Plus, RefreshCw, Trash2, Edit, Users, Filter } from 'lucide-react';
import Swal from 'sweetalert2';
import KokurikulerFormModal from '../components/KokurikulerFormModal';
import AnggotaKokurikulerModal from '../components/AnggotaKokurikulerModal';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function Kokurikuler() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataKokurikuler, setDataKokurikuler] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isAnggotaOpen, setIsAnggotaOpen] = useState(false);
  const [selectedProjek, setSelectedProjek] = useState(null);

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const initialTA = currentMonth >= 7 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const initialSem = currentMonth >= 7 ? 'Ganjil' : 'Genap';

  const [filterTA, setFilterTA] = useState(initialTA);
  const [filterSemester, setFilterSemester] = useState(initialSem);
  
  // For dropdown options
  const [availableTA, setAvailableTA] = useState([initialTA]);

  const fetchKokurikuler = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_kokurikuler')
        .select('*')
        .eq('tahun_ajaran', filterTA)
        .eq('semester', filterSemester)
        .order('nama_projek', { ascending: true });

      if (error) throw error;
      
      const projekList = data || [];
      if (projekList.length > 0) {
         const projekIds = projekList.map(p => p.id);
         const { data: anggota, error: errAnggota } = await supabase
            .from('anggota_kokurikuler')
            .select('kokurikuler_id')
            .in('kokurikuler_id', projekIds);
         
         if (!errAnggota && anggota) {
            const counts = {};
            anggota.forEach(a => {
               counts[a.kokurikuler_id] = (counts[a.kokurikuler_id] || 0) + 1;
            });
            
            projekList.forEach(p => {
               p.jumlah_anggota = counts[p.id] || 0;
            });
         }
      }
      
      setDataKokurikuler(projekList);
      
      const { data: taData } = await supabase.from('data_kokurikuler').select('tahun_ajaran');
      if (taData) {
        const uniqueTA = [...new Set(taData.map(item => item.tahun_ajaran).filter(Boolean))].sort().reverse();
        if (uniqueTA.length > 0) {
           if (!uniqueTA.includes(initialTA)) uniqueTA.unshift(initialTA);
           setAvailableTA(uniqueTA);
        }
      }
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data kokurikuler' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchKokurikuler();
  }, [filterTA, filterSemester]);

  const handleAdd = () => {
    setSelectedProjek(null);
    setIsFormOpen(true);
  };

  const handleEdit = (projek) => {
    setSelectedProjek(projek);
    setIsFormOpen(true);
  };

  const handleAnggota = (projek) => {
    setSelectedProjek(projek);
    setIsAnggotaOpen(true);
  };

  const handleDelete = async (id, nama) => {
    const result = await Swal.fire({
      title: 'Hapus Projek?',
      text: `Menghapus projek "${nama}" juga akan menghapus semua penilaian P5 siswa terkait. Lanjutkan?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, Hapus!'
    });

    if (result.isConfirmed) {
      Swal.fire({ title: 'Menghapus...', allowOutsideClick: false, didOpen: () => { Swal.showLoading(); } });
      try {
        const { error } = await supabase.from('data_kokurikuler').delete().eq('id', id);
        if (error) throw error;
        
        Swal.fire('Terhapus!', 'Data projek berhasil dihapus.', 'success');
        fetchKokurikuler();
      } catch (err) {
        console.error(err);
        Swal.fire('Gagal', 'Terjadi kesalahan saat menghapus data.', 'error');
      }
    }
  };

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
              <BookOpen size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Data Kokurikuler (Projek P5)
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Kelola Projek Penguatan Profil Pelajar Pancasila (P5) dan penilaiannya.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={fetchKokurikuler}
              disabled={isLoading}
              className="bg-white border border-gray-200 text-gray-700 px-3.5 py-2 rounded-xl font-bold shadow-xs hover:bg-gray-50 transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              onClick={handleAdd}
              className="bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded-xl font-bold shadow-sm transition flex items-center gap-1.5 text-xs"
            >
              <Plus size={15} /> Buat Projek
            </button>
          </div>
        </div>
      </header>

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-200 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold text-gray-600 uppercase">
          <Filter size={15} /> Filter Periode:
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 w-full sm:w-auto">
          <select
            value={filterTA}
            onChange={(e) => setFilterTA(e.target.value)}
            className="w-full sm:w-auto px-3.5 py-2 border border-gray-200 bg-gray-50 rounded-xl focus:ring-2 focus:ring-primary focus:bg-white outline-none text-sm font-semibold cursor-pointer"
          >
            {availableTA.map(ta => (
              <option key={ta} value={ta}>TA: {ta}</option>
            ))}
          </select>
          <select
            value={filterSemester}
            onChange={(e) => setFilterSemester(e.target.value)}
            className="w-full sm:w-auto px-3.5 py-2 border border-gray-200 bg-gray-50 rounded-xl focus:ring-2 focus:ring-primary focus:bg-white outline-none text-sm font-semibold cursor-pointer"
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
              <th className="px-3 py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nama Projek & Tema</th>
              <th className="px-3 py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Koordinator</th>
              <th className="px-3 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Siswa Dinilai</th>
              <th className="px-3 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-3 py-3.5 text-center"><div className="h-4 w-6 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-3 py-3.5"><div className="h-4 w-52 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-3 py-3.5"><div className="h-4 w-36 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-3 py-3.5 text-center"><div className="h-6 w-20 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-3 py-3.5 text-center"><div className="h-7 w-44 bg-gray-200 rounded-lg animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : dataKokurikuler.length === 0 ? (
              <tr>
                <td colSpan="5" className="px-6 py-12 text-center text-gray-500 font-medium">
                  Belum ada data projek pada TA {filterTA} Semester {filterSemester}.
                </td>
              </tr>
            ) : (
              dataKokurikuler.map((item, idx) => (
                <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-3 py-3 text-gray-500 font-medium text-center">{idx + 1}</td>
                  <td className="px-3 py-3">
                    <div className="font-bold text-primary">{item.nama_projek}</div>
                    {item.tema && (
                      <div className="text-[11px] font-bold text-emerald-700 mt-1 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full inline-block">
                        {item.tema}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-gray-700 font-medium">{item.koordinator_nama || '-'}</td>
                  <td className="px-3 py-3 text-center">
                    <span className="inline-flex items-center justify-center bg-primaryContainer text-primary px-2.5 py-1 rounded-full font-bold text-xs gap-1">
                      <Users size={13} /> {item.jumlah_anggota || 0} Siswa
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <div className="flex items-center justify-center gap-1.5 flex-wrap">
                      <button
                        onClick={() => handleAnggota(item)}
                        className="text-primary hover:text-white hover:bg-primary font-bold bg-primaryContainer px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-1 text-xs border border-indigo-200 hover:border-transparent"
                        title="Kelola Penilaian"
                      >
                        <Users size={13} /> Kelola Nilai
                      </button>
                      <button
                        onClick={() => handleEdit(item)}
                        className="text-amber-800 hover:text-white hover:bg-amber-600 font-bold bg-amber-50 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-amber-200 hover:border-transparent"
                        title="Edit Data"
                      >
                        <Edit size={13} /> Edit
                      </button>
                      <button
                        onClick={() => handleDelete(item.id, item.nama_projek)}
                        className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-red-200 hover:border-transparent"
                        title="Hapus"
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

      <KokurikulerFormModal 
        isOpen={isFormOpen} 
        onClose={() => setIsFormOpen(false)} 
        onSuccess={() => {
          setIsFormOpen(false);
          fetchKokurikuler();
        }}
        initialData={selectedProjek}
      />

      <AnggotaKokurikulerModal
        isOpen={isAnggotaOpen}
        onClose={() => {
          setIsAnggotaOpen(false);
          fetchKokurikuler();
        }}
        kokurikulerData={selectedProjek}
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
