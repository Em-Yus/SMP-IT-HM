import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Send, Upload } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';
import { Turnstile } from '@marsidev/react-turnstile';

export default function PendaftaranSiswa() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  
  // Data Master
  const [kelasList, setKelasList] = useState([]);
  
  // Form State
  const [formData, setFormData] = useState({
    nipd: '',
    nik: '',
    nisn: '',
    nama: '',
    tempat_lahir: '',
    tanggal_lahir: '',
    jenis_kelamin: '',
    alamat_detail: '',
    rt: '',
    rw: '',
    desa: '',
    kecamatan: '',
    kabupaten: '',
    provinsi: '',
    wa_siswa: '',
    kelas: '',
    angkatan: new Date().getFullYear().toString(),
    tahun_ajaran: `${new Date().getFullYear()}/${new Date().getFullYear() + 1}`,
    tanggal_masuk: new Date().toISOString().split('T')[0],
    status_siswa: 'Baru',
    sekolah_asal: '',
    nama_ayah: '',
    nama_ibu: '',
    nama_wali: '',
    wa_ortu: ''
  });
  
  const [fotoFile, setFotoFile] = useState(null);
  const [fotoPreview, setFotoPreview] = useState(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef();

  // Load Dropdowns
  useEffect(() => {
    const fetchKelas = async () => {
      try {
        const { data, error } = await supabase
          .from('data_kelas')
          .select('nama_kelas')
          .order('nama_kelas');
        if (!error && data) {
          setKelasList(data);
        }
      } catch (err) {
        console.error("Gagal memuat kelas:", err);
      }
    };
    fetchKelas();
  }, []);

  const currentYear = new Date().getFullYear();
  const angkatanOptions = [];
  for (let y = currentYear - 3; y <= currentYear + 3; y++) {
    angkatanOptions.push(y);
  }

  const currentMonth = new Date().getMonth();
  let activeTaStartYear = (currentMonth < 6) ? currentYear - 1 : currentYear;
  const taOptions = [];
  for (let y = activeTaStartYear - 3; y <= activeTaStartYear + 3; y++) {
    taOptions.push(`${y}/${y + 1}`);
  }

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleFotoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setFotoFile(file);
      const reader = new FileReader();
      reader.onload = (e) => setFotoPreview(e.target.result);
      reader.readAsDataURL(file);
    }
  };

  const toProperCase = (str) => {
    if (!str) return '';
    return str.toLowerCase().replace(/\b\w/g, s => s.toUpperCase());
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!turnstileToken) {
      Swal.fire({
        icon: 'warning',
        title: 'Verifikasi CAPTCHA',
        text: 'Mohon selesaikan verifikasi CAPTCHA terlebih dahulu.'
      });
      return;
    }

    setLoading(true);
    try {
      let fotoUrl = null;

      // 1. Upload Foto
      if (fotoFile) {
        const fileExt = fotoFile.name.split('.').pop();
        const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
        const filePath = `foto_siswa/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('berkas_ppdb')
          .upload(filePath, fotoFile);

        if (uploadError) throw new Error('Gagal mengupload foto: ' + uploadError.message);

        const { data: publicUrlData } = supabase.storage
          .from('berkas_ppdb')
          .getPublicUrl(filePath);

        fotoUrl = publicUrlData.publicUrl;
      }

      // 2. Siapkan Payload
      const payload = {
        cf_turnstile_token: turnstileToken,
        nik: formData.nik,
        nisn: formData.nisn || null,
        nama: toProperCase(formData.nama),
        tempat_lahir: toProperCase(formData.tempat_lahir),
        tanggal_lahir: formData.tanggal_lahir,
        jenis_kelamin: formData.jenis_kelamin,
        alamat_detail: toProperCase(formData.alamat_detail),
        rt: formData.rt,
        rw: formData.rw,
        desa: toProperCase(formData.desa),
        kecamatan: toProperCase(formData.kecamatan),
        kabupaten: toProperCase(formData.kabupaten),
        provinsi: toProperCase(formData.provinsi),
        wa_siswa: formData.wa_siswa || null,
        kelas: formData.kelas,
        angkatan: formData.angkatan,
        tahun_ajaran: formData.tahun_ajaran,
        tanggal_masuk: formData.tanggal_masuk,
        status_siswa: formData.status_siswa,
        sekolah_asal: toProperCase(formData.sekolah_asal),
        nama_ayah: toProperCase(formData.nama_ayah),
        nama_ibu: toProperCase(formData.nama_ibu),
        nama_wali: formData.nama_wali ? toProperCase(formData.nama_wali) : null,
        wa_ortu: formData.wa_ortu,
        foto_url: fotoUrl
      };

      // 3. Kirim ke Backend
      const response = await fetch('/.netlify/functions/register-siswa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const rawText = await response.text();
      let result = {};
      try {
        result = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(
          'Layanan pendaftaran server sedang tidak merespons dengan benar. Silakan coba beberapa saat lagi.'
        );
      }

      if (!response.ok) {
        throw new Error(result.error || 'Terjadi kesalahan pada server.');
      }

      Swal.fire({
        icon: 'success',
        title: 'Alhamdulillah!',
        text: 'Data pendaftaran berhasil dikirim dan tersimpan di sistem.',
        confirmButtonColor: '#2a2c87'
      }).then(() => {
        navigate('/');
      });

    } catch (error) {
      console.error('Submit Error:', error);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mengirim',
        text: error.message || 'Terjadi kesalahan saat menyimpan data. Silakan coba lagi.',
      });
      setTurnstileToken('');
      turnstileRef.current?.reset();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#f8fafc] text-gray-800 font-sans min-h-dvh flex flex-col">
      {/* Header */}
      <header className="bg-white/95 backdrop-blur-sm border-b border-gray-200 sticky top-0 z-50">
        <div className="max-w-[920px] mx-auto px-[16px] sm:px-[26px] py-[14px] flex justify-between items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <img src="https://www.e-ujian.com/smpithm/logo" alt="Logo" className="w-10 h-10 object-contain bg-gray-50 rounded-[10px] p-1 border border-gray-100 shrink-0" />
            <div className="min-w-0">
              <h1 className="font-bold text-[16px] sm:text-[18px] text-primary leading-tight truncate">PPDB / SPMB Online</h1>
              <p className="text-[12px] text-gray-500 truncate">SMP IT Hidayatul Mubtadi-ien</p>
            </div>
          </div>
          <Link to="/" className="inline-flex items-center gap-[6px] px-[16px] py-[10px] rounded-[10px] bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-primary text-[13px] font-semibold transition shrink-0">
            <ArrowLeft size={16} /> <span className="hidden sm:inline">Kembali ke Beranda</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[920px] w-full mx-auto px-[16px] sm:px-[26px] py-[26px] flex-grow">
        <div className="bg-white rounded-[16px] shadow-sm overflow-hidden border border-gray-200">
          <div className="p-[26px] text-center bg-primary/5 border-b border-gray-200">
            <h2 className="text-[20px] sm:text-[26px] font-bold text-primary mb-[6px]">Formulir Pendaftaran Siswa Baru</h2>
            <p className="text-gray-600">Mohon isi data di bawah ini dengan benar dan lengkap sesuai dokumen asli.</p>
          </div>

          <form onSubmit={handleSubmit} className="p-8 space-y-10">
            {/* A. IDENTITAS */}
            <section>
              <h3 className="flex items-center text-xl font-bold text-primary mb-6 border-b pb-2">
                <span className="bg-primary text-white w-8 h-8 rounded-full flex items-center justify-center text-sm mr-3">A</span>
                IDENTITAS CALON SISWA
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-semibold mb-2">NIK <span className="text-red-500">*</span></label>
                  <input type="text" inputMode="numeric" pattern="[0-9]*" name="nik" required value={formData.nik} onChange={(e) => { const val = e.target.value.replace(/\D/g, ''); setFormData(prev => ({ ...prev, nik: val })); }} onKeyDown={(e) => { if(e.key.length === 1 && !/[0-9]/.test(e.key)) e.preventDefault(); }} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="16 digit NIK" maxLength="16" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">NISN <span className="text-red-500">*</span></label>
                  <input type="text" inputMode="numeric" pattern="[0-9]{10}" title="NISN harus terdiri dari 10 digit angka" name="nisn" required value={formData.nisn} onChange={(e) => { const val = e.target.value.replace(/\D/g, ''); setFormData(prev => ({ ...prev, nisn: val })); }} onKeyDown={(e) => { if(e.key.length === 1 && !/[0-9]/.test(e.key)) e.preventDefault(); }} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="10 digit NISN (digunakan untuk login)" maxLength="10" />
                  <p className="text-xs text-gray-500 mt-1">Wajib diisi (10 digit) karena digunakan bersama Tanggal Lahir untuk login portal siswa.</p>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">NIPD (Nomor Induk Peserta Didik)</label>
                  <input
                    type="text"
                    readOnly
                    value="Diterbitkan Panitia SPMB setelah verifikasi"
                    className="w-full px-4 py-2 border border-dashed border-gray-300 rounded-lg bg-gray-50 text-gray-500 text-sm italic cursor-not-allowed"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    NIPD akan dibuat dan diberikan oleh tim verifikasi Panitia SPMB setelah data pendaftaran diverifikasi.
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Nama Lengkap <span className="text-red-500">*</span></label>
                  <input type="text" name="nama" required value={formData.nama} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" placeholder="Sesuai Akta Kelahiran" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Tempat Lahir <span className="text-red-500">*</span></label>
                  <input type="text" name="tempat_lahir" required value={formData.tempat_lahir} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Tanggal Lahir <span className="text-red-500">*</span></label>
                  <input type="date" name="tanggal_lahir" required value={formData.tanggal_lahir} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Jenis Kelamin <span className="text-red-500">*</span></label>
                  <select name="jenis_kelamin" required value={formData.jenis_kelamin} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary">
                    <option value="">-- Pilih --</option>
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>
              </div>
            </section>

            {/* B. ALAMAT */}
            <section>
              <h3 className="flex items-center text-xl font-bold text-primary mb-6 border-b pb-2">
                <span className="bg-primary text-white w-8 h-8 rounded-full flex items-center justify-center text-sm mr-3">B</span>
                ALAMAT TEMPAT TINGGAL
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="md:col-span-2">
                  <label className="block text-sm font-semibold mb-2">Dusun / Jalan / Gang <span className="text-red-500">*</span></label>
                  <input type="text" name="alamat_detail" required value={formData.alamat_detail} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" placeholder="Contoh: Dsn. Sukaseneng, Gg. Yayasan" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-2">RT <span className="text-red-500">*</span></label>
                    <input type="number" min="1" name="rt" required value={formData.rt} onChange={(e) => { const val = e.target.value; if(val === '' || (parseInt(val) > 0)) { handleInputChange(e); } }} onKeyDown={(e) => { if(e.key === '-' || e.key === 'e' || e.key === '.' || e.key === ',') e.preventDefault(); }} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-2">RW <span className="text-red-500">*</span></label>
                    <input type="number" min="1" name="rw" required value={formData.rw} onChange={(e) => { const val = e.target.value; if(val === '' || (parseInt(val) > 0)) { handleInputChange(e); } }} onKeyDown={(e) => { if(e.key === '-' || e.key === 'e' || e.key === '.' || e.key === ',') e.preventDefault(); }} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Desa / Kelurahan <span className="text-red-500">*</span></label>
                  <input type="text" name="desa" required value={formData.desa} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Kecamatan <span className="text-red-500">*</span></label>
                  <input type="text" name="kecamatan" required value={formData.kecamatan} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Kabupaten / Kota <span className="text-red-500">*</span></label>
                  <input type="text" name="kabupaten" required value={formData.kabupaten} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Provinsi <span className="text-red-500">*</span></label>
                  <input type="text" name="provinsi" required value={formData.provinsi} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
              </div>
            </section>

            {/* C. KONTAK SISWA */}
            <section>
              <h3 className="flex items-center text-xl font-bold text-primary mb-6 border-b pb-2">
                <span className="bg-primary text-white w-8 h-8 rounded-full flex items-center justify-center text-sm mr-3">C</span>
                KONTAK SISWA
              </h3>
              <div>
                <label className="block text-sm font-semibold mb-2">No. WhatsApp Siswa (Aktif)</label>
                <input type="tel" name="wa_siswa" value={formData.wa_siswa} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="08xxxxxxxxxx" />
              </div>
            </section>

            {/* D. DATA AKADEMIK */}
            <section>
              <h3 className="flex items-center text-xl font-bold text-primary mb-6 border-b pb-2">
                <span className="bg-primary text-white w-8 h-8 rounded-full flex items-center justify-center text-sm mr-3">D</span>
                DATA AKADEMIK
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-semibold mb-2">Daftar Ke Kelas <span className="text-red-500">*</span></label>
                  <select name="kelas" required value={formData.kelas} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary">
                    <option value="">-- Pilih Kelas --</option>
                    {kelasList.map((k, i) => <option key={i} value={k.nama_kelas}>{k.nama_kelas}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Angkatan (Tahun Masuk)</label>
                  <select name="angkatan" value={formData.angkatan} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary">
                    {angkatanOptions.map(y => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Tahun Ajaran</label>
                  <select name="tahun_ajaran" value={formData.tahun_ajaran} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary">
                    {taOptions.map(ta => <option key={ta} value={ta}>{ta}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Tanggal Masuk</label>
                  <input type="date" name="tanggal_masuk" value={formData.tanggal_masuk} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Status Siswa <span className="text-red-500">*</span></label>
                  <select name="status_siswa" required value={formData.status_siswa} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary">
                    <option value="Baru">Baru</option>
                    <option value="Pindahan">Pindahan</option>
                    <option value="Cabang">Cabang</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-sm font-semibold mb-2">Asal Sekolah (SD/MI) <span className="text-red-500">*</span></label>
                  <input type="text" name="sekolah_asal" required value={formData.sekolah_asal} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
              </div>
            </section>

            {/* E. IDENTITAS ORANG TUA */}
            <section>
              <h3 className="flex items-center text-xl font-bold text-primary mb-6 border-b pb-2">
                <span className="bg-primary text-white w-8 h-8 rounded-full flex items-center justify-center text-sm mr-3">E</span>
                IDENTITAS ORANG TUA / WALI
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold mb-2">Nama Ayah Kandung <span className="text-red-500">*</span></label>
                  <input type="text" name="nama_ayah" required value={formData.nama_ayah} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Nama Ibu Kandung <span className="text-red-500">*</span></label>
                  <input type="text" name="nama_ibu" required value={formData.nama_ibu} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-2">Nama Wali (Jika ada)</label>
                  <input type="text" name="nama_wali" value={formData.nama_wali} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary capitalize" />
                </div>
              </div>
            </section>

            {/* F. KONTAK ORANG TUA */}
            <section>
              <h3 className="flex items-center text-xl font-bold text-primary mb-6 border-b pb-2">
                <span className="bg-primary text-white w-8 h-8 rounded-full flex items-center justify-center text-sm mr-3">F</span>
                KONTAK ORANG TUA
              </h3>
              <div>
                <label className="block text-sm font-semibold mb-2">No. WhatsApp Orang Tua / Wali (Aktif) <span className="text-red-500">*</span></label>
                <input type="tel" name="wa_ortu" required value={formData.wa_ortu} onChange={handleInputChange} className="w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="Misal: 62812... atau 6012..." />
                <p className="text-xs text-gray-500 mt-1">Gunakan kode negara (tanpa + atau 0 di awal). Contoh: 628123456789</p>
              </div>
            </section>

            {/* G. UPLOAD FOTO */}
            <section>
              <h3 className="flex items-center text-xl font-bold text-primary mb-6 border-b pb-2">
                <span className="bg-primary text-white w-8 h-8 rounded-full flex items-center justify-center text-sm mr-3">G</span>
                FOTO DIRI
              </h3>
              <div className="bg-gray-50 p-6 rounded-lg border border-dashed border-gray-400 text-center">
                <label className="block text-sm font-semibold mb-4">Upload Pas Foto (Format JPG/PNG, Max 2MB)</label>
                <input type="file" accept="image/*" onChange={handleFotoChange} className="w-full max-w-xs text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-primary file:text-white hover:file:bg-blue-800" />
                {fotoPreview && (
                  <div className="mt-4">
                    <img src={fotoPreview} className="w-32 h-40 object-cover mx-auto rounded border shadow-sm" alt="Preview Foto" />
                  </div>
                )}
              </div>
            </section>

            {/* TOMBOL SUBMIT */}
            <div className="pt-6">
              <div className="mb-4 flex justify-center">
                <Turnstile
                  siteKey="0x4AAAAAADNI882pWId6yER0"
                  ref={turnstileRef}
                  onSuccess={(token) => setTurnstileToken(token)}
                  options={{ theme: 'light' }}
                />
              </div>

              <button type="submit" disabled={loading} className="w-full bg-[#85c226] hover:bg-green-600 text-white font-bold py-4 rounded-xl text-lg shadow-lg transform transition hover:scale-[1.02] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                {loading ? (
                  <>Memvalidasi & Mengirim Data...</>
                ) : (
                  <><span>KIRIM FORMULIR</span><Send size={20} /></>
                )}
              </button>
            </div>
          </form>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-primary text-white py-6 text-center mt-auto">
        <p className="text-sm opacity-80">&copy; 2026 SMP IT Hidayatul Mubtadi-ien Compreng</p>
      </footer>
    </div>
  );
}
