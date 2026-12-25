import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { Clock, Plus, RefreshCw, Trash2, Edit } from 'lucide-react';
import Swal from 'sweetalert2';
import MasterJamFormModal from '../components/MasterJamFormModal';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function MasterJam() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataJam, setDataJam] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedJam, setSelectedJam] = useState(null);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('master_jam')
        .select('*')
        .order('urutan', { ascending: true });

      if (error) throw error;
      setDataJam(data || []);
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data master jam' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAdd = () => {
    setSelectedJam(null);
    setIsModalOpen(true);
  };

  const handleEdit = (item) => {
    setSelectedJam(item);
    setIsModalOpen(true);
  };

  const handleDelete = async (item) => {
    const result = await Swal.fire({
      title: 'Hapus Jam?',
      text: `${getSapaanPegawai()} yakin ingin menghapus jam "${item.nama_jam}"? Jadwal yang menggunakan jam ini akan ikut terhapus.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, Hapus!'
    });

    if (result.isConfirmed) {
      try {
        const { error } = await supabase.from('master_jam').delete().eq('id', item.id);
        if (error) throw error;
        Swal.fire('Terhapus!', 'Master jam berhasil dihapus.', 'success');
        fetchData();
      } catch (err) {
        console.error(err);
        Swal.fire('Gagal', 'Terjadi kesalahan saat menghapus.', 'error');
      }
    }
  };

  const formatTime = (timeStr) => {
    if (!timeStr) return '-';
    return timeStr.substring(0, 5);
  };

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
              <Clock size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Master Jam Pelajaran
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Atur urutan, nama jam, dan durasi pembelajaran sekolah ({dataJam.length} sesi).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-[10px]">
            <button
              onClick={fetchData}
              disabled={isLoading}
              className="bg-white border border-gray-200 text-gray-700 px-[16px] py-[10px] rounded-[10px] font-bold hover:bg-gray-50 transition flex items-center gap-[6px] text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              onClick={handleAdd}
              className="bg-primary hover:bg-primary/90 text-white px-[16px] py-[10px] rounded-[10px] font-bold shadow-sm transition flex items-center gap-[6px] text-xs"
            >
              <Plus size={15} /> Tambah Jam
            </button>
          </div>
        </div>
      </header>

      {/* Main Table (Pola 1 Sticky Header) */}
      <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th className="px-[16px] py-3 text-center w-16 font-bold uppercase tracking-wider border-b border-indigo-900/40">Urutan</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nama Jam</th>
              <th className="px-[16px] py-3 text-center w-44 font-bold uppercase tracking-wider border-b border-indigo-900/40">Waktu</th>
              <th className="px-[16px] py-3 text-center w-36 font-bold uppercase tracking-wider border-b border-indigo-900/40">Jenis</th>
              <th className="px-[16px] py-3 text-center w-44 font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-[13px]">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-4 w-6 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-36 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-5 w-20 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-7 w-32 bg-gray-200 rounded-[10px] animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : dataJam.length === 0 ? (
              <tr>
                <td colSpan="5" className="px-6 py-12 text-center text-gray-500 font-medium">
                  Belum ada data master jam.
                </td>
              </tr>
            ) : (
              dataJam.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-[16px] py-3 font-bold text-gray-500 text-center tabular-nums">{item.urutan}</td>
                  <td className="px-[16px] py-3 font-bold text-primary">{item.nama_jam}</td>
                  <td className="px-[16px] py-3 text-center font-semibold text-gray-700 font-mono tabular-nums">
                    {formatTime(item.waktu_mulai)} – {formatTime(item.waktu_selesai)}
                  </td>
                  <td className="px-[16px] py-3 text-center">
                    {item.is_istirahat ? (
                      <span className="inline-flex px-[10px] py-[4px] bg-amber-50 text-amber-800 border border-amber-200 rounded-full text-xs font-bold">
                        Istirahat
                      </span>
                    ) : (
                      <span className="inline-flex px-[10px] py-[4px] bg-primaryContainer text-primary rounded-full text-xs font-bold">
                        Pelajaran
                      </span>
                    )}
                  </td>
                  <td className="px-[16px] py-3 text-center">
                    <div className="inline-flex items-center justify-center gap-[6px]">
                      <button
                        onClick={() => handleEdit(item)}
                        className="text-amber-800 hover:text-white hover:bg-amber-600 font-bold bg-amber-50 px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-amber-200 hover:border-transparent"
                        title="Edit"
                      >
                        <Edit size={13} /> Edit
                      </button>
                      <button
                        onClick={() => handleDelete(item)}
                        className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-red-200 hover:border-transparent"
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

      <MasterJamFormModal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        data={selectedJam} 
        onSuccess={fetchData} 
      />
    </div>
  );
}
