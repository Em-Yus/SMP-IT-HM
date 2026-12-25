import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { Search, RefreshCw, UserX, Info, X, UserCheck } from 'lucide-react';
import Swal from 'sweetalert2';
import { getSapaanPegawai } from '../utils/sapaanHelper';

export default function DataPegawaiNonaktif() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataPegawai, setDataPegawai] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  // State Modals
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedGuruDetail, setSelectedGuruDetail] = useState(null);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_guru')
        .select('*')
        .not('tanggal_keluar', 'is', null)
        .order('nama', { ascending: true });

      if (error) throw error;
      setDataPegawai(data || []);
    } catch (err) {
      console.error('SupaError:', err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: `Gagal mengambil data pegawai: ${err.message || JSON.stringify(err)}` });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // --- Handlers for Detail ---
  const handleOpenDetail = (guru) => {
    setSelectedGuruDetail(guru);
    setIsDetailModalOpen(true);
  };

  const handleReactivate = (guru) => {
    Swal.fire({
      title: `Aktifkan Kembali?`,
      html: `Apakah ${getSapaanPegawai()} yakin ingin mengaktifkan kembali <b>${guru.nama}</b>?<br><br>Pegawai ini akan dikembalikan ke daftar Pegawai Aktif.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#10b981',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'Ya, Aktifkan',
      cancelButtonText: 'Batal'
    }).then(async (result) => {
      if (result.isConfirmed) {
        setIsLoading(true);
        try {
          const { error } = await supabase
            .from('data_guru')
            .update({ tanggal_keluar: null })
            .eq('id', guru.id);
          
          if (error) throw error;
          
          Swal.fire('Berhasil!', 'Pegawai berhasil diaktifkan kembali.', 'success');
          fetchData();
        } catch (err) {
          console.error(err);
          Swal.fire('Gagal!', 'Terjadi kesalahan saat mengaktifkan pegawai.', 'error');
        } finally {
          setIsLoading(false);
        }
      }
    });
  };

  const filteredData = dataPegawai.filter(item => {
    const keyword = searchTerm.toLowerCase();
    const matchName = (item.nama || '').toLowerCase().includes(keyword);
    const matchNuptk = (item.nuptk || '').toLowerCase().includes(keyword);
    return matchName || matchNuptk;
  });

  return (
    <div className="min-h-screen pb-16 space-y-[26px]">
      {/* Sticky Page Header (Standar SMP IT HM 4B + Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
      >
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <UserX size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] font-bold text-primary tracking-[-0.015em] truncate">
                Data Pegawai Nonaktif
              </h1>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-0.5 truncate">
                Daftar pegawai dan guru yang sudah tidak aktif (keluar/pensiun).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={fetchData}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 bg-white border border-gray-200 text-gray-700 px-4 py-2.5 rounded-[10px] font-semibold hover:bg-gray-50 transition text-[13px] leading-none cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>
          </div>
        </div>
      </header>

      <div className="bg-white p-4 sm:p-[26px] rounded-[16px] shadow-sm border border-gray-200 flex flex-col md:flex-row gap-4 justify-between items-center">
        <div className="flex-1 w-full relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama atau NUPTK..."
            className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-[13px] leading-[21px] font-medium transition text-gray-800"
          />
        </div>
      </div>

      {/* Tabel Pegawai Nonaktif (Standar Pola 1: overflow-clip langsung + .sticky-page-thead) */}
      <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full text-left border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white uppercase font-bold tracking-wider">
            <tr>
              <th className="px-5 py-3 border-b border-indigo-900/40">Nama Lengkap</th>
              <th className="px-5 py-3 border-b border-indigo-900/40">NUPTK/NIP</th>
              <th className="px-5 py-3 border-b border-indigo-900/40 text-center">Tanggal Keluar</th>
              <th className="px-5 py-3 border-b border-indigo-900/40 text-center">Status</th>
              <th className="px-5 py-3 border-b border-indigo-900/40 text-center">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm">
            {isLoading ? (
              [1, 2, 3, 4].map((n) => (
                <tr key={`skel-non-${n}`}>
                  <td colSpan="5" className="p-2.5 border-b border-gray-100">
                    <div className="h-9 rounded-xl bg-gray-200 animate-pulse" />
                  </td>
                </tr>
              ))
            ) : filteredData.length === 0 ? (
                <tr>
                  <td colSpan="5" className="px-6 py-10 text-center text-gray-400">
                    Tidak ada data pegawai nonaktif.
                  </td>
                </tr>
              ) : (
                filteredData.map((item, idx) => (
                  <tr key={idx} className="hover:bg-red-50 transition">
                    <td className="px-6 py-4 font-semibold text-gray-800">{item.nama}</td>
                    <td className="px-6 py-4 text-gray-600">{item.nuptk || '-'}</td>
                    <td className="px-6 py-4 text-gray-600">{item.tanggal_keluar || '-'}</td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-1 rounded text-xs font-semibold bg-red-100 text-red-700">
                        Nonaktif
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <div className="flex justify-center gap-1.5">
                        <button type="button" onClick={() => handleOpenDetail(item)} className="inline-flex items-center gap-1 text-primary bg-primaryContainer hover:bg-indigo-100 px-2.5 py-1.5 rounded-[8px] text-xs font-semibold transition cursor-pointer whitespace-nowrap" title="Detail Pegawai">
                          <Info size={13} />
                          <span>Detail</span>
                        </button>
                        <button type="button" onClick={() => handleReactivate(item)} className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-[8px] text-xs font-semibold transition cursor-pointer whitespace-nowrap" title="Aktifkan Kembali">
                          <UserCheck size={13} />
                          <span>Aktifkan</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
      </div>

      {/* --- MODAL DETAIL PEGAWAI --- */}
      {isDetailModalOpen && selectedGuruDetail && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex justify-center items-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-red-600 p-4 flex justify-between items-center text-white">
              <h3 className="font-bold text-lg flex items-center gap-2"><Info size={20} /> Detail Pegawai Nonaktif</h3>
              <button onClick={() => setIsDetailModalOpen(false)} className="hover:bg-white/20 p-1 rounded-lg transition"><X size={20} /></button>
            </div>
            <div className="p-6 overflow-y-auto">
              <div className="flex flex-col items-center mb-6">
                <div className="w-24 h-24 bg-gray-200 rounded-full flex items-center justify-center mb-3">
                   <span className="text-gray-500 font-bold text-3xl">{selectedGuruDetail.nama?.charAt(0) || '?'}</span>
                </div>
                <h4 className="text-xl font-bold text-gray-800 text-center">{selectedGuruDetail.nama}</h4>
                <span className="bg-red-100 text-red-700 px-3 py-1 rounded-full text-xs font-bold mt-2">Nonaktif sejak {selectedGuruDetail.tanggal_keluar || '-'}</span>
              </div>
              <div className="space-y-4">
                <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <p className="text-xs text-gray-500 uppercase font-semibold">NUPTK</p>
                  <p className="font-medium text-gray-800">{selectedGuruDetail.nuptk || '-'}</p>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <p className="text-xs text-gray-500 uppercase font-semibold">NIP</p>
                  <p className="font-medium text-gray-800">{selectedGuruDetail.nip || '-'}</p>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <p className="text-xs text-gray-500 uppercase font-semibold">Jenis Kelamin</p>
                  <p className="font-medium text-gray-800">{selectedGuruDetail.jenis_kelamin || '-'}</p>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <p className="text-xs text-gray-500 uppercase font-semibold">Nomor HP</p>
                  <p className="font-medium text-gray-800">{selectedGuruDetail.no_hp || '-'}</p>
                </div>
                <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <p className="text-xs text-gray-500 uppercase font-semibold">Alamat</p>
                  <p className="font-medium text-gray-800">{selectedGuruDetail.alamat || '-'}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
