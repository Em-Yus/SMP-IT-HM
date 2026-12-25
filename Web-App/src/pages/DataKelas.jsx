import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { School, Plus, RefreshCw, Trash2, Edit, Users, DoorOpen, UserCheck } from 'lucide-react';
import Swal from 'sweetalert2';
import KelasFormModal from '../components/KelasFormModal';
import AnggotaRombelModal from '../components/AnggotaRombelModal';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function DataKelas() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataKelas, setDataKelas] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAnggotaModalOpen, setIsAnggotaModalOpen] = useState(false);
  const [selectedKelas, setSelectedKelas] = useState(null);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_kelas')
        .select('*, data_ruang(nama_ruang)')
        .order('nama_kelas', { ascending: true });

      if (error) throw error;
      setDataKelas(data || []);
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data kelas' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAdd = () => {
    setSelectedKelas(null);
    setIsModalOpen(true);
  };

  const handleEdit = (kelas) => {
    setSelectedKelas(kelas);
    setIsModalOpen(true);
  };

  const handleAnggota = (kelas) => {
    setSelectedKelas(kelas);
    setIsAnggotaModalOpen(true);
  };

  const handleDelete = async (item) => {
    if (!item.nama_kelas) {
      Swal.fire('Error', 'Data kelas tidak valid.', 'error');
      return;
    }

    const result = await Swal.fire({
      title: 'Hapus Kelas?',
      text: `${getSapaanPegawai()} yakin ingin menghapus kelas ${item.nama_kelas}? Data siswa di kelas ini mungkin perlu diperbarui.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, Hapus!'
    });

    if (result.isConfirmed) {
      try {
        let query = supabase.from('data_kelas').delete();

        if (item.id) query = query.eq('id', item.id);
        else if (item.id_kelas) query = query.eq('id_kelas', item.id_kelas);
        else query = query.eq('nama_kelas', item.nama_kelas);

        // Tambahkan .select() untuk memverifikasi penghapusan
        const { data, error } = await query.select();

        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error("Izin akses ditolak oleh RLS Supabase. Data tidak terhapus.");
        }

        Swal.fire('Terhapus!', 'Kelas berhasil dihapus.', 'success');
        fetchData();
      } catch (err) {
        console.error(err);
        Swal.fire('Gagal Menghapus', `Pastikan kelas ini tidak sedang digunakan oleh data siswa. Detail: ${err.message}`, 'error');
      }
    }
  };

  const totalWaliTerisi = dataKelas.filter((k) => Boolean(k.wali_kelas_nama)).length;
  const totalRuangTerisi = dataKelas.filter((k) => Boolean(k.data_ruang?.nama_ruang)).length;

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
              <School size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Data Kelas (Rombel)
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Kelola rombongan belajar, ruang kelas, dan wali kelas.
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
              <Plus size={15} /> Tambah Kelas
            </button>
          </div>
        </div>
      </header>

      {/* 3 KPI Summary Cards (Seragam Putih Bersih) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-[16px]">
        <div className="bg-white p-[16px] rounded-[16px] border border-gray-200 shadow-sm flex items-center justify-between gap-[10px]">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-600">Total Rombel</p>
            <h3 className="text-2xl font-extrabold text-primary tabular-nums mt-[6px]">{dataKelas.length}</h3>
          </div>
          <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <School size={20} />
          </div>
        </div>

        <div className="bg-white p-[16px] rounded-[16px] border border-gray-200 shadow-sm flex items-center justify-between gap-[10px]">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-600">Wali Kelas Terisi</p>
            <h3 className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-[6px]">
              {totalWaliTerisi} <span className="text-[13px] font-semibold text-gray-500">/ {dataKelas.length}</span>
            </h3>
          </div>
          <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <UserCheck size={20} />
          </div>
        </div>

        <div className="bg-white p-[16px] rounded-[16px] border border-gray-200 shadow-sm flex items-center justify-between gap-[10px]">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-600">Ruang Terhubung</p>
            <h3 className="text-2xl font-extrabold text-primary tabular-nums mt-[6px]">
              {totalRuangTerisi} <span className="text-[13px] font-semibold text-gray-500">/ {dataKelas.length}</span>
            </h3>
          </div>
          <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <DoorOpen size={20} />
          </div>
        </div>
      </div>

      {/* Main Table (Pola 1 Sticky Header) */}
      <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th className="px-[16px] py-3 text-center w-12 font-bold uppercase tracking-wider border-b border-indigo-900/40">No</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nama Kelas</th>
              <th className="px-[16px] py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Tingkat</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Ruang</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Wali Kelas</th>
              <th className="px-[16px] py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-[13px]">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-4 w-5 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-5 w-14 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-28 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-36 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-7 w-44 bg-gray-200 rounded-[10px] animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : dataKelas.length === 0 ? (
              <tr>
                <td colSpan="6" className="px-6 py-12 text-center text-gray-500 font-medium">
                  Belum ada data kelas.
                </td>
              </tr>
            ) : (
              dataKelas.map((item, idx) => (
                <tr key={item.id || idx} className="hover:bg-slate-50 transition-colors">
                  <td className="px-[16px] py-3 text-center text-gray-500 font-medium">{idx + 1}</td>
                  <td className="px-[16px] py-3 font-bold text-primary">{item.nama_kelas}</td>
                  <td className="px-[16px] py-3 text-center">
                    <span className="inline-flex px-[10px] py-[4px] rounded-full bg-primaryContainer text-primary text-[11px] font-bold">
                      Kelas {item.tingkat || '-'}
                    </span>
                  </td>
                  <td className="px-[16px] py-3 text-gray-700">{item.data_ruang?.nama_ruang || '-'}</td>
                  <td className="px-[16px] py-3 text-gray-700 font-medium">
                    {item.wali_kelas_nama || <span className="text-gray-400 italic">Belum diatur</span>}
                  </td>
                  <td className="px-[16px] py-3 text-center">
                    <div className="flex items-center justify-center gap-[6px] flex-wrap">
                      <button
                        onClick={() => handleAnggota(item)}
                        className="text-primary hover:text-white hover:bg-primary font-bold bg-primaryContainer px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-indigo-200 hover:border-transparent"
                        title="Atur Anggota"
                      >
                        <Users size={13} /> Anggota
                      </button>
                      <button
                        onClick={() => handleEdit(item)}
                        className="text-amber-800 hover:text-white hover:bg-amber-600 font-bold bg-amber-50 px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-amber-200 hover:border-transparent"
                        title="Edit Data"
                      >
                        <Edit size={13} /> Edit
                      </button>
                      <button
                        onClick={() => handleDelete(item)}
                        className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-red-200 hover:border-transparent"
                        title="Hapus Kelas"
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

      <KelasFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        kelasData={selectedKelas}
        onSuccess={fetchData}
      />

      <AnggotaRombelModal
        isOpen={isAnggotaModalOpen}
        onClose={() => setIsAnggotaModalOpen(false)}
        kelasData={selectedKelas}
      />
    </div>
  );
}
