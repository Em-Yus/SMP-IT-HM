import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import Swal from 'sweetalert2';
import { supabase } from '../services/supabaseClient';
import { Html5QrcodeScanner } from 'html5-qrcode';
import CryptoJS from 'crypto-js';
import { ScanLine, User, ArrowLeft } from 'lucide-react';

export default function LoginSiswa() {
  const [nisn, setNisn] = useState('');
  const [tanggalLahir, setTanggalLahir] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const navigate = useNavigate();

  const SECRET_KEY = import.meta.env.VITE_KARTU_SISWA_SECRET || "KARTU_SISWA_SECRET";

  useEffect(() => {
    let scanner = null;
    if (isScanning) {
      scanner = new Html5QrcodeScanner(
        "reader",
        { fps: 10, qrbox: { width: 250, height: 250 } },
        false
      );

      scanner.render(
        async (decodedText) => {
          // Pause scanning while processing
          if (scanner) scanner.pause();
          
          try {
            const bytes = CryptoJS.AES.decrypt(decodedText, SECRET_KEY);
            const nipd = bytes.toString(CryptoJS.enc.Utf8);

            if (!nipd || nipd === "NO-DATA") {
              throw new Error("QR Code tidak valid atau kosong.");
            }

            // Verify and login
            Swal.fire({ title: 'Memproses...', text: 'Memverifikasi data kartu...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });

            const { data: siswaData, error: siswaErr } = await supabase
              .from('data_siswa')
              .select('*')
              .eq('nipd', nipd)
              .maybeSingle();

            if (siswaErr || !siswaData) {
              Swal.fire({ icon: 'error', title: 'Akses Ditolak', text: 'Data siswa tidak ditemukan dari QR Code ini.' });
              if (scanner) scanner.resume();
            } else {
              if (scanner) scanner.clear();
              setIsScanning(false);
              localStorage.setItem('user_siswa', JSON.stringify(siswaData));
              Swal.close();
              successLogin(siswaData.nama);
            }
          } catch (err) {
            console.error("Scan error:", err);
            Swal.fire({ icon: 'error', title: 'QR Code Tidak Valid', text: 'Pastikan ini adalah QR Code Kartu Pelajar yang sah.' });
            if (scanner) scanner.resume();
          }
        },
        (errorMessage) => {
          // ignore scan failures (happens continuously until QR is found)
        }
      );
    }

    return () => {
      if (scanner) {
        scanner.clear().catch(error => {
          console.error("Failed to clear html5QrcodeScanner. ", error);
        });
      }
    };
  }, [isScanning]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setIsLoading(true);

    if (!nisn || !tanggalLahir) {
      Swal.fire({ icon: 'warning', title: 'Oops...', text: 'NISN/NIK dan Tanggal Lahir wajib diisi!' });
      setIsLoading(false);
      return;
    }

    const identifier = nisn.trim();

    try {
      // Menggunakan pendekatan Supabase Auth (NISN dikonversi menjadi email)
      const email = `${identifier}@smpithm.local`;

      const { data: authData, error } = await supabase.auth.signInWithPassword({
        email: email,
        password: tanggalLahir
      });

      if (error || !authData.user) {
        // Fallback 1: query langsung ke tabel data_siswa (NISN atau NIK)
        const { data: siswaData } = await supabase
          .from('data_siswa')
          .select('*')
          .or(`nisn.eq.${identifier},nik.eq.${identifier}`)
          .eq('tanggal_lahir', tanggalLahir)
          .maybeSingle();

        if (siswaData) {
          localStorage.setItem('user_siswa', JSON.stringify(siswaData));
          successLogin(siswaData.nama);
        } else {
          // Fallback 2: cek calon siswa yang sudah mendaftar di ppdb_pendaftar (belum diverifikasi)
          const { data: pendaftarData } = await supabase
            .from('ppdb_pendaftar')
            .select('*')
            .or(`nisn.eq.${identifier},nik.eq.${identifier}`)
            .eq('tanggal_lahir', tanggalLahir)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (pendaftarData) {
            localStorage.setItem('calon_siswa', JSON.stringify(pendaftarData));
            Swal.fire({
              icon: 'info',
              title: 'Menunggu Verifikasi SPMB',
              text: `Halo ${pendaftarData.nama}, pendaftaran Anda sedang menunggu verifikasi berkas fisik oleh Panitia SPMB.`,
              timer: 1800,
              showConfirmButton: false
            }).then(() => {
              navigate('/menunggu-verifikasi-spmb');
            });
          } else {
            Swal.fire({ icon: 'error', title: 'Login Gagal', text: 'NISN/NIK atau Tanggal Lahir salah!' });
          }
        }
      } else {
        const userMeta = authData.user.user_metadata;
        localStorage.setItem('user_siswa', JSON.stringify(userMeta));
        successLogin(userMeta.nama || userMeta.nama_lengkap);
      }
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Terjadi Kesalahan', text: 'Gagal terhubung ke server.' });
    } finally {
      setIsLoading(false);
    }
  };

  const successLogin = (nama) => {
    Swal.fire({
      icon: 'success',
      title: 'Login Berhasil',
      text: `Selamat datang, ${nama || 'Siswa'}!`,
      timer: 1500,
      showConfirmButton: false
    }).then(() => {
      navigate('/dashboard-siswa');
    });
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
              className="text-center py-[10px] rounded-[8px] bg-white text-primary font-bold text-[13px] shadow-xs"
            >
              Siswa
            </Link>
            <Link
              to="/login-guru"
              className="text-center py-[10px] rounded-[8px] text-gray-600 hover:text-primary font-semibold text-[13px] transition"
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
            <h1 className="text-[20px] font-bold text-primary leading-tight">Portal Siswa</h1>
            <p className="text-[13px] text-gray-500">SIAKAD SMP IT Hidayatul Mubtadi-ien</p>
          </div>

          <div className="grid grid-cols-2 gap-[6px] bg-gray-100 p-[4px] rounded-[10px]">
            <button
              type="button"
              onClick={() => setIsScanning(false)}
              className={`flex justify-center items-center gap-[6px] py-[8px] text-[13px] font-semibold rounded-[8px] transition cursor-pointer ${
                !isScanning ? 'bg-white text-primary shadow-xs' : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <User size={15} /> Formulir
            </button>
            <button
              type="button"
              onClick={() => setIsScanning(true)}
              className={`flex justify-center items-center gap-[6px] py-[8px] text-[13px] font-semibold rounded-[8px] transition cursor-pointer ${
                isScanning ? 'bg-white text-primary shadow-xs' : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <ScanLine size={15} /> Scan Kartu
            </button>
          </div>

          {isScanning ? (
            <div className="space-y-[16px]">
              <div className="bg-gray-50 p-[10px] rounded-[12px] overflow-hidden border border-gray-200">
                <div id="reader" className="w-full" />
              </div>
              <p className="text-center text-[13px] text-gray-500">
                Arahkan kamera ke QR Code pada Kartu Pelajar kamu.
              </p>
              <button
                type="button"
                onClick={() => setIsScanning(false)}
                className="w-full bg-white border border-gray-200 text-gray-700 py-[10px] px-[16px] rounded-[10px] font-semibold text-[13px] hover:bg-gray-50 transition cursor-pointer"
              >
                Kembali ke Formulir
              </button>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-[16px]">
              <div>
                <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                  NISN atau NIK
                </label>
                <input
                  type="text"
                  value={nisn}
                  onChange={(e) => setNisn(e.target.value)}
                  className="w-full px-[16px] py-[10px] text-[16px] rounded-[10px] bg-gray-50 border border-gray-200 focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition"
                  placeholder="Masukkan NISN atau NIK"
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
                <Link to="/pendaftaran-siswa" className="text-primary hover:underline font-semibold">
                  Daftar di sini
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
