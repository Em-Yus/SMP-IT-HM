import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  User,
  Phone,
  MapPin,
  Briefcase,
  Calendar,
  Save,
  RefreshCw,
  Shield,
  CheckCircle2,
  Edit3,
  X,
  Loader2,
  AlertCircle,
  RotateCcw,
  KeyRound,
  Camera,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { resolveOrderedUserRoles, isSamePersonName } from '../utils/dashboardHelper';

function ProfilGuruSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Memuat profil pegawai"
      className="space-y-6"
    >
      <span className="sr-only">Memuat profil pegawai...</span>

      {/* Skeleton Kartu Identitas */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm flex flex-col sm:flex-row items-center sm:items-start gap-5">
        <div className="w-20 h-20 rounded-2xl bg-gray-200 animate-pulse shrink-0" />
        <div className="space-y-2.5 flex-1 w-full">
          <div className="h-6 w-56 max-w-full bg-gray-200 rounded-lg animate-pulse" />
          <div className="h-4 w-44 bg-gray-200 rounded animate-pulse" />
          <div className="flex flex-wrap gap-2 pt-1">
            <div className="h-6 w-24 bg-gray-200 rounded-full animate-pulse" />
            <div className="h-6 w-28 bg-gray-200 rounded-full animate-pulse" />
          </div>
        </div>
      </div>

      {/* Skeleton 2 Kolom */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-5">
          <div className="h-5 w-36 bg-gray-200 rounded animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4, 5, 6].map((idx) => (
              <div key={idx} className="space-y-2">
                <div className="h-3.5 w-24 bg-gray-200 rounded animate-pulse" />
                <div className="h-11 w-full bg-gray-200 rounded-xl animate-pulse" />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-6">
          {[1, 2].map((card) => (
            <div key={card} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-3">
              <div className="h-4 w-36 bg-gray-200 rounded animate-pulse" />
              {[1, 2, 3].map((row) => (
                <div key={row} className="h-10 bg-gray-200 rounded-xl animate-pulse" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function ProfilGuru() {
  const stickyHeaderRef = useStickyPageHeader();
  const nikInputRef = useRef(null);
  const fotoInputRef = useRef(null);

  const [guru, setGuru] = useState(null);
  const [orderedRoles, setOrderedRoles] = useState([]);
  const [waliClasses, setWaliClasses] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [formData, setFormData] = useState({});
  const [nikTouched, setNikTouched] = useState(false);
  const [nikError, setNikError] = useState('');

  const fetchProfil = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const storedUser = localStorage.getItem('user_guru');
      if (!storedUser) {
        setErrorMsg('Sesi login tidak ditemukan. Silakan masuk kembali.');
        setIsLoading(false);
        return;
      }

      const userData = JSON.parse(storedUser);
      const guruId = userData.id;

      const [
        { data: dataGuru, error: errorGuru },
        { data: jabatanRows, error: errorJabatan },
        { data: kelasRows, error: errorKelas },
      ] = await Promise.all([
        supabase.from('data_guru').select('*').eq('id', guruId).single(),
        supabase.from('jabatan_guru').select('*').eq('guru_id', guruId).order('created_at', { ascending: false }),
        supabase.from('data_kelas').select('id, nama_kelas, tingkat, wali_kelas_id, wali_kelas_nama').order('nama_kelas', { ascending: true }),
      ]);

      if (errorGuru) throw errorGuru;

      setGuru(dataGuru);
      setFormData(dataGuru);

      if (errorJabatan) {
        console.warn('Error fetching jabatan:', errorJabatan);
      }
      if (errorKelas) {
        console.warn('Error fetching data_kelas:', errorKelas);
      }

      const jabatanRow = Array.isArray(jabatanRows) && jabatanRows.length > 0 ? jabatanRows[0] : null;
      const matchedWali = (kelasRows || []).filter((k) => {
        if (k.wali_kelas_id !== null && k.wali_kelas_id !== undefined && String(k.wali_kelas_id) === String(dataGuru.id)) {
          return true;
        }
        return isSamePersonName(k.wali_kelas_nama, dataGuru?.nama);
      });

      setWaliClasses(matchedWali);
      setOrderedRoles(resolveOrderedUserRoles(jabatanRow, matchedWali));
    } catch (err) {
      console.error(err);
      setErrorMsg('Gagal memuat data profil pegawai. Periksa koneksi internet lalu coba lagi.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfil();
  }, [fetchProfil]);

  const validateNikValue = (rawVal) => {
    const clean = String(rawVal || '').replace(/[^0-9]/g, '');
    if (!clean) return 'NIK wajib diisi (16 digit angka).';
    if (clean.length !== 16) return `NIK harus terdiri dari tepat 16 digit angka (saat ini ${clean.length} digit).`;
    return '';
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (name === 'nik') {
      const digitsOnly = value.replace(/[^0-9]/g, '').slice(0, 16);
      setFormData((prev) => ({ ...prev, nik: digitsOnly }));
      if (nikError) {
        setNikError(validateNikValue(digitsOnly));
      }
      return;
    }
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleNikBlur = () => {
    if (!isEditing) return;
    setNikTouched(true);
    setNikError(validateNikValue(formData.nik));
  };

  const handleStartEdit = () => {
    setFormData(guru || {});
    setNikTouched(false);
    setNikError('');
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setFormData(guru || {});
    setNikTouched(false);
    setNikError('');
    setIsEditing(false);
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !guru) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      Swal.fire({
        icon: 'warning',
        title: 'Format Tidak Didukung',
        text: 'Gunakan file gambar berformat JPG, PNG, atau WEBP.',
      });
      e.target.value = '';
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      Swal.fire({
        icon: 'warning',
        title: 'Ukuran Foto Terlalu Besar',
        text: 'Ukuran maksimal pas foto profil adalah 2 MB.',
      });
      e.target.value = '';
      return;
    }

    setIsUploadingPhoto(true);
    try {
      const fileExt = (file.name.split('.').pop() || 'jpg').toLowerCase();
      const safeKey = String(guru.nik || guru.id).replace(/[^0-9a-zA-Z]/g, '');
      const fileName = `guru_${safeKey}_${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('foto_guru')
        .upload(fileName, file, { cacheControl: '3600', upsert: false });

      if (uploadError) throw new Error('Gagal mengunggah foto: ' + uploadError.message);

      const { data: pub } = supabase.storage.from('foto_guru').getPublicUrl(fileName);
      const newFotoUrl = pub.publicUrl;

      const { error: updateErr } = await supabase
        .from('data_guru')
        .update({ foto_url: newFotoUrl })
        .eq('id', guru.id);

      if (updateErr) throw updateErr;

      const updatedGuru = { ...guru, foto_url: newFotoUrl };
      const storedUser = JSON.parse(localStorage.getItem('user_guru') || '{}');
      localStorage.setItem('user_guru', JSON.stringify({ ...storedUser, foto_url: newFotoUrl }));

      setGuru(updatedGuru);
      setFormData((prev) => ({ ...prev, foto_url: newFotoUrl }));

      Swal.fire({
        icon: 'success',
        title: 'Foto Diperbarui',
        text: 'Foto profil berhasil diganti.',
        timer: 1600,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mengunggah Foto',
        text: err?.message || 'Terjadi kesalahan saat mengunggah foto profil.',
      });
    } finally {
      setIsUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!guru) return;

    const cleanNik = String(formData.nik || '').replace(/[^0-9]/g, '');
    const validationErr = validateNikValue(cleanNik);
    setNikTouched(true);
    setNikError(validationErr);
    if (validationErr) {
      nikInputRef.current?.focus();
      return;
    }

    setIsSaving(true);
    try {
      // Cek duplikasi NIK pada pegawai lain sebelum mengubah NIK login
      if (cleanNik !== String(guru.nik || '').trim()) {
        const { data: existingNik, error: checkErr } = await supabase
          .from('data_guru')
          .select('id, nama')
          .eq('nik', cleanNik)
          .neq('id', guru.id)
          .maybeSingle();

        if (checkErr) throw checkErr;
        if (existingNik) {
          const dupMsg = 'NIK tersebut sudah terdaftar pada pegawai lain. Periksa kembali 16 digit NIK.';
          setNikError(dupMsg);
          nikInputRef.current?.focus();
          return;
        }
      }

      const updatePayload = {
        nik: cleanNik,
        no_wa: formData.no_wa || null,
        tempat_lahir: formData.tempat_lahir || null,
        tanggal_lahir: formData.tanggal_lahir || null,
        agama: formData.agama || null,
        status_perkawinan: formData.status_perkawinan || null,
        pendidikan: formData.pendidikan || null,
        alamat: formData.alamat || null,
        nama_ibu: formData.nama_ibu || null,
      };

      const { error } = await supabase
        .from('data_guru')
        .update(updatePayload)
        .eq('id', guru.id);

      if (error) throw error;

      const updatedGuru = { ...guru, ...updatePayload };
      const storedUser = JSON.parse(localStorage.getItem('user_guru') || '{}');
      localStorage.setItem('user_guru', JSON.stringify({ ...storedUser, ...updatedGuru }));

      setGuru(updatedGuru);
      setFormData(updatedGuru);
      setIsEditing(false);
      setNikTouched(false);
      setNikError('');

      Swal.fire({
        icon: 'success',
        title: 'Profil Diperbarui',
        text:
          cleanNik !== String(guru.nik || '').trim()
            ? 'Biodata dan NIK baru berhasil disimpan. Gunakan NIK baru saat masuk kembali.'
            : 'Perubahan biodata berhasil disimpan.',
        timer: 2000,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Terjadi kesalahan saat menyimpan perubahan profil.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const getInitials = (name) => {
    if (!name) return 'P';
    return name
      .split(' ')
      .filter(Boolean)
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  const allRoles = orderedRoles.map((r) => ({
    ...r,
    detail:
      r.key === 'wali_kelas' && waliClasses.length > 0
        ? `Kelas ${waliClasses.map((k) => k.nama_kelas).join(', ')}`
        : '',
  }));

  const isAktif = !guru?.tanggal_keluar;
  const isInitialLoading = isLoading && !guru;
  const isRefreshing = isLoading && Boolean(guru);

  const inputClass = (editable) =>
    `w-full min-h-[44px] text-base sm:text-sm rounded-xl px-3.5 py-2.5 font-medium transition focus-visible:outline-none ${
      editable
        ? 'bg-white border border-gray-300 text-[#1A1818] focus:border-primary focus:ring-2 focus:ring-primary/25'
        : 'bg-surface border border-gray-200 text-gray-700'
    }`;

  return (
    <div>
      {/* STICKY PAGE HEADER (Standar SKILL.md 4B) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <User size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Profil Pegawai
              </h2>
              <p className="text-xs sm:text-sm text-gray-600 mt-0.5 truncate">
                Kelola biodata pribadi, NIK akun, dan ringkasan kepegawaian {getSapaanPegawai()}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
            {!isEditing && (
              <button
                type="button"
                onClick={fetchProfil}
                disabled={isLoading}
                aria-busy={isLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-primary text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} aria-hidden="true" />
                <span>{isRefreshing ? 'Memperbarui...' : 'Muat Ulang'}</span>
              </button>
            )}

            {guru && (
              <button
                type="button"
                onClick={isEditing ? handleCancelEdit : handleStartEdit}
                disabled={isSaving}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60 ${
                  isEditing
                    ? 'bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200'
                    : 'bg-primary hover:bg-primary/90 text-white shadow-sm'
                }`}
              >
                {isEditing ? (
                  <>
                    <X size={14} aria-hidden="true" />
                    <span>Batal Edit</span>
                  </>
                ) : (
                  <>
                    <Edit3 size={14} aria-hidden="true" />
                    <span>Edit Profil</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ERROR STATE */}
      {errorMsg && (
        <div
          role="alert"
          className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-red-800 text-xs sm:text-sm">
            <AlertCircle size={18} className="text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={fetchProfil}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold transition shrink-0"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Coba Lagi</span>
          </button>
        </div>
      )}

      {/* INITIAL LOADING SKELETON (Standar SKILL.md 4F) */}
      {isInitialLoading ? (
        <ProfilGuruSkeleton />
      ) : !guru ? (
        <section className="bg-white rounded-2xl border border-gray-200 p-10 text-center shadow-sm">
          <div className="inline-flex w-12 h-12 rounded-2xl bg-primaryContainer text-primary items-center justify-center mb-3">
            <Shield size={24} aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-[#1A1818]">Data Profil Tidak Ditemukan</h3>
          <p className="text-xs text-gray-600 mt-1">
            Silakan muat ulang halaman atau hubungi Operator Sekolah.
          </p>
        </section>
      ) : (
        <div
          aria-busy={isRefreshing}
          className={`space-y-6 transition-opacity duration-200 ${
            isRefreshing ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          {/* KARTU IDENTITAS PEGAWAI (Focal Navy Solid #1E257F) */}
          <section className="bg-primary text-white rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row items-center sm:items-center gap-5 text-center sm:text-left">
              <div className="flex flex-col items-center gap-2 shrink-0">
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white p-1 shadow-sm overflow-hidden relative">
                  {guru.foto_url ? (
                    <img
                      src={guru.foto_url}
                      alt={guru.nama}
                      width={96}
                      height={96}
                      className="w-full h-full rounded-xl object-cover"
                    />
                  ) : (
                    <div className="w-full h-full rounded-xl bg-primaryContainer flex items-center justify-center text-primary font-extrabold text-2xl sm:text-3xl">
                      {getInitials(guru.nama)}
                    </div>
                  )}

                  {/* Inline Upload Loader (Standar SKILL.md 4F Tipe 6) */}
                  {isUploadingPhoto && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="absolute inset-0 bg-primary/85 rounded-2xl flex flex-col items-center justify-center gap-1 text-white"
                    >
                      <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                      <span className="text-[10px] font-bold">Mengunggah...</span>
                    </div>
                  )}
                </div>

                <input
                  ref={fotoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoUpload}
                  disabled={isUploadingPhoto || isSaving}
                  className="sr-only"
                  aria-label="Pilih berkas foto profil baru"
                />
                <button
                  type="button"
                  onClick={() => fotoInputRef.current?.click()}
                  disabled={isUploadingPhoto || isSaving}
                  aria-busy={isUploadingPhoto}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary disabled:opacity-60"
                >
                  {isUploadingPhoto ? (
                    <>
                      <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                      <span>Mengunggah...</span>
                    </>
                  ) : (
                    <>
                      <Camera size={12} aria-hidden="true" />
                      <span>Ganti Foto</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <h3 className="text-xl sm:text-2xl font-bold text-white leading-tight truncate">
                    {guru.nama}
                  </h3>
                  {isAktif && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-secondary text-primary">
                      <CheckCircle2 size={12} aria-hidden="true" />
                      <span>Pegawai Aktif</span>
                    </span>
                  )}
                </div>

                <p className="text-xs sm:text-sm text-[#E0E7FF] mt-1.5 font-mono">
                  NIK: <span className="font-bold text-white">{guru.nik || 'Belum diatur'}</span>
                </p>

                {allRoles.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    {allRoles.map((role, idx) => (
                      <span
                        key={idx}
                        className={`px-3 py-1 rounded-full text-xs font-bold ${
                          role.isPrimary
                            ? 'bg-secondary text-primary'
                            : 'bg-white/15 text-white border border-white/25'
                        }`}
                      >
                        {role.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* KOLOM KIRI: FORM DATA PRIBADI */}
            <div className="lg:col-span-2">
              <form
                onSubmit={handleSave}
                noValidate
                aria-labelledby="profil-guru-form-heading"
                className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip"
              >
                <div className="px-5 py-4 border-b border-gray-200 bg-surface flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <User size={18} aria-hidden="true" />
                    </div>
                    <div>
                      <h3 id="profil-guru-form-heading" className="font-bold text-[#1A1818] text-base">
                        Data Pribadi
                      </h3>
                      <p className="text-xs text-gray-600">
                        {isEditing
                          ? 'Ubah data lalu klik Simpan Perubahan di bagian bawah.'
                          : 'Klik Edit Profil di kanan atas untuk memperbarui biodata atau NIK.'}
                      </p>
                    </div>
                  </div>
                  {isEditing && (
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-secondaryContainer text-[#166534]">
                      Mode Edit Aktif
                    </span>
                  )}
                </div>

                <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Nama Lengkap (Read-only) */}
                  <div className="md:col-span-2">
                    <label
                      htmlFor="guru-nama"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      Nama Lengkap
                    </label>
                    <input
                      id="guru-nama"
                      type="text"
                      value={guru.nama || ''}
                      readOnly
                      disabled
                      aria-describedby="guru-nama-hint"
                      className={inputClass(false)}
                    />
                    <p id="guru-nama-hint" className="text-xs text-gray-600 mt-1">
                      Nama lengkap hanya dapat diubah oleh Operator / Administrator sekolah.
                    </p>
                  </div>

                  {/* NIK (16 Digit — Kini Bisa Diedit Sendiri oleh Guru) */}
                  <div className="md:col-span-2">
                    <label
                      htmlFor="guru-nik"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1"
                    >
                      NIK (Nomor Induk Kependudukan) <span className="text-red-700" aria-hidden="true">*</span>
                    </label>
                    <p id="guru-nik-hint" className="text-xs text-gray-600 mb-1.5">
                      Tepat 16 digit angka. NIK digunakan sebagai identitas login akun {getSapaanPegawai()}.
                    </p>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                        <KeyRound
                          size={16}
                          className={isEditing ? 'text-primary' : 'text-gray-500'}
                          aria-hidden="true"
                        />
                      </div>
                      <input
                        ref={nikInputRef}
                        id="guru-nik"
                        type="text"
                        name="nik"
                        inputMode="numeric"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        maxLength={16}
                        required
                        value={formData.nik || ''}
                        onChange={handleInputChange}
                        onBlur={handleNikBlur}
                        disabled={!isEditing || isSaving}
                        placeholder="Masukkan 16 digit NIK"
                        aria-invalid={nikTouched && Boolean(nikError) ? 'true' : 'false'}
                        aria-describedby={
                          nikTouched && nikError ? 'guru-nik-hint guru-nik-error' : 'guru-nik-hint'
                        }
                        className={`${inputClass(isEditing && !isSaving)} pl-10 font-mono tracking-wide ${
                          nikTouched && nikError ? 'border-red-600 bg-red-50/40 focus:border-red-600 focus:ring-red-200' : ''
                        }`}
                      />
                    </div>
                    {nikTouched && nikError && (
                      <p
                        id="guru-nik-error"
                        role="alert"
                        className="mt-1.5 text-xs font-semibold text-red-700 flex items-center gap-1.5"
                      >
                        <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
                        <span>{nikError}</span>
                      </p>
                    )}
                  </div>

                  {/* Tempat Lahir */}
                  <div>
                    <label
                      htmlFor="guru-tempat-lahir"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      Tempat Lahir
                    </label>
                    <input
                      id="guru-tempat-lahir"
                      type="text"
                      name="tempat_lahir"
                      value={formData.tempat_lahir || ''}
                      onChange={handleInputChange}
                      disabled={!isEditing || isSaving}
                      placeholder="Contoh: Subang"
                      className={inputClass(isEditing && !isSaving)}
                    />
                  </div>

                  {/* Tanggal Lahir */}
                  <div>
                    <label
                      htmlFor="guru-tanggal-lahir"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      Tanggal Lahir
                    </label>
                    <input
                      id="guru-tanggal-lahir"
                      type="date"
                      name="tanggal_lahir"
                      autoComplete="bday"
                      value={formData.tanggal_lahir || ''}
                      onChange={handleInputChange}
                      disabled={!isEditing || isSaving}
                      className={inputClass(isEditing && !isSaving)}
                    />
                  </div>

                  {/* Agama */}
                  <div>
                    <label
                      htmlFor="guru-agama"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      Agama
                    </label>
                    <select
                      id="guru-agama"
                      name="agama"
                      value={formData.agama || ''}
                      onChange={handleInputChange}
                      disabled={!isEditing || isSaving}
                      className={inputClass(isEditing && !isSaving)}
                    >
                      <option value="">Pilih Agama</option>
                      <option value="Islam">Islam</option>
                      <option value="Kristen">Kristen</option>
                      <option value="Katolik">Katolik</option>
                      <option value="Hindu">Hindu</option>
                      <option value="Buddha">Buddha</option>
                      <option value="Konghucu">Konghucu</option>
                    </select>
                  </div>

                  {/* Pendidikan Terakhir */}
                  <div>
                    <label
                      htmlFor="guru-pendidikan"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      Pendidikan Terakhir
                    </label>
                    <input
                      id="guru-pendidikan"
                      type="text"
                      name="pendidikan"
                      value={formData.pendidikan || ''}
                      onChange={handleInputChange}
                      disabled={!isEditing || isSaving}
                      placeholder="Contoh: S1 Pendidikan Agama Islam"
                      className={inputClass(isEditing && !isSaving)}
                    />
                  </div>

                  {/* No WhatsApp */}
                  <div>
                    <label
                      htmlFor="guru-no-wa"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      No. WhatsApp
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                        <Phone
                          size={16}
                          className={isEditing ? 'text-primary' : 'text-gray-500'}
                          aria-hidden="true"
                        />
                      </div>
                      <input
                        id="guru-no-wa"
                        type="tel"
                        name="no_wa"
                        autoComplete="tel"
                        inputMode="tel"
                        value={formData.no_wa || ''}
                        onChange={handleInputChange}
                        disabled={!isEditing || isSaving}
                        placeholder="Contoh: 081234567890"
                        className={`${inputClass(isEditing && !isSaving)} pl-10`}
                      />
                    </div>
                  </div>

                  {/* Status Perkawinan */}
                  <div>
                    <label
                      htmlFor="guru-status-perkawinan"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      Status Perkawinan
                    </label>
                    <select
                      id="guru-status-perkawinan"
                      name="status_perkawinan"
                      value={formData.status_perkawinan || ''}
                      onChange={handleInputChange}
                      disabled={!isEditing || isSaving}
                      className={inputClass(isEditing && !isSaving)}
                    >
                      <option value="">Pilih Status</option>
                      <option value="Belum Kawin">Belum Kawin</option>
                      <option value="Kawin">Kawin</option>
                      <option value="Cerai Hidup">Cerai Hidup</option>
                      <option value="Cerai Mati">Cerai Mati</option>
                    </select>
                  </div>

                  {/* Nama Ibu Kandung */}
                  <div className="md:col-span-2">
                    <label
                      htmlFor="guru-nama-ibu"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      Nama Ibu Kandung
                    </label>
                    <input
                      id="guru-nama-ibu"
                      type="text"
                      name="nama_ibu"
                      value={formData.nama_ibu || ''}
                      onChange={handleInputChange}
                      disabled={!isEditing || isSaving}
                      className={inputClass(isEditing && !isSaving)}
                    />
                  </div>

                  {/* Alamat Lengkap */}
                  <div className="md:col-span-2">
                    <label
                      htmlFor="guru-alamat"
                      className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                    >
                      Alamat Lengkap
                    </label>
                    <div className="relative">
                      <div className="absolute top-3 left-3.5 pointer-events-none">
                        <MapPin
                          size={16}
                          className={isEditing ? 'text-primary' : 'text-gray-500'}
                          aria-hidden="true"
                        />
                      </div>
                      <textarea
                        id="guru-alamat"
                        name="alamat"
                        autoComplete="street-address"
                        value={formData.alamat || ''}
                        onChange={handleInputChange}
                        disabled={!isEditing || isSaving}
                        rows={3}
                        className={`${inputClass(isEditing && !isSaving)} pl-10 resize-y`}
                      />
                    </div>
                  </div>
                </div>

                {/* Footer Simpan (Standar SKILL.md 4D & 4F Tipe 3) */}
                {isEditing && (
                  <div className="px-6 py-4 border-t border-gray-200 bg-surface flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      disabled={isSaving}
                      className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-700 bg-white hover:bg-gray-100 border border-gray-200 transition disabled:opacity-50"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={isSaving}
                      aria-busy={isSaving}
                      className="bg-primary hover:bg-primary/90 text-white text-xs font-bold py-2.5 px-6 rounded-xl transition shadow-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="animate-spin" size={16} aria-hidden="true" />
                          <span>Menyimpan profil...</span>
                        </>
                      ) : (
                        <>
                          <Save size={16} aria-hidden="true" />
                          <span>Simpan Perubahan</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </form>
            </div>

            {/* KOLOM KANAN: DATA KEPEGAWAIAN & JABATAN */}
            <div className="space-y-6">
              {/* Data Kepegawaian */}
              <section className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip">
                <div className="px-5 py-4 border-b border-gray-200 bg-surface flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Briefcase size={18} aria-hidden="true" />
                  </div>
                  <h3 className="font-bold text-[#1A1818] text-sm">Data Kepegawaian</h3>
                </div>
                <dl className="px-5 divide-y divide-gray-100">
                  <div className="py-3.5">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">
                      Status Kepegawaian
                    </dt>
                    <dd className="text-sm text-[#1A1818] font-semibold mt-0.5">
                      {guru.status_pegawai || '-'}
                    </dd>
                  </div>
                  <div className="py-3.5">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">
                      NIP (Nomor Induk Pegawai)
                    </dt>
                    <dd className="font-mono text-sm text-[#1A1818] font-semibold mt-0.5">
                      {guru.nip || '-'}
                    </dd>
                  </div>
                  <div className="py-3.5">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">
                      NUPTK
                    </dt>
                    <dd className="font-mono text-sm text-[#1A1818] font-semibold mt-0.5">
                      {guru.nuptk || '-'}
                    </dd>
                  </div>
                  <div className="py-3.5">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">
                      NIY (Nomor Induk Yayasan)
                    </dt>
                    <dd className="font-mono text-sm text-[#1A1818] font-semibold mt-0.5">
                      {guru.niy || '-'}
                    </dd>
                  </div>
                  <div className="py-3.5">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider flex items-center gap-1">
                      <Calendar size={12} aria-hidden="true" /> Tanggal Masuk
                    </dt>
                    <dd className="text-sm text-[#1A1818] font-semibold mt-0.5">
                      {guru.tanggal_masuk
                        ? new Date(guru.tanggal_masuk).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                          })
                        : '-'}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Jabatan & Akses */}
              <section className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip">
                <div className="px-5 py-4 border-b border-gray-200 bg-surface flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Shield size={18} aria-hidden="true" />
                  </div>
                  <h3 className="font-bold text-[#1A1818] text-sm">Jabatan &amp; Akses</h3>
                </div>
                <div className="p-5">
                  {allRoles.length === 0 ? (
                    <p className="text-xs text-gray-600 text-center py-3 bg-surface rounded-xl">
                      Belum ada jabatan yang ditetapkan.
                    </p>
                  ) : (
                    <ul className="divide-y divide-gray-100">
                      {allRoles.map((role, idx) => (
                        <li
                          key={`${role.key}-${idx}`}
                          className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-[#1A1818] text-sm block">{role.label}</span>
                            {role.detail && (
                              <span className="text-xs text-gray-600 block mt-0.5">{role.detail}</span>
                            )}
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                              role.isPrimary
                                ? 'bg-secondary text-primary'
                                : 'bg-primaryContainer text-primary'
                            }`}
                          >
                            {role.isPrimary ? 'Utama' : 'Tambahan'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
