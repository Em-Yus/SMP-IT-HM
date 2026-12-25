import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { DoorOpen, Plus, RefreshCw, Edit, Trash2 } from 'lucide-react';
import Swal from 'sweetalert2';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function DataRuang() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataRuang, setDataRuang] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_ruang')
        .select('*')
        .order('kode_ruang', { ascending: true });

      if (error) throw error;
      setDataRuang(data || []);
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data ruang' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAdd = () => {
    Swal.fire({
      title: 'Tambah Ruang',
      html: `
        <div style="display: flex; flex-direction: column; gap: 10px; text-align: left;">
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Kode Ruang</label>
            <input id="swal-kode" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Misal: R01">
          </div>
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Nama Ruang</label>
            <input id="swal-nama" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Misal: Ruang Kelas X-A">
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Simpan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#1E257F',
      preConfirm: () => {
        const kode = document.getElementById('swal-kode').value;
        const nama = document.getElementById('swal-nama').value;
        if (!kode || !nama) {
          Swal.showValidationMessage('Kode dan Nama Ruang wajib diisi');
          return false;
        }
        return { kode_ruang: kode, nama_ruang: nama };
      }
    }).then(async (result) => {
      if (result.isConfirmed) {
        setIsLoading(true);
        try {
          const { error } = await supabase
            .from('data_ruang')
            .insert([result.value]);
            
          if (error) throw error;
          
          Swal.fire({ icon: 'success', title: 'Berhasil', text: 'Ruang baru telah ditambahkan.', timer: 1500, showConfirmButton: false });
          fetchData();
        } catch (err) {
          console.error(err);
          Swal.fire({ icon: 'error', title: 'Gagal', text: err.message || 'Terjadi kesalahan saat menambahkan data.' });
        } finally {
          setIsLoading(false);
        }
      }
    });
  };

  const handleEdit = (item) => {
    Swal.fire({
      title: 'Edit Ruang',
      html: `
        <div style="display: flex; flex-direction: column; gap: 10px; text-align: left;">
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Kode Ruang</label>
            <input id="swal-kode" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" value="${item.kode_ruang || ''}">
          </div>
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Nama Ruang</label>
            <input id="swal-nama" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" value="${item.nama_ruang || ''}">
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Simpan Perubahan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#1E257F',
      preConfirm: () => {
        const kode = document.getElementById('swal-kode').value;
        const nama = document.getElementById('swal-nama').value;
        if (!kode || !nama) {
          Swal.showValidationMessage('Kode dan Nama Ruang wajib diisi');
          return false;
        }
        return { kode_ruang: kode, nama_ruang: nama };
      }
    }).then(async (result) => {
      if (result.isConfirmed) {
        setIsLoading(true);
        try {
          const { error } = await supabase
            .from('data_ruang')
            .update(result.value)
            .eq('id', item.id);
            
          if (error) throw error;
          
          Swal.fire({ icon: 'success', title: 'Berhasil', text: 'Data ruang telah diperbarui.', timer: 1500, showConfirmButton: false });
          fetchData();
        } catch (err) {
          console.error(err);
          Swal.fire({ icon: 'error', title: 'Gagal', text: err.message || 'Terjadi kesalahan saat memperbarui data.' });
        } finally {
          setIsLoading(false);
        }
      }
    });
  };

  const handleDelete = (id) => {
    Swal.fire({
      title: `Apakah ${getSapaanPegawai()} yakin?`,
      text: "Data ruang ini akan dihapus permanen!",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, hapus!',
      cancelButtonText: 'Batal'
    }).then(async (result) => {
      if (result.isConfirmed) {
        setIsLoading(true);
        try {
          const { error } = await supabase
            .from('data_ruang')
            .delete()
            .eq('id', id);
            
          if (error) throw error;
          
          Swal.fire({ icon: 'success', title: 'Terhapus!', text: 'Data ruang telah dihapus.', timer: 1500, showConfirmButton: false });
          fetchData();
        } catch (err) {
          console.error(err);
          Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal menghapus ruang. Pastikan ruang tidak sedang digunakan oleh entitas lain.' });
        } finally {
          setIsLoading(false);
        }
      }
    });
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
              <DoorOpen size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Data Ruang
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Kelola master data ruang kelas, laboratorium, dan ruangan sekolah ({dataRuang.length} ruang).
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
              <Plus size={15} /> Tambah Ruang
            </button>
          </div>
        </div>
      </header>

      {/* Main Table (Pola 1 Sticky Header) */}
      <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th className="px-[16px] py-3 text-center w-12 font-bold uppercase tracking-wider border-b border-indigo-900/40">No</th>
              <th className="px-[16px] py-3 text-left w-40 font-bold uppercase tracking-wider border-b border-indigo-900/40">Kode Ruang</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nama Ruang</th>
              <th className="px-[16px] py-3 text-center w-44 font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-[13px]">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-4 w-5 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-5 w-16 bg-gray-200 rounded-full animate-pulse" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-48 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-7 w-32 bg-gray-200 rounded-[10px] animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : dataRuang.length === 0 ? (
              <tr>
                <td colSpan="4" className="px-6 py-12 text-center text-gray-500 font-medium">
                  Belum ada data ruang.
                </td>
              </tr>
            ) : (
              dataRuang.map((item, idx) => (
                <tr key={item.id || idx} className="hover:bg-slate-50 transition-colors">
                  <td className="px-[16px] py-3 text-center text-gray-500 font-medium">{idx + 1}</td>
                  <td className="px-[16px] py-3">
                    <span className="inline-flex px-[10px] py-[4px] rounded-full bg-primaryContainer text-primary font-bold text-xs font-mono">
                      {item.kode_ruang}
                    </span>
                  </td>
                  <td className="px-[16px] py-3 font-semibold text-gray-800">{item.nama_ruang}</td>
                  <td className="px-[16px] py-3 text-center">
                    <div className="inline-flex items-center justify-center gap-[6px]">
                      <button
                        onClick={() => handleEdit(item)}
                        className="text-amber-800 hover:text-white hover:bg-amber-600 font-bold bg-amber-50 px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-amber-200 hover:border-transparent"
                      >
                        <Edit size={13} /> Edit
                      </button>
                      <button
                        onClick={() => handleDelete(item.id)}
                        className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-red-200 hover:border-transparent"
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
    </div>
  );
}
