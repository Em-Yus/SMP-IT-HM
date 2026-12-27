import { useState, useEffect } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import Swal from 'sweetalert2';
import { supabase } from '../services/supabaseClient';

export default function LoginGuru() {
  const [nik, setNik] = useState('');
  const [tanggalLahir, setTanggalLahir] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Jika dibuka dari shortcut aplikasi Windows/PWA dan sesi login masih aktif, langsung arahkan ke Dashboard
  useEffect(() => {
    if (searchParams.get('source') !== 'pwa') return;
    if (localStorage.getItem('user_guru')) {
      navigate('/dashboard-guru', { replace: true });
    } else if (localStorage.getItem('user_siswa')) {
      navigate('/dashboard-siswa', { replace: true });
    }
  }, [searchParams, navigate]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setIsLoading(true);

    if (!nik || !tanggalLahir) {
      Swal.fire({ icon: 'warning', title: 'Oops...', text: 'NIK/NIY dan Tanggal Lahir wajib diisi!' });
      setIsLoading(false);
      return;
    }

    try {
      const identifier = nik.trim();
      const { data: guruRows, error } = await supabase
        .from('data_guru')
        .select('*')
        .or(`nik.eq.${identifier},niy.eq.${identifier}`)
        .eq('tanggal_lahir', tanggalLahir)
        .order('created_at', { ascending: false })
        .limit(5);

      const data = (guruRows || []).find((g) => !g.tanggal_keluar) || guruRows?.[0] || null;

      if (error) {
        Swal.fire({ icon: 'error', title: 'Error Query DB', text: error.message });
      } else if (!data) {
        Swal.fire({
          icon: 'error',
          title: 'Tidak Ditemukan',
          text: `Data dengan NIK ${nik} dan Tanggal Lahir ${tanggalLahir} tidak ditemukan di tabel data_guru. Mungkin karena format tanggal (di database beda) atau RLS (Row Level Security) yang memblokir akses sebelum login.`
        });
      } else if (data.tanggal_keluar) {
        Swal.fire({
          icon: 'warning',
          title: 'Akun Nonaktif',
          text: 'Akun pegawai ini sudah berstatus non-aktif. Silakan hubungi administrator sekolah.'
        });
      } else if (String(data.status_pegawai || '').trim() === 'Menunggu Verifikasi') {
        localStorage.setItem('calon_guru', JSON.stringify(data));
        Swal.fire({
          icon: 'info',
          title: 'Menunggu Verifikasi',
          text: `Halo ${data.nama}, pendaftaran Anda sedang menunggu verifikasi dari pihak sekolah.`,
          timer: 1800,
          showConfirmButton: false
        }).then(() => {
          navigate('/menunggu-verifikasi-guru');
        });
      } else {
        // Fetch jabatan_guru to get roles
        const { data: jabatanGuru } = await supabase
          .from('jabatan_guru')
          .select('*')
          .eq('guru_id', data.id)
          .maybeSingle();
          
        let userPermissions = [];
        
        if (jabatanGuru) {
          if (Array.isArray(jabatanGuru.hak_akses)) {
            userPermissions = [...jabatanGuru.hak_akses];
          }

          const roles = [
            jabatanGuru.jabatan_utama,
            jabatanGuru.jabatan_lain_1,
            jabatanGuru.jabatan_lain_2,
            jabatanGuru.jabatan_lain_3
          ].filter(Boolean); // Remove empty strings or nulls

          if (roles.length > 0) {
            const { data: listJabatan } = await supabase
              .from('data_jabatan')
              .select('hak_akses')
              .in('nama_jabatan', roles);
              
            if (listJabatan) {
              listJabatan.forEach(item => {
                if (Array.isArray(item.hak_akses)) {
                  userPermissions = [...userPermissions, ...item.hak_akses];
                }
              });
              // Remove duplicates
              userPermissions = [...new Set(userPermissions)];
            }
          }
        }
        
        // Save user data, roles, and permissions
        localStorage.setItem('user_guru', JSON.stringify(data));
        localStorage.setItem('user_permissions', JSON.stringify(userPermissions));
        if (jabatanGuru) {
          const userRoles = [
            jabatanGuru.jabatan_utama,
            jabatanGuru.jabatan_lain_1,
            jabatanGuru.jabatan_lain_2,
            jabatanGuru.jabatan_lain_3
          ].filter(Boolean);
          localStorage.setItem('user_roles', JSON.stringify(userRoles));
        }
        
        Swal.fire({
          icon: 'success',
          title: 'Login Berhasil',
          text: `Selamat datang, ${data.nama}!`,
          timer: 1500,
          showConfirmButton: false
        }).then(() => {
          navigate('/dashboard-guru');
        });
      }
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Terjadi Kesalahan', text: 'Gagal terhubung ke server.' });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#f8fafc] flex flex-col justify-center items-center px-[16px] py-[26px]">
      <div className="w-full max-w-[420px] space-y-[16px]">
        <Link
          to="/"
          className="inline-flex items-center gap-[6px] text-[13px] font-semibold text-gray-600 hover:text-primary transition"
        >
          <ArrowLeft size={16} /> Kembali ke Beranda
        </Link>

        <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 p-[26px] space-y-[20px]">
          {/* Switcher Role */}
          <div className="grid grid-cols-2 bg-gray-100 p-[4px] rounded-[10px]">
            <Link
              to="/login-siswa"
              className="text-center py-[10px] rounded-[8px] text-gray-600 hover:text-primary font-semibold text-[13px] transition"
            >
              Siswa
            </Link>
            <Link
              to="/login-guru"
              className="text-center py-[10px] rounded-[8px] bg-white text-primary font-bold text-[13px] shadow-xs"
            >
              Pegawai / Guru
            </Link>
          </div>

          <div className="text-center space-y-[6px]">
            <img
              src="https://www.e-ujian.com/smpithm/logo"
              alt="Logo"
              className="w-[68px] h-[68px] mx-auto object-contain"
            />
            <h1 className="text-[20px] font-bold text-primary leading-tight">Portal Pegawai &amp; Guru</h1>
            <p className="text-[13px] text-gray-500">SIAKAD SMP IT Hidayatul Mubtadi-ien</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-[16px]">
            <div>
              <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                NIK / NIY
              </label>
              <input
                type="text"
                value={nik}
                onChange={(e) => setNik(e.target.value)}
                className="w-full px-[16px] py-[10px] text-[16px] rounded-[10px] bg-gray-50 border border-gray-200 focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition"
                placeholder="Masukkan NIK/NIY Bapak/Ibu"
              />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                Tanggal Lahir
              </label>
              <input
                type="date"
                value={tanggalLahir}
                onChange={(e) => setTanggalLahir(e.target.value)}
                className="w-full px-[16px] py-[10px] text-[16px] rounded-[10px] bg-gray-50 border border-gray-200 focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-primary hover:bg-primary/90 text-white py-[12px] px-[26px] rounded-[10px] font-bold text-[14px] shadow-sm transition flex justify-center items-center gap-[8px] cursor-pointer disabled:opacity-60"
            >
              {isLoading ? 'Memproses...' : 'Masuk Sekarang'}
            </button>

            <div className="pt-[10px] border-t border-gray-100 text-center text-[13px]">
              <span className="text-gray-600">Belum punya akun? </span>
              <Link to="/pendaftaran-guru" className="text-primary hover:underline font-semibold">
                Daftar di sini
              </Link>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
