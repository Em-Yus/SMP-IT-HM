import { useState, useEffect, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import { Settings, Save, Image as ImageIcon, RefreshCw, Loader2 } from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function CmsBeranda() {
  const stickyHeaderRef = useStickyPageHeader();
  const [formData, setFormData] = useState({
    tagline: '',
    sejarah_1: '',
    sejarah_2: ''
  });
  
  const [heroImgUrl, setHeroImgUrl] = useState('');
  const [profilImgUrl, setProfilImgUrl] = useState('');
  
  const [heroFile, setHeroFile] = useState(null);
  const [profilFile, setProfilFile] = useState(null);
  
  const [heroPreview, setHeroPreview] = useState(null);
  const [profilPreview, setProfilPreview] = useState(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const fetchCmsData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('cms_beranda')
        .select('*')
        .eq('id', 1)
        .single();
        
      if (error && error.code !== 'PGRST116') throw error; // PGRST116 is no rows returned

      if (data) {
        setFormData({
          tagline: data.tagline || '',
          sejarah_1: data.sejarah_1 || '',
          sejarah_2: data.sejarah_2 || ''
        });
        setHeroImgUrl(data.hero_img || '');
        setProfilImgUrl(data.profil_img || '');
        setHeroPreview(data.hero_img || '');
        setProfilPreview(data.profil_img || '');
      }
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data pengaturan beranda' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCmsData();
  }, []);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
  };

  const handleFileChange = (e, type) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        Swal.fire({ icon: 'warning', title: 'File Terlalu Besar', text: 'Maksimal ukuran foto adalah 2MB' });
        e.target.value = '';
        return;
      }
      
      const reader = new FileReader();
      reader.onloadend = () => {
        if (type === 'hero') {
          setHeroFile(file);
          setHeroPreview(reader.result);
        } else {
          setProfilFile(file);
          setProfilPreview(reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const uploadImage = async (file, prefix) => {
    const fileExt = file.name.split('.').pop();
    const fileName = `cms_${prefix}_${Date.now()}.${fileExt}`;
    const filePath = `cms/${fileName}`;

    const { error: uploadError } = await supabase.storage
      .from('berkas_ppdb')
      .upload(filePath, file, { upsert: true });

    if (uploadError) throw uploadError;

    const { data: urlData } = supabase.storage
      .from('berkas_ppdb')
      .getPublicUrl(filePath);

    return urlData.publicUrl;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    Swal.fire({ title: 'Menyimpan Perubahan...', allowOutsideClick: false, didOpen: () => { Swal.showLoading(); } });

    try {
      let finalHeroUrl = heroImgUrl;
      let finalProfilUrl = profilImgUrl;

      // Jika ada file baru yang diunggah
      if (heroFile) {
        finalHeroUrl = await uploadImage(heroFile, 'hero');
      }
      if (profilFile) {
        finalProfilUrl = await uploadImage(profilFile, 'profil');
      }

      const payload = {
        tagline: formData.tagline,
        sejarah_1: formData.sejarah_1,
        sejarah_2: formData.sejarah_2,
        hero_img: finalHeroUrl,
        profil_img: finalProfilUrl,
        updated_at: new Date()
      };

      // Upsert data dengan id 1
      const { error } = await supabase
        .from('cms_beranda')
        .upsert({ id: 1, ...payload });

      if (error) throw error;

      Swal.fire({ icon: 'success', title: 'Berhasil', text: 'Pengaturan beranda telah diperbarui.' });
      
      // Update state dengan url yang baru
      setHeroImgUrl(finalHeroUrl);
      setProfilImgUrl(finalProfilUrl);
      setHeroFile(null);
      setProfilFile(null);
      
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal Menyimpan', text: err.message });
    } finally {
      setIsSaving(false);
    }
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
              <Settings size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Pengaturan Beranda (Landing Page)
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Ubah foto hero, tagline, foto profil, dan sejarah sekolah pada halaman utama website.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-[10px]">
            <button
              type="button"
              onClick={fetchCmsData}
              disabled={isLoading || isSaving}
              className="bg-white border border-gray-200 text-gray-700 px-[16px] py-[10px] rounded-[10px] font-bold hover:bg-gray-50 transition flex items-center gap-[6px] text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              type="submit"
              form="cms-beranda-form"
              disabled={isSaving || isLoading}
              className="bg-primary hover:bg-primary/90 text-white px-[16px] py-[10px] rounded-[10px] font-bold shadow-sm transition flex items-center gap-[6px] text-xs disabled:opacity-50"
            >
              {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>{isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
            </button>
          </div>
        </div>
      </header>

      {isLoading ? (
        <div className="space-y-[26px]">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-white p-[26px] rounded-[16px] border border-gray-200 shadow-sm space-y-4">
              <div className="h-5 w-48 bg-gray-200 rounded animate-pulse" />
              <div className="h-28 w-full bg-gray-200 rounded-xl animate-pulse" />
            </div>
          ))}
        </div>
      ) : (
        <form id="cms-beranda-form" onSubmit={handleSubmit} className="space-y-[26px]">
          {/* Foto Hero (Golden Ratio 38.2% : 61.8%) */}
          <div className="bg-white p-[26px] rounded-[16px] shadow-sm border border-gray-200">
            <h3 className="text-base font-bold text-primary mb-[16px] pb-[10px] border-b border-gray-100 flex items-center gap-[10px]">
              <ImageIcon size={18} /> Latar Belakang Utama (Hero Image)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1.618fr] gap-[26px] items-center">
              <div className="space-y-[16px]">
                <p className="text-[13px] leading-[21px] text-gray-600">
                  Gambar ini menjadi latar belakang penuh di bagian teratas website. Disarankan resolusi landscape (misal: 1920×1080) agar tajam di layar desktop.
                </p>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => handleFileChange(e, 'hero')}
                  className="block w-full overflow-hidden text-ellipsis text-xs text-gray-600 file:mr-3 file:py-2 file:px-4 file:rounded-[10px] file:border file:border-indigo-200 file:text-xs file:font-bold file:bg-primaryContainer file:text-primary hover:file:bg-indigo-100 cursor-pointer"
                />
              </div>
              <div className="bg-gray-50 rounded-[16px] aspect-video flex items-center justify-center overflow-hidden border border-dashed border-gray-300 relative">
                {heroPreview ? (
                  <img src={heroPreview} alt="Preview Hero" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-gray-400 text-[13px]">Belum ada gambar</span>
                )}
              </div>
            </div>
          </div>

          {/* Tagline */}
          <div className="bg-white p-[26px] rounded-[16px] shadow-sm border border-gray-200">
            <h3 className="text-base font-bold text-primary mb-[16px] pb-[10px] border-b border-gray-100">
              Tagline / Slogan Sekolah
            </h3>
            <input
              type="text"
              name="tagline"
              value={formData.tagline}
              onChange={handleInputChange}
              className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-sm transition"
              placeholder="Contoh: Mengaji - Berprestasi - Berakhlaq Terpuji"
            />
          </div>

          {/* Profil dan Sejarah (Golden Ratio 38.2% : 61.8%) */}
          <div className="bg-white p-[26px] rounded-[16px] shadow-sm border border-gray-200">
            <h3 className="text-base font-bold text-primary mb-[16px] pb-[10px] border-b border-gray-100">
              Bagian Profil &amp; Sejarah Sekolah
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1.618fr] gap-[26px] items-start">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-[10px]">
                  Foto Profil Sekolah
                </label>
                <div className="bg-gray-50 rounded-[16px] aspect-square flex items-center justify-center overflow-hidden border border-dashed border-gray-300 mb-[10px] relative">
                  {profilPreview ? (
                    <img src={profilPreview} alt="Preview Profil" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-gray-400 text-[13px]">Belum ada gambar</span>
                  )}
                </div>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => handleFileChange(e, 'profil')}
                  className="block w-full overflow-hidden text-ellipsis text-xs text-gray-600 file:mr-2 file:py-2 file:px-3 file:rounded-[10px] file:border file:border-indigo-200 file:text-xs file:font-bold file:bg-primaryContainer file:text-primary hover:file:bg-indigo-100 cursor-pointer"
                />
              </div>

              <div className="space-y-[16px]">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-[6px]">
                    Paragraf Sejarah 1
                  </label>
                  <textarea
                    name="sejarah_1"
                    rows="4"
                    value={formData.sejarah_1}
                    onChange={handleInputChange}
                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-[13px] leading-[21px] transition"
                    placeholder="Tuliskan sejarah berdirinya sekolah..."
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-[6px]">
                    Paragraf Sejarah 2 (Lanjutan)
                  </label>
                  <textarea
                    name="sejarah_2"
                    rows="4"
                    value={formData.sejarah_2}
                    onChange={handleInputChange}
                    className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-[13px] leading-[21px] transition"
                    placeholder="Tuliskan fokus pendidikan atau informasi tambahan..."
                  />
                </div>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
