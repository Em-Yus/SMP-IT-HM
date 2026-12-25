import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { BookOpen, Plus, RefreshCw, Target, Edit, Trash2 } from 'lucide-react';
import Swal from 'sweetalert2';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function MataPelajaran() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataMapel, setDataMapel] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_mapel')
        .select('*, kkm_mapel(kkm_akademik)')
        .order('urutan', { ascending: true });

      if (error) throw error;
      setDataMapel(data || []);
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data mata pelajaran' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAddMapel = () => {
    Swal.fire({
      title: 'Tambah Mata Pelajaran',
      html: `
        <div style="display: flex; flex-direction: column; gap: 10px; text-align: left;">
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Nama Mapel</label>
            <input id="swal-input1" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Contoh: Matematika">
          </div>
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Kode Mapel</label>
            <input id="swal-input2" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Contoh: MTK">
          </div>
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Kelompok</label>
            <input id="swal-input3" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Contoh: A">
          </div>
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Urutan</label>
            <input id="swal-input4" type="number" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Contoh: 1">
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Simpan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#1E257F',
      preConfirm: () => {
        return {
          nama_mapel: document.getElementById('swal-input1').value,
          kode_mapel: document.getElementById('swal-input2').value,
          kelompok: document.getElementById('swal-input3').value,
          urutan: document.getElementById('swal-input4').value ? parseInt(document.getElementById('swal-input4').value) : null
        }
      }
    }).then(async (result) => {
      if (result.isConfirmed) {
        setIsLoading(true);
        try {
          const { error } = await supabase
            .from('data_mapel')
            .insert([{
              nama_mapel: result.value.nama_mapel,
              kode_mapel: result.value.kode_mapel,
              kelompok: result.value.kelompok,
              urutan: result.value.urutan
            }]);
            
          if (error) throw error;
          
          Swal.fire({ icon: 'success', title: 'Berhasil', text: 'Mata pelajaran baru telah ditambahkan.', timer: 1500, showConfirmButton: false });
          fetchData();
        } catch (err) {
          console.error(err);
          Swal.fire({ icon: 'error', title: 'Gagal', text: 'Terjadi kesalahan saat menambahkan data.' });
        } finally {
          setIsLoading(false);
        }
      }
    });
  };

  const handleDeleteMapel = (id) => {
    Swal.fire({
      title: `Apakah ${getSapaanPegawai()} yakin?`,
      text: "Data mata pelajaran ini akan dihapus permanen!",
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
            .from('data_mapel')
            .delete()
            .eq('id', id);
            
          if (error) throw error;
          
          Swal.fire({ icon: 'success', title: 'Terhapus!', text: 'Data mata pelajaran telah dihapus.', timer: 1500, showConfirmButton: false });
          fetchData();
        } catch (err) {
          console.error(err);
          Swal.fire({ icon: 'error', title: 'Gagal', text: 'Terjadi kesalahan saat menghapus data.' });
        } finally {
          setIsLoading(false);
        }
      }
    });
  };

  const handleEditMapel = (item) => {
    Swal.fire({
      title: 'Edit Mata Pelajaran',
      html: `
        <div style="display: flex; flex-direction: column; gap: 10px; text-align: left;">
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Nama Mapel</label>
            <input id="swal-input1" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Contoh: Matematika" value="${item.nama_mapel || ''}">
          </div>
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Kode Mapel</label>
            <input id="swal-input2" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Contoh: MTK" value="${item.kode_mapel || ''}">
          </div>
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Kelompok</label>
            <input id="swal-input3" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Contoh: A" value="${item.kelompok || ''}">
          </div>
          <div>
            <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Urutan</label>
            <input id="swal-input4" type="number" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" placeholder="Contoh: 1" value="${item.urutan || ''}">
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Simpan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#1E257F',
      preConfirm: () => {
        return {
          nama_mapel: document.getElementById('swal-input1').value,
          kode_mapel: document.getElementById('swal-input2').value,
          kelompok: document.getElementById('swal-input3').value,
          urutan: document.getElementById('swal-input4').value ? parseInt(document.getElementById('swal-input4').value) : null
        }
      }
    }).then(async (result) => {
      if (result.isConfirmed) {
        setIsLoading(true);
        try {
          const { error } = await supabase
            .from('data_mapel')
            .update({
              nama_mapel: result.value.nama_mapel,
              kode_mapel: result.value.kode_mapel,
              kelompok: result.value.kelompok,
              urutan: result.value.urutan
            })
            .eq('id', item.id);
            
          if (error) throw error;
          
          Swal.fire({ icon: 'success', title: 'Berhasil', text: 'Data mata pelajaran telah diperbarui.', timer: 1500, showConfirmButton: false });
          fetchData();
        } catch (err) {
          console.error(err);
          Swal.fire({ icon: 'error', title: 'Gagal', text: 'Terjadi kesalahan saat memperbarui data.' });
        } finally {
          setIsLoading(false);
        }
      }
    });
  };

  const handleKKM = async (item) => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('kkm_mapel')
        .select('*')
        .eq('id_mapel', item.id)
        .maybeSingle();
      if (error && error.code !== 'PGRST116') throw error;
      const kkm = data || {};

      Swal.fire({
        title: `Atur KKM ${item.nama_mapel}`,
        html: `
          <div style="display: flex; flex-direction: column; gap: 10px; text-align: left;">
            <div>
              <label style="font-size: 14px; font-weight: bold; color: #4b5563;">KKM Akademik</label>
              <input id="swal-kkm-akademik" type="number" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" value="${kkm.kkm_akademik || ''}">
            </div>
            <div>
              <label style="font-size: 14px; font-weight: bold; color: #4b5563;">KKM Akhlaq</label>
              <input id="swal-kkm-akhlaq" type="number" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" value="${kkm.kkm_akhlaq || ''}">
            </div>
            <div>
              <label style="font-size: 14px; font-weight: bold; color: #4b5563;">KKM Kerapihan</label>
              <input id="swal-kkm-kerapihan" type="number" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" value="${kkm.kkm_kerapihan || ''}">
            </div>
            <div>
              <label style="font-size: 14px; font-weight: bold; color: #4b5563;">KKM Keaktifan</label>
              <input id="swal-kkm-keaktifan" type="number" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" value="${kkm.kkm_keaktifan || ''}">
            </div>
            <div>
              <label style="font-size: 14px; font-weight: bold; color: #4b5563;">KKM Kedisiplinan</label>
              <input id="swal-kkm-kedisiplinan" type="number" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box;" value="${kkm.kkm_kedisiplinan || ''}">
            </div>
          </div>
        `,
        focusConfirm: false,
        showCancelButton: true,
        confirmButtonText: 'Simpan KKM',
        cancelButtonText: 'Batal',
        confirmButtonColor: '#0ea5e9',
        preConfirm: () => {
          return {
            id_mapel: item.id,
            kkm_akademik: document.getElementById('swal-kkm-akademik').value || null,
            kkm_akhlaq: document.getElementById('swal-kkm-akhlaq').value || null,
            kkm_kerapihan: document.getElementById('swal-kkm-kerapihan').value || null,
            kkm_keaktifan: document.getElementById('swal-kkm-keaktifan').value || null,
            kkm_kedisiplinan: document.getElementById('swal-kkm-kedisiplinan').value || null
          }
        }
      }).then(async (result) => {
        if (result.isConfirmed) {
          setIsLoading(true);
          try {
            if (kkm.id) {
              const { error: updateError } = await supabase
                .from('kkm_mapel')
                .update(result.value)
                .eq('id', kkm.id);
              if (updateError) throw updateError;
            } else {
              const { error: insertError } = await supabase
                .from('kkm_mapel')
                .insert([result.value]);
              if (insertError) throw insertError;
            }
            Swal.fire({ icon: 'success', title: 'Berhasil', text: 'Data KKM telah disimpan.', timer: 1500, showConfirmButton: false });
            fetchData();
          } catch (err) {
            console.error(err);
            Swal.fire({ icon: 'error', title: 'Gagal', text: err.message || 'Terjadi kesalahan saat menyimpan KKM.' });
          } finally {
            setIsLoading(false);
          }
        }
      });
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal memuat data KKM.' });
    } finally {
      setIsLoading(false);
    }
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
              <BookOpen size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Data Mata Pelajaran
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Kelola daftar mata pelajaran kurikulum, urutan, dan KKM ({dataMapel.length} mapel).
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
              onClick={handleAddMapel}
              className="bg-primary hover:bg-primary/90 text-white px-[16px] py-[10px] rounded-[10px] font-bold shadow-sm transition flex items-center gap-[6px] text-xs"
            >
              <Plus size={15} /> Tambah Mapel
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
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nama Mapel</th>
              <th className="px-[16px] py-3 text-center w-28 font-bold uppercase tracking-wider border-b border-indigo-900/40">Kode</th>
              <th className="px-[16px] py-3 text-center w-28 font-bold uppercase tracking-wider border-b border-indigo-900/40">Kelompok</th>
              <th className="px-[16px] py-3 text-center w-32 font-bold uppercase tracking-wider border-b border-indigo-900/40">KKM Akademik</th>
              <th className="px-[16px] py-3 text-center w-56 font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-[13px]">
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-4 w-6 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-48 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-5 w-14 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-4 w-10 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-5 w-12 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-7 w-44 bg-gray-200 rounded-[10px] animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : dataMapel.length === 0 ? (
              <tr>
                <td colSpan="6" className="px-6 py-12 text-center text-gray-500 font-medium">
                  Belum ada data mata pelajaran.
                </td>
              </tr>
            ) : (
              dataMapel.map((item, idx) => (
                <tr key={item.id || idx} className="hover:bg-slate-50 transition-colors">
                  <td className="px-[16px] py-3 text-center font-bold text-gray-500 tabular-nums">{item.urutan || '-'}</td>
                  <td className="px-[16px] py-3 font-bold text-gray-800">{item.nama_mapel}</td>
                  <td className="px-[16px] py-3 text-center">
                    {item.kode_mapel ? (
                      <span className="inline-flex px-[10px] py-[4px] rounded-full bg-primaryContainer text-primary font-bold text-xs font-mono">
                        {item.kode_mapel}
                      </span>
                    ) : (
                      <span className="text-gray-400">-</span>
                    )}
                  </td>
                  <td className="px-[16px] py-3 text-center text-gray-700 font-medium">{item.kelompok || '-'}</td>
                  <td className="px-[16px] py-3 text-center">
                    {item.kkm_mapel && item.kkm_mapel.length > 0 && item.kkm_mapel[0].kkm_akademik ? (
                      <span className="inline-flex px-[10px] py-[4px] rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-xs tabular-nums">
                        {item.kkm_mapel[0].kkm_akademik}
                      </span>
                    ) : (
                      <span className="text-gray-400">-</span>
                    )}
                  </td>
                  <td className="px-[16px] py-3 text-center">
                    <div className="inline-flex items-center justify-center gap-[6px]">
                      <button
                        onClick={() => handleKKM(item)}
                        className="text-primary hover:text-white hover:bg-primary font-bold bg-primaryContainer px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-indigo-200 hover:border-transparent"
                      >
                        <Target size={13} /> KKM
                      </button>
                      <button
                        onClick={() => handleEditMapel(item)}
                        className="text-amber-800 hover:text-white hover:bg-amber-600 font-bold bg-amber-50 px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-amber-200 hover:border-transparent"
                      >
                        <Edit size={13} /> Edit
                      </button>
                      <button
                        onClick={() => handleDeleteMapel(item.id)}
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
