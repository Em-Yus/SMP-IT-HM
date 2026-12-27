import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import {
  Clock,
  Calendar,
  MapPin,
  RefreshCw,
  LogOut,
  ArrowRight,
  UserCheck,
  Briefcase,
} from 'lucide-react';
import Swal from 'sweetalert2';

const LOCAL_GURU_SCHEDULE_KEY = 'rekrutmen_guru_jadwal_verifikasi';

function formatTanggalIndo(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export default function MenungguVerifikasiGuru() {
  const navigate = useNavigate();
  const [calonGuru, setCalonGuru] = useState(null);
  const [isVerified, setIsVerified] = useState(false);
  const [lembaga, setLembaga] = useState(null);
  const [jadwal, setJadwal] = useState({
    tanggal_mulai: '',
    jam_pelayanan: '08.00 – 13.00 WIB',
    lokasi: 'Kantor Kepala Sekolah / Tata Usaha',
    catatan: 'Harap membawa berkas lamaran, ijazah terakhir, dan KTP asli saat verifikasi.',
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadStatus = useCallback(
    async (silent = false) => {
      const raw = localStorage.getItem('calon_guru');
      if (!raw) {
        navigate('/login-guru', { replace: true });
        return;
      }

      if (silent) setIsRefreshing(true);
      else setIsLoading(true);

      try {
        const localObj = JSON.parse(raw);

        const [{ data: freshGuru }, { data: lemb }] = await Promise.all([
          supabase.from('data_guru').select('*').eq('id', localObj.id).maybeSingle(),
          supabase
            .from('data_lembaga')
            .select('nama_lembaga, nama_sekolah, logo_url')
            .limit(1)
            .maybeSingle(),
        ]);

        if (lemb) setLembaga(lemb);

        if (freshGuru) {
          setCalonGuru(freshGuru);
          localStorage.setItem('calon_guru', JSON.stringify(freshGuru));
          const verifiedNow =
            !freshGuru.tanggal_keluar &&
            String(freshGuru.status_pegawai || '').trim() !== 'Menunggu Verifikasi';
          setIsVerified(verifiedNow);
        } else {
          setCalonGuru(localObj);
        }

        try {
          const saved = localStorage.getItem(LOCAL_GURU_SCHEDULE_KEY);
          if (saved) setJadwal((prev) => ({ ...prev, ...JSON.parse(saved) }));
        } catch {
          // ignore
        }
      } catch (err) {
        console.error(err);
        Swal.fire({
          icon: 'error',
          title: 'Gagal Memuat Status',
          text: 'Terjadi kesalahan saat memeriksa status verifikasi.',
          confirmButtonColor: '#1E257F',
        });
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [navigate]
  );

  useEffect(() => {
    loadStatus(false);
  }, [loadStatus]);

  const handleMasukDashboard = () => {
    if (!calonGuru) return;
    localStorage.setItem('user_guru', JSON.stringify(calonGuru));
    localStorage.removeItem('calon_guru');
    navigate('/dashboard-guru', { replace: true });
  };

  const handleLogout = () => {
    localStorage.removeItem('calon_guru');
    navigate('/login-guru', { replace: true });
  };

  return (
    <div className="min-h-dvh bg-[#f8fafc] flex flex-col">
      <header className="bg-white/95 backdrop-blur-sm border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-[920px] mx-auto px-[16px] sm:px-[26px] py-[16px] flex items-center justify-between gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <img
              src={lembaga?.logo_url || 'https://www.e-ujian.com/smpithm/logo'}
              alt="Logo"
              className="w-10 h-10 object-contain rounded-[10px] bg-gray-50 p-1 border border-gray-100 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-[16px] sm:text-[20px] font-bold text-primary leading-tight truncate">
                Status Pendaftaran Guru &amp; Staff
              </h1>
              <p className="text-[12px] text-gray-500 truncate">
                {lembaga?.nama_lembaga || lembaga?.nama_sekolah || 'SMP IT Hidayatul Mubtadi-ien'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-[10px] shrink-0">
            <button
              type="button"
              onClick={() => loadStatus(true)}
              disabled={isLoading || isRefreshing}
              className="inline-flex items-center gap-[6px] px-[16px] py-[10px] rounded-[10px] bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-primary text-[13px] font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Perbarui Status</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-[6px] px-[16px] py-[10px] rounded-[10px] bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 text-[13px] font-semibold transition cursor-pointer"
            >
              <LogOut size={14} />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[920px] w-full mx-auto px-[16px] sm:px-[26px] py-[26px] space-y-[26px] flex-1">
        {isLoading ? (
          <div className="h-[320px] bg-gray-200 rounded-[16px] animate-pulse" />
        ) : (
          <>
            {isVerified && (
              <div className="bg-emerald-600 text-white rounded-[16px] p-[26px] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-[16px]">
                <div className="flex items-start gap-[16px]">
                  <div className="w-[42px] h-[42px] rounded-[10px] bg-white/20 flex items-center justify-center shrink-0">
                    <UserCheck size={22} />
                  </div>
                  <div>
                    <h2 className="text-[20px] font-bold">
                      Alhamdulillah! Akun Pegawai Sudah Diverifikasi
                    </h2>
                    <p className="text-[13px] text-white/90 mt-[4px]">
                      Status kepegawaian Anda kini aktif sebagai {calonGuru?.status_pegawai}.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleMasukDashboard}
                  className="inline-flex items-center gap-[6px] px-[16px] py-[10px] rounded-[10px] bg-white text-emerald-700 hover:bg-emerald-50 font-bold text-[13px] transition shrink-0 cursor-pointer"
                >
                  <span>Masuk Dashboard Guru</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            )}

            <div className="bg-white rounded-[16px] p-[26px] shadow-sm border border-gray-200 space-y-[16px]">
              <div className="flex items-center gap-[12px]">
                <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Clock size={20} />
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                    Status Rekrutmen Pegawai
                  </span>
                  <h2 className="text-[20px] font-bold text-gray-900">
                    Menunggu Verifikasi Pihak Sekolah
                  </h2>
                </div>
              </div>

              <p className="text-[13px] text-gray-600 leading-[21px]">
                Halo <strong>{calonGuru?.nama || 'Pendaftar'}</strong>, data pendaftaran guru/tenaga
                kependidikan Anda sudah tersimpan di sistem. Saat ini akun Anda menunggu proses{' '}
                <strong>verifikasi oleh Admin / Kepala Sekolah</strong> sebelum dapat mengakses
                Dashboard SIAKAD.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-[10px] pt-[16px] border-t border-gray-100 text-[13px]">
                <div className="bg-gray-50 rounded-[10px] p-[12px]">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Nama Lengkap
                  </span>
                  <span className="font-bold text-gray-900">{calonGuru?.nama || '-'}</span>
                </div>
                <div className="bg-gray-50 rounded-[10px] p-[12px]">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                    NIK
                  </span>
                  <span className="font-bold text-gray-900 tabular-nums">{calonGuru?.nik || '-'}</span>
                </div>
                <div className="bg-gray-50 rounded-[10px] p-[12px]">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Pendidikan Terakhir
                  </span>
                  <span className="font-bold text-gray-900">{calonGuru?.pendidikan || '-'}</span>
                </div>
                <div className="bg-gray-50 rounded-[10px] p-[12px]">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                    Status Saat Ini
                  </span>
                  <span className="font-semibold text-amber-700 inline-flex items-center gap-1">
                    <Briefcase size={13} /> {calonGuru?.status_pegawai || 'Menunggu Verifikasi'}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-[16px] p-[26px] shadow-sm border-2 border-primary/20 space-y-[16px]">
              <div className="flex items-center gap-[10px]">
                <div className="w-[42px] h-[42px] rounded-[10px] bg-primary text-white flex items-center justify-center shrink-0">
                  <Calendar size={20} />
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-primary block">
                    Informasi Verifikasi &amp; Wawancara
                  </span>
                  <h3 className="text-[20px] font-bold text-gray-900">
                    Jadwal Verifikasi Pihak Sekolah
                  </h3>
                </div>
              </div>

              <div className="bg-primary/5 border border-primary/15 rounded-[12px] p-[16px] space-y-[10px]">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 block">
                    Tanggal Mulai Verifikasi
                  </span>
                  <p className="text-[20px] font-extrabold text-primary mt-[2px]">
                    {jadwal.tanggal_mulai
                      ? formatTanggalIndo(jadwal.tanggal_mulai)
                      : 'Akan diinformasikan melalui WhatsApp oleh pihak sekolah'}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-[10px] pt-[10px] border-t border-primary/10 text-[13px] text-gray-700">
                  <div className="flex items-center gap-[6px]">
                    <Clock size={15} className="text-primary shrink-0" />
                    <span>
                      <strong>Jam:</strong> {jadwal.jam_pelayanan}
                    </span>
                  </div>
                  <div className="flex items-center gap-[6px]">
                    <MapPin size={15} className="text-primary shrink-0" />
                    <span>
                      <strong>Lokasi:</strong> {jadwal.lokasi}
                    </span>
                  </div>
                </div>
              </div>

              {jadwal.catatan && (
                <p className="text-[13px] text-gray-600 leading-[21px]">
                  <strong>Catatan:</strong> {jadwal.catatan}
                </p>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
