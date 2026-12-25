import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { Image as ImageIcon, Trash2, Upload, RefreshCw, Folder, Calendar, Edit3 } from 'lucide-react';
import Swal from 'sweetalert2';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function CmsGaleri() {
  const stickyHeaderRef = useStickyPageHeader();
  const [albums, setAlbums] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  
  const [albumNameInput, setAlbumNameInput] = useState('');
  const [albumDateInput, setAlbumDateInput] = useState(new Date().toISOString().split('T')[0]);

  const fetchGaleri = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('cms_galeri')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      
      // Group by album_name
      const grouped = {};
      (data || []).forEach(item => {
         const album = item.album_name || 'Kegiatan Umum';
         if (!grouped[album]) {
            grouped[album] = {
               date: item.album_date || item.created_at.split('T')[0],
               images: []
            };
         }
         grouped[album].images.push(item);
      });
      
      setAlbums(grouped);
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data galeri.' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchGaleri();
  }, []);

  const handleFileUpload = async (e) => {
    if (!albumNameInput.trim()) {
       Swal.fire('Perhatian', 'Silakan ketikkan Nama Kegiatan / Album terlebih dahulu sebelum memilih foto.', 'info');
       e.target.value = '';
       return;
    }

    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    const validFiles = files;

    setIsUploading(true);
    Swal.fire({ title: `Mengunggah ${validFiles.length} foto...`, allowOutsideClick: false, didOpen: () => { Swal.showLoading(); } });

    try {
      const uploadPromises = validFiles.map(async (file) => {
        const fileExt = file.name.split('.').pop();
        const fileName = `galeri_${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
        const filePath = `galeri/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('berkas_ppdb')
          .upload(filePath, file);

        if (uploadError) throw uploadError;

        const { data: urlData } = supabase.storage
          .from('berkas_ppdb')
          .getPublicUrl(filePath);

        return urlData.publicUrl;
      });

      const uploadedUrls = await Promise.all(uploadPromises);

      // Simpan URL, nama album, dan tanggal ke tabel
      const dbPayload = uploadedUrls.map(url => ({ 
         url: url,
         album_name: albumNameInput.trim(),
         album_date: albumDateInput || new Date().toISOString().split('T')[0]
      }));
      const { error: dbError } = await supabase.from('cms_galeri').insert(dbPayload);
      
      if (dbError) throw dbError;

      Swal.fire({ icon: 'success', title: 'Berhasil', text: `${uploadedUrls.length} foto berhasil ditambahkan ke album "${albumNameInput}".` });
      setAlbumNameInput('');
      setAlbumDateInput(new Date().toISOString().split('T')[0]);
      fetchGaleri();
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal Mengunggah', text: err.message });
    } finally {
      setIsUploading(false);
      e.target.value = ''; // Reset input
    }
  };

  const handleDelete = async (id) => {
    const result = await Swal.fire({
      title: 'Hapus Foto?',
      text: "Foto ini akan dihapus dari sistem dan tidak muncul lagi di halaman depan.",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, Hapus!'
    });

    if (result.isConfirmed) {
      Swal.fire({ title: 'Menghapus...', allowOutsideClick: false, didOpen: () => { Swal.showLoading(); } });
      try {
        const { error } = await supabase.from('cms_galeri').delete().eq('id', id);
        if (error) throw error;
        
        Swal.fire('Terhapus!', 'Foto berhasil dihapus.', 'success');
        fetchGaleri();
      } catch (err) {
        console.error(err);
        Swal.fire('Gagal', 'Terjadi kesalahan saat menghapus foto.', 'error');
      }
    }
  };

  const handleDeleteAlbum = async (albumName, albumImages) => {
    const result = await Swal.fire({
      title: `Hapus Album "${albumName}"?`,
      text: `Ini akan menghapus seluruh ${albumImages.length} foto di dalam album ini dari sistem.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, Hapus Semua!'
    });

    if (result.isConfirmed) {
      Swal.fire({ title: 'Menghapus Album...', allowOutsideClick: false, didOpen: () => { Swal.showLoading(); } });
      try {
        const idsToDelete = albumImages.map(img => img.id);
        const { error } = await supabase.from('cms_galeri').delete().in('id', idsToDelete);
        if (error) throw error;
        
        Swal.fire('Terhapus!', 'Album berhasil dihapus.', 'success');
        fetchGaleri();
      } catch (err) {
        console.error(err);
        Swal.fire('Gagal', 'Terjadi kesalahan saat menghapus album.', 'error');
      }
    }
  };

  const formatDate = (dateString) => {
    if (!dateString) return '-';
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  };

  return (
    <div className="space-y-[26px] pb-12">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <ImageIcon size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Pengaturan Galeri Website
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Buat album kegiatan baru, lengkapi tanggalnya, dan kelola foto-foto di dalamnya ({Object.keys(albums).length} album).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-[10px]">
            <button
              onClick={fetchGaleri}
              disabled={isLoading}
              className="bg-white border border-gray-200 text-gray-700 px-[16px] py-[10px] rounded-[10px] font-bold hover:bg-gray-50 transition flex items-center gap-[6px] text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>
      </header>

      {/* Form Upload */}
      <div className="bg-white p-[26px] rounded-[16px] shadow-sm border border-gray-200 flex flex-col lg:flex-row gap-[16px] items-stretch lg:items-end">
        <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-[1.618fr_1fr] gap-[16px]">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-[6px]">
              Nama Kegiatan / Album Baru
            </label>
            <input
              type="text"
              placeholder="Contoh: Perkemahan Jumat Sabtu"
              value={albumNameInput}
              onChange={(e) => setAlbumNameInput(e.target.value)}
              className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-[13px] transition"
            />
          </div>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-[6px]">
              Tanggal Pelaksanaan
            </label>
            <input
              type="date"
              value={albumDateInput}
              onChange={(e) => setAlbumDateInput(e.target.value)}
              className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-[13px] transition"
            />
          </div>
        </div>
        <div className="w-full lg:w-auto">
          <label className={`w-full lg:w-auto flex items-center justify-center gap-[6px] px-[26px] py-[10px] rounded-[10px] font-bold text-xs text-white shadow-sm transition ${isUploading || !albumNameInput.trim() ? 'bg-gray-300 cursor-not-allowed' : 'bg-primary hover:bg-primary/90 cursor-pointer'}`}>
            <Upload size={15} /> {isUploading ? 'Mengunggah...' : 'Pilih Foto & Upload'}
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleFileUpload}
              disabled={isUploading || !albumNameInput.trim()}
            />
          </label>
        </div>
      </div>

      {/* Galeri Grid per Album */}
      <div className="space-y-[26px]">
        {isLoading ? (
          <div className="bg-white p-[26px] rounded-[16px] border border-gray-200 shadow-sm space-y-4">
            <div className="h-5 w-48 bg-gray-200 rounded animate-pulse" />
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-[16px]">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="aspect-square bg-gray-200 rounded-[16px] animate-pulse" />
              ))}
            </div>
          </div>
        ) : Object.keys(albums).length === 0 ? (
          <div className="text-center py-16 bg-white rounded-[16px] border border-gray-200 shadow-sm">
            <Folder size={52} className="mx-auto mb-3 text-gray-300" />
            <p className="text-base font-bold text-gray-700">Belum ada album kegiatan.</p>
            <p className="text-[13px] text-gray-500 mt-1">Ketikkan nama album di atas beserta tanggalnya, lalu unggah foto pertama {getSapaanPegawai()}.</p>
          </div>
        ) : (
          Object.keys(albums).sort((a, b) => new Date(albums[b].date) - new Date(albums[a].date)).map((albumName, idx) => (
            <div key={idx} className="bg-white p-[26px] rounded-[16px] shadow-sm border border-gray-200">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px] mb-[16px] border-b border-gray-100 pb-[16px]">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-primary flex items-center gap-[10px] flex-wrap">
                    <Folder className="text-primary shrink-0" size={20} />
                    <span className="break-words">{albumName}</span>
                    <span className="bg-primaryContainer text-primary text-[11px] px-[10px] py-[4px] rounded-full font-bold">
                      {albums[albumName].images.length} Foto
                    </span>
                  </h3>
                  <p className="text-xs text-gray-500 flex items-center gap-1.5 mt-1.5 font-medium">
                    <Calendar size={13} className="text-primary" /> {formatDate(albums[albumName].date)}
                  </p>
                </div>
                <div className="flex items-center gap-[6px] shrink-0">
                  <button
                    onClick={async () => {
                      const { value: newAlbumName } = await Swal.fire({
                        title: 'Edit Nama Album',
                        input: 'text',
                        inputLabel: 'Nama Kegiatan / Album Baru',
                        inputValue: albumName,
                        showCancelButton: true,
                        confirmButtonText: 'Simpan',
                        cancelButtonText: 'Batal',
                        confirmButtonColor: '#1E257F',
                        inputValidator: (value) => {
                          if (!value || !value.trim()) {
                            return 'Nama album tidak boleh kosong!';
                          }
                        }
                      });

                      if (newAlbumName && newAlbumName.trim() !== albumName) {
                        Swal.fire({ title: 'Menyimpan...', allowOutsideClick: false, didOpen: () => { Swal.showLoading(); } });
                        try {
                          const { error } = await supabase
                            .from('cms_galeri')
                            .update({ album_name: newAlbumName.trim() })
                            .eq('album_name', albumName);

                          if (error) throw error;

                          Swal.fire('Berhasil!', 'Nama album telah diperbarui.', 'success');
                          fetchGaleri();
                        } catch (err) {
                          console.error(err);
                          Swal.fire('Gagal', 'Terjadi kesalahan saat mengedit nama album.', 'error');
                        }
                      }
                    }}
                    className="text-primary hover:text-white hover:bg-primary bg-primaryContainer border border-indigo-200 hover:border-transparent px-[10px] py-[6px] rounded-[10px] transition text-xs font-bold inline-flex items-center gap-[4px]"
                  >
                    <Edit3 size={13} /> Edit Nama
                  </button>
                  <button
                    onClick={() => handleDeleteAlbum(albumName, albums[albumName].images)}
                    className="text-red-700 hover:text-white hover:bg-red-600 bg-red-50 border border-red-200 hover:border-transparent px-[10px] py-[6px] rounded-[10px] transition text-xs font-bold inline-flex items-center gap-[4px]"
                  >
                    <Trash2 size={13} /> Hapus
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-[16px]">
                {albums[albumName].images.map((item) => (
                  <div key={item.id} className="relative group overflow-hidden aspect-square bg-gray-100 rounded-[10px] border border-gray-200">
                    <img src={item.url} alt="Galeri" className="w-full h-full object-cover transition duration-300 group-hover:scale-105" loading="lazy" />

                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-300 flex items-center justify-center">
                      <button
                        onClick={() => handleDelete(item.id)}
                        className="bg-red-600 hover:bg-red-700 text-white p-2.5 rounded-full shadow-lg transform translate-y-3 group-hover:translate-y-0 transition duration-300"
                        title="Hapus Foto"
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
