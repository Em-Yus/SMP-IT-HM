import { useState, useEffect, useCallback, useRef } from 'react';
import {
  User,
  Phone,
  MapPin,
  Edit3,
  Save,
  X,
  RefreshCw,
  Loader2,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  GraduationCap,
  Users,
  Shield,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { supabase } from '../services/supabaseClient';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

function ProfilSiswaSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Memuat profil siswa"
      className="space-y-6"
    >
      <span className="sr-only">Memuat profil siswa...</span>

      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm flex flex-col sm:flex-row items-center gap-5">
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-5">
          <div className="h-5 w-40 bg-gray-200 rounded animate-pulse" />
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

const normalizeJenisKelamin = (val) => {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'l' || s === 'laki-laki' || s === 'laki - laki') return 'Laki-laki';
  if (s === 'p' || s === 'perempuan') return 'Perempuan';
  return '';
};

const formatDateId = (dateStr) => {
  if (!dateStr) return '-';
  try {
    return new Date(dateStr).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return String(dateStr);
  }
};

export default function ProfilSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const namaInputRef = useRef(null);
  const nikInputRef = useRef(null);

  const [userData, setUserData] = useState(null);
  const [formData, setFormData] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [touched, setTouched] = useState({ nama: false, nik: false });
  const [fieldErrors, setFieldErrors] = useState({ nama: '', nik: '' });

  const fetchProfil = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const sessionStr = localStorage.getItem('user_siswa');
      if (!sessionStr) {
        setErrorMsg('Sesi login siswa tidak ditemukan. Silakan masuk kembali.');
        setIsLoading(false);
        return;
      }

      const parsed = JSON.parse(sessionStr);
      let query = supabase.from('data_siswa').select('*');
      if (parsed.id) query = query.eq('id', parsed.id);
      else if (parsed.nipd) query = query.eq('nipd', parsed.nipd);
      else if (parsed.nisn) query = query.eq('nisn', parsed.nisn);
      else query = null;

      let resolved = parsed;
      if (query) {
        const { data, error } = await query.maybeSingle();
        if (error) throw error;
        if (data) {
          resolved = data;
          localStorage.setItem('user_siswa', JSON.stringify(data));
        }
      }

      const normalizedResolved = {
        ...resolved,
        jenis_kelamin: normalizeJenisKelamin(resolved?.jenis_kelamin),
      };
      setUserData(normalizedResolved);
      setFormData(normalizedResolved);
    } catch (err) {
      console.error(err);
      setErrorMsg('Gagal memuat data profil siswa. Periksa koneksi internet lalu coba lagi.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfil();
  }, [fetchProfil]);

  const validateNama = (val) => {
    if (!String(val || '').trim()) return 'Nama lengkap wajib diisi.';
    return '';
  };

  const validateNik = (val) => {
    const clean = String(val || '').replace(/[^0-9]/g, '');
    if (!clean) return '';
    if (clean.length !== 16) return `NIK harus terdiri dari 16 digit angka (saat ini ${clean.length} digit).`;
    return '';
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (name === 'nik') {
      const digits = value.replace(/[^0-9]/g, '').slice(0, 16);
      setFormData((prev) => ({ ...prev, nik: digits }));
      if (fieldErrors.nik) {
        setFieldErrors((prev) => ({ ...prev, nik: validateNik(digits) }));
      }
      return;
    }
    if (name === 'rt' || name === 'rw') {
      const digits = value.replace(/[^0-9]/g, '').slice(0, 4);
      setFormData((prev) => ({ ...prev, [name]: digits }));
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (name === 'nama' && fieldErrors.nama) {
      setFieldErrors((prev) => ({ ...prev, nama: validateNama(value) }));
    }
  };

  const handleStartEdit = () => {
    setFormData(userData || {});
    setTouched({ nama: false, nik: false });
    setFieldErrors({ nama: '', nik: '' });
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setFormData(userData || {});
    setTouched({ nama: false, nik: false });
    setFieldErrors({ nama: '', nik: '' });
    setIsEditing(false);
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!userData?.id) return;

    const namaErr = validateNama(formData.nama);
    const nikErr = validateNik(formData.nik);
    setTouched({ nama: true, nik: true });
    setFieldErrors({ nama: namaErr, nik: nikErr });

    if (namaErr) {
      namaInputRef.current?.focus();
      return;
    }
    if (nikErr) {
      nikInputRef.current?.focus();
      return;
    }

    setIsSaving(true);
    try {
      const normalizedJk = normalizeJenisKelamin(formData.jenis_kelamin);
      // 8 field identitas resmi (nama, nik, nisn, nipd, tempat_lahir, tanggal_lahir, nama_ayah, nama_ibu) + kolom akademik dikunci read-only (Data Resmi Sekolah/Dapodik)
      const payload = {
        jenis_kelamin: normalizedJk || null,
        alamat_detail: formData.alamat_detail || null,
        rt: formData.rt || null,
        rw: formData.rw || null,
        desa: formData.desa || null,
        kecamatan: formData.kecamatan || null,
        kabupaten: formData.kabupaten || null,
        provinsi: formData.provinsi || null,
        sekolah_asal: formData.sekolah_asal || null,
        nama_wali: formData.nama_wali || null,
        wa_ortu: formData.wa_ortu || null,
        wa_siswa: formData.wa_siswa || null,
      };

      const { error } = await supabase
        .from('data_siswa')
        .update(payload)
        .eq('id', userData.id);

      if (error) throw error;

      const updated = { ...userData, ...payload };
      localStorage.setItem('user_siswa', JSON.stringify(updated));
      setUserData(updated);
      setFormData(updated);
      setIsEditing(false);
      setTouched({ nama: false, nik: false });
      setFieldErrors({ nama: '', nik: '' });

      Swal.fire({
        icon: 'success',
        title: 'Profil Diperbarui',
        text: 'Data profil siswa berhasil disimpan.',
        timer: 1800,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Terjadi kesalahan saat menyimpan data profil siswa.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const getInitials = (name) => {
    if (!name) return 'S';
    return name
      .split(' ')
      .filter(Boolean)
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  const formatAlamatRingkas = (u) => {
    if (!u) return '-';
    const parts = [
      u.alamat_detail,
      u.rt || u.rw ? `RT ${u.rt || '-'} / RW ${u.rw || '-'}` : '',
      u.desa,
      u.kecamatan,
      u.kabupaten,
      u.provinsi,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : (u.alamat || '-');
  };

  const isInitialLoading = isLoading && !userData;
  const isRefreshing = isLoading && Boolean(userData);
  const isAktif = (userData?.status_keaktifan || 'Aktif').toLowerCase() === 'aktif';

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
                Profil Siswa
              </h2>
              <p className="text-xs sm:text-sm text-gray-600 mt-0.5 truncate">
                Kelola identitas pribadi, alamat lengkap, data akademik, dan kontak orang tua.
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

            {userData && (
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

      {/* INITIAL LOADING SKELETON */}
      {isInitialLoading ? (
        <ProfilSiswaSkeleton />
      ) : !userData ? (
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
          {/* KARTU IDENTITAS SISWA (Focal Navy Solid #1E257F) */}
          <section className="bg-primary text-white rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white p-1 shrink-0 shadow-sm overflow-hidden">
                {userData.foto_url ? (
                  <img
                    src={userData.foto_url}
                    alt={userData.nama || 'Foto Siswa'}
                    width={96}
                    height={96}
                    className="w-full h-full rounded-xl object-cover"
                  />
                ) : (
                  <div className="w-full h-full rounded-xl bg-primaryContainer flex items-center justify-center text-primary font-extrabold text-2xl sm:text-3xl">
                    {getInitials(userData.nama || userData.nama_lengkap)}
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <h3 className="text-xl sm:text-2xl font-bold text-white leading-tight truncate">
                    {userData.nama || userData.nama_lengkap}
                  </h3>
                  {isAktif && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-secondary text-primary">
                      <CheckCircle2 size={12} aria-hidden="true" />
                      <span>Siswa Aktif</span>
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-secondary text-primary">
                    {userData.kelas ? `Kelas ${userData.kelas}` : 'Kelas Belum Diatur'}
                  </span>
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-white/15 text-white border border-white/25 font-mono">
                    NISN: {userData.nisn || '-'}
                  </span>
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-white/15 text-white border border-white/25 font-mono">
                    NIPD: {userData.nipd || '-'}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* KOLOM KIRI: FORM DATA LENGKAP SISWA */}
            <div className="lg:col-span-2">
              <form
                onSubmit={handleUpdate}
                noValidate
                aria-labelledby="profil-siswa-form-heading"
                className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip"
              >
                <div className="px-5 py-4 border-b border-gray-200 bg-surface flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <User size={18} aria-hidden="true" />
                    </div>
                    <div>
                      <h3 id="profil-siswa-form-heading" className="font-bold text-[#1A1818] text-base">
                        Biodata Lengkap Siswa
                      </h3>
                      <p className="text-xs text-gray-600">
                        {isEditing
                          ? 'Perbarui data yang diperlukan lalu klik Simpan Perubahan.'
                          : 'Klik Edit Profil di kanan atas untuk memperbarui biodata kamu.'}
                      </p>
                    </div>
                  </div>
                  {isEditing && (
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-secondaryContainer text-[#166534]">
                      Mode Edit Aktif
                    </span>
                  )}
                </div>

                <div className="p-5 sm:p-6 space-y-6">
                  {/* A. IDENTITAS UTAMA */}
                  <fieldset className="space-y-4">
                    <legend className="text-xs font-bold text-primary uppercase tracking-wider pb-2 border-b border-gray-200 w-full">
                      A. Identitas Utama
                    </legend>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="md:col-span-2">
                        <label
                          htmlFor="siswa-nama"
                          className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5"
                        >
                          Nama Lengkap <span className="text-red-700" aria-hidden="true">*</span>
                        </label>
                        <input
                          ref={namaInputRef}
                          id="siswa-nama"
                          type="text"
                          name="nama"
                          autoComplete="name"
                          required
                          value={formData.nama || ''}
                          readOnly
                          disabled
                          title="Data Resmi Dapodik — tidak dapat diubah oleh siswa"
                          onChange={handleInputChange}
                          onBlur={() => {
                            if (!isEditing) return;
                            setTouched((prev) => ({ ...prev, nama: true }));
                            setFieldErrors((prev) => ({ ...prev, nama: validateNama(formData.nama) }));
                          }}
                          aria-invalid={touched.nama && Boolean(fieldErrors.nama) ? 'true' : 'false'}
                          aria-describedby={touched.nama && fieldErrors.nama ? 'siswa-nama-error' : undefined}
                          className={`${inputClass(isEditing && !isSaving)} ${
                            touched.nama && fieldErrors.nama ? 'border-red-600 bg-red-50/40' : ''
                          }`}
                        />
                        {touched.nama && fieldErrors.nama && (
                          <p id="siswa-nama-error" role="alert" className="mt-1 text-xs font-semibold text-red-700 flex items-center gap-1">
                            <AlertCircle size={13} aria-hidden="true" />
                            <span>{fieldErrors.nama}</span>
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="siswa-nipd" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          NIPD (Tidak dapat diubah)
                        </label>
                        <input
                          id="siswa-nipd"
                          type="text"
                          value={userData.nipd || '-'}
                          disabled
                          readOnly
                          className={`${inputClass(false)} font-mono`}
                        />
                      </div>

                      <div>
                        <label htmlFor="siswa-nisn" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          NISN (Tidak dapat diubah)
                        </label>
                        <input
                          id="siswa-nisn"
                          type="text"
                          value={userData.nisn || '-'}
                          disabled
                          readOnly
                          className={`${inputClass(false)} font-mono`}
                        />
                      </div>

                      <div>
                        <label htmlFor="siswa-nik" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                          NIK Siswa
                        </label>
                        <p id="siswa-nik-hint" className="text-[11px] text-gray-600 mb-1.5">
                          16 digit angka sesuai Kartu Keluarga.
                        </p>
                        <input
                          ref={nikInputRef}
                          id="siswa-nik"
                          type="text"
                          name="nik"
                          inputMode="numeric"
                          autoCorrect="off"
                          autoCapitalize="none"
                          readOnly
                          disabled
                          title="Data Resmi Dapodik — tidak dapat diubah oleh siswa"
                          spellCheck={false}
                          maxLength={16}
                          value={formData.nik || ''}
                          onChange={handleInputChange}
                          onBlur={() => {
                            if (!isEditing) return;
                            setTouched((prev) => ({ ...prev, nik: true }));
                            setFieldErrors((prev) => ({ ...prev, nik: validateNik(formData.nik) }));
                          }}
                          placeholder="16 digit NIK"
                          aria-invalid={touched.nik && Boolean(fieldErrors.nik) ? 'true' : 'false'}
                          aria-describedby={touched.nik && fieldErrors.nik ? 'siswa-nik-hint siswa-nik-error' : 'siswa-nik-hint'}
                          className={`${inputClass(isEditing && !isSaving)} font-mono ${
                            touched.nik && fieldErrors.nik ? 'border-red-600 bg-red-50/40' : ''
                          }`}
                        />
                        {touched.nik && fieldErrors.nik && (
                          <p id="siswa-nik-error" role="alert" className="mt-1 text-xs font-semibold text-red-700 flex items-center gap-1">
                            <AlertCircle size={13} aria-hidden="true" />
                            <span>{fieldErrors.nik}</span>
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="siswa-jk" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5 sm:mt-5">
                          Jenis Kelamin
                        </label>
                        <select
                          id="siswa-jk"
                          name="jenis_kelamin"
                          value={normalizeJenisKelamin(formData.jenis_kelamin)}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          className={inputClass(isEditing && !isSaving)}
                        >
                          <option value="">Pilih Jenis Kelamin</option>
                          <option value="Laki-laki">Laki-laki</option>
                          <option value="Perempuan">Perempuan</option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="siswa-tempat-lahir" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Tempat Lahir
                        </label>
                        <input
                          id="siswa-tempat-lahir"
                          type="text"
                          name="tempat_lahir"
                          value={formData.tempat_lahir || ''}
                          onChange={handleInputChange}
                          readOnly
                          disabled
                          title="Data Resmi Dapodik — tidak dapat diubah oleh siswa"
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div>
                        <label htmlFor="siswa-tgl-lahir" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Tanggal Lahir
                        </label>
                        <input
                          id="siswa-tgl-lahir"
                          type="date"
                          name="tanggal_lahir"
                          autoComplete="bday"
                          value={formData.tanggal_lahir || ''}
                          onChange={handleInputChange}
                          readOnly
                          disabled
                          title="Data Resmi Dapodik — tidak dapat diubah oleh siswa"
                          className={inputClass(false)}
                        />
                      </div>
                    </div>
                  </fieldset>

                  {/* B. ALAMAT LENGKAP */}
                  <fieldset className="space-y-4">
                    <legend className="text-xs font-bold text-primary uppercase tracking-wider pb-2 border-b border-gray-200 w-full">
                      B. Alamat Lengkap
                    </legend>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="md:col-span-2">
                        <label htmlFor="siswa-alamat-detail" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Jalan / Dusun
                        </label>
                        <input
                          id="siswa-alamat-detail"
                          type="text"
                          name="alamat_detail"
                          autoComplete="address-line1"
                          value={formData.alamat_detail || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="siswa-rt" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                            RT
                          </label>
                          <input
                            id="siswa-rt"
                            type="text"
                            name="rt"
                            inputMode="numeric"
                            value={formData.rt || ''}
                            onChange={handleInputChange}
                            disabled={!isEditing || isSaving}
                            placeholder="001"
                            className={inputClass(isEditing && !isSaving)}
                          />
                        </div>
                        <div>
                          <label htmlFor="siswa-rw" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                            RW
                          </label>
                          <input
                            id="siswa-rw"
                            type="text"
                            name="rw"
                            inputMode="numeric"
                            value={formData.rw || ''}
                            onChange={handleInputChange}
                            disabled={!isEditing || isSaving}
                            placeholder="001"
                            className={inputClass(isEditing && !isSaving)}
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="siswa-desa" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Desa / Kelurahan
                        </label>
                        <input
                          id="siswa-desa"
                          type="text"
                          name="desa"
                          value={formData.desa || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div>
                        <label htmlFor="siswa-kecamatan" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Kecamatan
                        </label>
                        <input
                          id="siswa-kecamatan"
                          type="text"
                          name="kecamatan"
                          value={formData.kecamatan || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div>
                        <label htmlFor="siswa-kabupaten" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Kabupaten / Kota
                        </label>
                        <input
                          id="siswa-kabupaten"
                          type="text"
                          name="kabupaten"
                          autoComplete="address-level2"
                          value={formData.kabupaten || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label htmlFor="siswa-provinsi" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Provinsi
                        </label>
                        <input
                          id="siswa-provinsi"
                          type="text"
                          name="provinsi"
                          autoComplete="address-level1"
                          value={formData.provinsi || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>
                    </div>
                  </fieldset>

                  {/* C. DATA AKADEMIK */}
                  <fieldset className="space-y-4">
                    <legend className="text-xs font-bold text-primary uppercase tracking-wider pb-2 border-b border-gray-200 w-full">
                      C. Data Akademik
                    </legend>
                    <p className="text-xs text-gray-600">
                      Data kelas, status siswa, kelas mengaji, dan tanggal masuk dikelola oleh sekolah. Hanya Sekolah Asal yang dapat kamu ubah sendiri.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="siswa-kelas" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Kelas
                        </label>
                        <input id="siswa-kelas" type="text" value={userData.kelas || '-'} disabled readOnly className={inputClass(false)} />
                      </div>

                      <div>
                        <label htmlFor="siswa-kelas-mengaji" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Kelas Mengaji
                        </label>
                        <input id="siswa-kelas-mengaji" type="text" value={userData.kelas_mengaji || '-'} disabled readOnly className={inputClass(false)} />
                      </div>

                      <div>
                        <label htmlFor="siswa-status" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Status Siswa
                        </label>
                        <input id="siswa-status" type="text" value={userData.status_siswa || '-'} disabled readOnly className={inputClass(false)} />
                      </div>

                      <div>
                        <label htmlFor="siswa-keaktifan" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Status Keaktifan
                        </label>
                        <input id="siswa-keaktifan" type="text" value={userData.status_keaktifan || '-'} disabled readOnly className={inputClass(false)} />
                      </div>

                      <div>
                        <label htmlFor="siswa-tahun-ajaran" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Tahun Ajaran Masuk
                        </label>
                        <input id="siswa-tahun-ajaran" type="text" value={userData.tahun_ajaran || '-'} disabled readOnly className={inputClass(false)} />
                      </div>

                      <div>
                        <label htmlFor="siswa-tanggal-masuk" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Tanggal Masuk
                        </label>
                        <input id="siswa-tanggal-masuk" type="text" value={formatDateId(userData.tanggal_masuk)} disabled readOnly className={inputClass(false)} />
                      </div>

                      <div>
                        <label htmlFor="siswa-angkatan" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Angkatan
                        </label>
                        <input id="siswa-angkatan" type="text" value={userData.angkatan || '-'} disabled readOnly className={inputClass(false)} />
                      </div>

                      <div>
                        <label htmlFor="siswa-sekolah-asal" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Sekolah Asal
                        </label>
                        <input
                          id="siswa-sekolah-asal"
                          type="text"
                          name="sekolah_asal"
                          value={formData.sekolah_asal || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>
                    </div>
                  </fieldset>

                  {/* D. ORANG TUA / WALI & KONTAK */}
                  <fieldset className="space-y-4">
                    <legend className="text-xs font-bold text-primary uppercase tracking-wider pb-2 border-b border-gray-200 w-full">
                      D. Orang Tua / Wali &amp; Kontak
                    </legend>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="siswa-nama-ayah" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Nama Ayah
                        </label>
                        <input
                          id="siswa-nama-ayah"
                          type="text"
                          name="nama_ayah"
                          value={formData.nama_ayah || ''}
                          onChange={handleInputChange}
                          readOnly
                          disabled
                          title="Data Resmi Dapodik — tidak dapat diubah oleh siswa"
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div>
                        <label htmlFor="siswa-nama-ibu" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Nama Ibu
                        </label>
                        <input
                          id="siswa-nama-ibu"
                          type="text"
                          name="nama_ibu"
                          value={formData.nama_ibu || ''}
                          onChange={handleInputChange}
                          readOnly
                          disabled
                          title="Data Resmi Dapodik — tidak dapat diubah oleh siswa"
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label htmlFor="siswa-nama-wali" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          Nama Wali (Jika Ada)
                        </label>
                        <input
                          id="siswa-nama-wali"
                          type="text"
                          name="nama_wali"
                          value={formData.nama_wali || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div>
                        <label htmlFor="siswa-wa-ortu" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          No. WhatsApp Orang Tua
                        </label>
                        <input
                          id="siswa-wa-ortu"
                          type="tel"
                          name="wa_ortu"
                          inputMode="tel"
                          autoComplete="tel"
                          value={formData.wa_ortu || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          placeholder="08xxxxxxxxxx"
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>

                      <div>
                        <label htmlFor="siswa-wa-siswa" className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                          No. WhatsApp Siswa
                        </label>
                        <input
                          id="siswa-wa-siswa"
                          type="tel"
                          name="wa_siswa"
                          inputMode="tel"
                          autoComplete="tel"
                          value={formData.wa_siswa || ''}
                          onChange={handleInputChange}
                          disabled={!isEditing || isSaving}
                          placeholder="08xxxxxxxxxx"
                          className={inputClass(isEditing && !isSaving)}
                        />
                      </div>
                    </div>
                  </fieldset>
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

            {/* KOLOM KANAN: RINGKASAN AKADEMIK & KONTAK */}
            <div className="space-y-6">
              <section className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip">
                <div className="px-5 py-4 border-b border-gray-200 bg-surface flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <GraduationCap size={18} aria-hidden="true" />
                  </div>
                  <h3 className="font-bold text-[#1A1818] text-sm">Ringkasan Akademik</h3>
                </div>
                <dl className="px-5 divide-y divide-gray-100">
                  <div className="py-3">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">Kelas</dt>
                    <dd className="text-sm font-bold text-primary mt-0.5">{userData.kelas || '-'}</dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">Kelas Mengaji</dt>
                    <dd className="text-sm font-semibold text-[#1A1818] mt-0.5">{userData.kelas_mengaji || '-'}</dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">Status Siswa &amp; Keaktifan</dt>
                    <dd className="text-sm font-semibold text-[#1A1818] mt-0.5">
                      {userData.status_siswa || '-'} · {userData.status_keaktifan || '-'}
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">Tanggal Masuk</dt>
                    <dd className="text-sm font-semibold text-[#1A1818] mt-0.5">{formatDateId(userData.tanggal_masuk)}</dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">Angkatan / Tahun Ajaran</dt>
                    <dd className="text-sm font-semibold text-[#1A1818] mt-0.5">
                      {userData.angkatan || '-'} · {userData.tahun_ajaran || '-'}
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">Sekolah Asal</dt>
                    <dd className="text-sm font-semibold text-[#1A1818] mt-0.5">{userData.sekolah_asal || '-'}</dd>
                  </div>
                </dl>
              </section>

              <section className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip">
                <div className="px-5 py-4 border-b border-gray-200 bg-surface flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Users size={18} aria-hidden="true" />
                  </div>
                  <h3 className="font-bold text-[#1A1818] text-sm">Kontak &amp; Alamat</h3>
                </div>
                <dl className="px-5 divide-y divide-gray-100">
                  <div className="py-3.5 flex items-start gap-3">
                    <Phone size={15} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">No. WA Orang Tua</dt>
                      <dd className="text-sm font-semibold text-[#1A1818] mt-0.5">{userData.wa_ortu || '-'}</dd>
                    </div>
                  </div>
                  <div className="py-3.5 flex items-start gap-3">
                    <Phone size={15} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">No. WA Siswa</dt>
                      <dd className="text-sm font-semibold text-[#1A1818] mt-0.5">{userData.wa_siswa || userData.no_wa || '-'}</dd>
                    </div>
                  </div>
                  <div className="py-3.5 flex items-start gap-3">
                    <MapPin size={15} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <dt className="text-[11px] font-bold text-gray-600 uppercase tracking-wider">Alamat</dt>
                      <dd className="text-xs sm:text-sm font-medium text-[#1A1818] mt-0.5 leading-relaxed">
                        {formatAlamatRingkas(userData)}
                      </dd>
                    </div>
                  </div>
                </dl>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
