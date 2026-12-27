import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import {
  Clock,
  Calendar,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  LogOut,
  FileCheck2,
  MapPin,
  ArrowRight,
  UserCheck,
} from 'lucide-react';
import Swal from 'sweetalert2';

const BERKAS_LIST = [
  { key: 'formulir', label: 'Formulir Pendaftaran' },
  { key: 'ijazah', label: 'Fotokopi Ijazah / SKL' },
  { key: 'kk', label: 'Fotokopi Kartu Keluarga (KK)' },
  { key: 'akta', label: 'Fotokopi Akta Kelahiran' },
  { key: 'ktp', label: 'Fotokopi KTP Orang Tua' },
  { key: 'rapor', label: 'Fotokopi Rapor Terakhir' },
  { key: 'foto', label: 'Pas Foto 3x4' },
  { key: 'pindah', label: 'Surat Pindah (Khusus Pindahan)' },
  { key: 'pip', label: 'Kartu KIP / PIP (Jika Ada)' },
];

const LOCAL_SCHEDULE_KEY = 'spmb_jadwal_verifikasi';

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

export default function MenungguVerifikasiSPMB() {
  const navigate = useNavigate();
  const [calonSiswa, setCalonSiswa] = useState(null);
  const [acceptedSiswa, setAcceptedSiswa] = useState(null);
  const [lembaga, setLembaga] = useState(null);
  const [jadwalVerifikasi, setJadwalVerifikasi] = useState({
    tanggal_mulai: '',
    jam_pelayanan: '08.00 – 13.00 WIB',
    lokasi: 'Ruang Panitia SPMB / Tata Usaha Sekolah',
    catatan: 'Harap membawa berkas fisik asli dan fotokopi untuk proses verifikasi dan penerbitan NIPD.',
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadStatus = useCallback(
    async (silent = false) => {
      const rawSession = localStorage.getItem('calon_siswa');
      if (!rawSession) {
        navigate('/login-siswa', { replace: true });
        return;
      }

      if (silent) setIsRefreshing(true);
      else setIsLoading(true);

      try {
        const localObj = JSON.parse(rawSession);

        // 1. Cek apakah sudah diterima menjadi siswa aktif di data_siswa
        let siswaAktif = null;
        if (localObj?.nik) {
          const { data } = await supabase
            .from('data_siswa')
            .select('*')
            .eq('nik', localObj.nik)
            .maybeSingle();
          if (data) siswaAktif = data;
        }
        if (!siswaAktif && localObj?.nisn) {
          const { data } = await supabase
            .from('data_siswa')
            .select('*')
            .eq('nisn', localObj.nisn)
            .maybeSingle();
          if (data) siswaAktif = data;
        }
        setAcceptedSiswa(siswaAktif);

        // 2. Refresh data pendaftar terbaru dari ppdb_pendaftar
        let latestPendaftar = localObj;
        if (localObj?.id) {
          const { data } = await supabase
            .from('ppdb_pendaftar')
            .select('*')
            .eq('id', localObj.id)
            .maybeSingle();
          if (data) {
            latestPendaftar = data;
            localStorage.setItem('calon_siswa', JSON.stringify(data));
          }
        }
        setCalonSiswa(latestPendaftar);

        // 3. Ambil info lembaga
        const { data: lemb } = await supabase
          .from('data_lembaga')
          .select('nama_lembaga, nama_sekolah, logo_url, alamat')
          .limit(1)
          .maybeSingle();
        if (lemb) setLembaga(lemb);

        // 4. Ambil jadwal mulai verifikasi SPMB (Supabase pengaturan_spmb -> fallback localStorage)
        let loadedSchedule = null;
        try {
          const { data: spmbCfg, error: spmbErr } = await supabase
            .from('pengaturan_spmb')
            .select('tanggal_mulai_verifikasi, jam_pelayanan, lokasi_verifikasi, catatan_verifikasi')
            .eq('id', 1)
            .maybeSingle();
          if (!spmbErr && spmbCfg) {
            loadedSchedule = {
              tanggal_mulai: spmbCfg.tanggal_mulai_verifikasi || '',
              jam_pelayanan: spmbCfg.jam_pelayanan || '08.00 – 13.00 WIB',
              lokasi: spmbCfg.lokasi_verifikasi || 'Ruang Panitia SPMB / Tata Usaha Sekolah',
              catatan:
                spmbCfg.catatan_verifikasi ||
                'Harap membawa berkas fisik asli dan fotokopi untuk proses verifikasi dan penerbitan NIPD.',
            };
          }
        } catch {
          // ignore if table not created yet
        }

        if (!loadedSchedule) {
          const savedLocal = localStorage.getItem(LOCAL_SCHEDULE_KEY);
          if (savedLocal) {
            try {
              const parsed = JSON.parse(savedLocal);
              loadedSchedule = {
                tanggal_mulai: parsed.tanggal_mulai || '',
                jam_pelayanan: parsed.jam_pelayanan || '08.00 – 13.00 WIB',
                lokasi: parsed.lokasi || 'Ruang Panitia SPMB / Tata Usaha Sekolah',
                catatan:
                  parsed.catatan ||
                  'Harap membawa berkas fisik asli dan fotokopi untuk proses verifikasi dan penerbitan NIPD.',
              };
            } catch {
              // ignore
            }
          }
        }

        if (loadedSchedule) {
          setJadwalVerifikasi(loadedSchedule);
        }
      } catch (err) {
        console.error('Error loading verification status:', err);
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

  const handleMasukDashboardSiswa = () => {
    if (!acceptedSiswa) return;
    localStorage.setItem('user_siswa', JSON.stringify(acceptedSiswa));
    localStorage.removeItem('calon_siswa');
    navigate('/dashboard-siswa', { replace: true });
  };

  const handleLogout = () => {
    localStorage.removeItem('calon_siswa');
    navigate('/login-siswa', { replace: true });
  };

  const isBerkasAda = (key) => {
    const directVal = calonSiswa?.[`ceklis_${key}`];
    if (typeof directVal === 'string') return directVal.toLowerCase() === 'ada';
    if (typeof directVal === 'boolean') return directVal;
    const nested = calonSiswa?.ceklis_berkas?.[key];
    return nested === true || String(nested || '').toLowerCase() === 'ada';
  };
  const statusBerkas = calonSiswa?.status_berkas || 'Belum Verifikasi';

  const statusBadgeClass =
    statusBerkas === 'Lengkap'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : statusBerkas === 'Kurang'
        ? 'bg-amber-50 text-amber-700 border-amber-200'
        : 'bg-blue-50 text-primary border-primary/20';

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col">
      {/* Header Atas */}
      <header className="bg-white/95 backdrop-blur-sm border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-[1100px] mx-auto px-[16px] sm:px-[26px] py-[16px] flex items-center justify-between gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <img
              src={lembaga?.logo_url || 'https://www.e-ujian.com/smpithm/logo'}
              alt="Logo Sekolah"
              className="w-10 h-10 object-contain rounded-[10px] bg-gray-50 p-1 border border-gray-100 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-[16px] sm:text-[20px] font-bold text-primary leading-tight truncate">
                Status Verifikasi SPMB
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

      <main className="max-w-[1100px] w-full mx-auto px-[16px] sm:px-[26px] py-[26px] space-y-[26px] flex-1">
        {isLoading ? (
          <div className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[26px] animate-pulse">
            <div className="h-[340px] bg-gray-200 rounded-[16px]" />
            <div className="h-[340px] bg-gray-200 rounded-[16px]" />
          </div>
        ) : (
          <>
            {/* Banner jika ternyata sudah resmi diverifikasi & diterima */}
            {acceptedSiswa && (
              <div className="bg-emerald-600 text-white rounded-[16px] p-[26px] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-[16px]">
                <div className="flex items-start gap-[16px]">
                  <div className="w-[42px] h-[42px] rounded-[10px] bg-white/20 flex items-center justify-center shrink-0">
                    <UserCheck size={22} />
                  </div>
                  <div>
                    <h2 className="text-[20px] font-bold">
                      Alhamdulillah! Pendaftaran Anda Sudah Diverifikasi
                    </h2>
                    <p className="text-[13px] text-white/90 mt-[4px]">
                      NIPD Anda telah diterbitkan ({acceptedSiswa.nipd || '-'}) dan ditempatkan di
                      Kelas {acceptedSiswa.kelas || '-'}.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleMasukDashboardSiswa}
                  className="inline-flex items-center gap-[6px] px-[16px] py-[10px] rounded-[10px] bg-white text-emerald-700 hover:bg-emerald-50 font-bold text-[13px] transition shrink-0 cursor-pointer"
                >
                  <span>Masuk Dashboard Siswa</span>
                  <ArrowRight size={16} />
                </button>
              </div>
            )}

            {/* Golden Ratio 61.8% : 38.2% */}
            <div className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[26px] items-start">
              {/* KIRI (61.8%): Status Pendaftaran & Jadwal Verifikasi */}
              <div className="space-y-[26px]">
                {/* Kartu Status Utama */}
                <div className="bg-white rounded-[16px] p-[26px] shadow-sm border border-gray-200 space-y-[16px]">
                  <div className="flex flex-wrap items-center justify-between gap-[10px]">
                    <div className="flex items-center gap-[10px]">
                      <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Clock size={20} />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                          Status Calon Peserta Didik
                        </span>
                        <h2 className="text-[20px] font-bold text-gray-900">
                          Menunggu Verifikasi Tim SPMB
                        </h2>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-[6px] px-[12px] py-[6px] rounded-[6px] border text-[12px] font-bold ${statusBadgeClass}`}
                    >
                      {statusBerkas === 'Lengkap' ? (
                        <CheckCircle2 size={14} />
                      ) : (
                        <AlertCircle size={14} />
                      )}
                      {statusBerkas}
                    </span>
                  </div>

                  <p className="text-[13px] text-gray-600 leading-[21px]">
                    Halo <strong>{calonSiswa?.nama || 'Calon Siswa'}</strong>, data pendaftaran
                    online Anda sudah tersimpan di sistem. Saat ini akun Anda sedang menunggu proses{' '}
                    <strong>verifikasi berkas fisik oleh Panitia SPMB</strong>. Nomor Induk
                    Peserta Didik (<strong>NIPD</strong>) dan akses penuh portal siswa akan aktif
                    otomatis setelah verifikasi selesai.
                  </p>

                  {/* Ringkasan Identitas */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-[10px] pt-[16px] border-t border-gray-100 text-[13px]">
                    <div className="bg-gray-50 rounded-[10px] p-[12px]">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                        Nama Lengkap
                      </span>
                      <span className="font-bold text-gray-900">{calonSiswa?.nama || '-'}</span>
                    </div>
                    <div className="bg-gray-50 rounded-[10px] p-[12px]">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                        NIK / NISN
                      </span>
                      <span className="font-bold text-gray-900 tabular-nums">
                        {calonSiswa?.nik || '-'}
                        {calonSiswa?.nisn ? ` / ${calonSiswa.nisn}` : ''}
                      </span>
                    </div>
                    <div className="bg-gray-50 rounded-[10px] p-[12px]">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                        Tahun Pelajaran
                      </span>
                      <span className="font-bold text-gray-900">
                        {calonSiswa?.tahun_ajaran || '-'}
                      </span>
                    </div>
                    <div className="bg-gray-50 rounded-[10px] p-[12px]">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
                        NIPD
                      </span>
                      <span className="font-semibold text-gray-500 italic">
                        Diterbitkan setelah verifikasi SPMB
                      </span>
                    </div>
                  </div>
                </div>

                {/* Kartu Informasi Tanggal Mulai Verifikasi */}
                <div className="bg-white rounded-[16px] p-[26px] shadow-sm border-2 border-primary/20 space-y-[16px]">
                  <div className="flex items-center gap-[10px]">
                    <div className="w-[42px] h-[42px] rounded-[10px] bg-primary text-white flex items-center justify-center shrink-0">
                      <Calendar size={20} />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-primary block">
                        Jadwal Pelayanan Panitia SPMB
                      </span>
                      <h3 className="text-[20px] font-bold text-gray-900">
                        Informasi Tanggal Mulai Verifikasi
                      </h3>
                    </div>
                  </div>

                  <div className="bg-primary/5 border border-primary/15 rounded-[12px] p-[16px] space-y-[10px]">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 block">
                        Panitia Mulai Memverifikasi Pada
                      </span>
                      <p className="text-[20px] font-extrabold text-primary mt-[2px]">
                        {jadwalVerifikasi.tanggal_mulai
                          ? formatTanggalIndo(jadwalVerifikasi.tanggal_mulai)
                          : 'Akan diinformasikan oleh Panitia SPMB'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-[10px] pt-[10px] border-t border-primary/10 text-[13px] text-gray-700">
                      <div className="flex items-center gap-[6px]">
                        <Clock size={15} className="text-primary shrink-0" />
                        <span>
                          <strong>Jam:</strong> {jadwalVerifikasi.jam_pelayanan}
                        </span>
                      </div>
                      <div className="flex items-center gap-[6px]">
                        <MapPin size={15} className="text-primary shrink-0" />
                        <span>
                          <strong>Lokasi:</strong> {jadwalVerifikasi.lokasi}
                        </span>
                      </div>
                    </div>
                  </div>

                  {jadwalVerifikasi.catatan && (
                    <p className="text-[13px] text-gray-600 leading-[21px]">
                      <strong>Catatan Panitia:</strong> {jadwalVerifikasi.catatan}
                    </p>
                  )}
                </div>
              </div>

              {/* KANAN (38.2%): Checklist Berkas Fisik */}
              <div className="bg-white rounded-[16px] p-[26px] shadow-sm border border-gray-200 space-y-[16px]">
                <div className="flex items-center gap-[10px] pb-[10px] border-b border-gray-100">
                  <div className="w-[34px] h-[34px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <FileCheck2 size={18} />
                  </div>
                  <div>
                    <h3 className="text-[16px] font-bold text-gray-900">Kelengkapan Berkas Fisik</h3>
                    <p className="text-[12px] text-gray-500">
                      Status pengecekan berkas oleh Panitia SPMB
                    </p>
                  </div>
                </div>

                <ul className="space-y-[10px]">
                  {BERKAS_LIST.map((b) => {
                    const isChecked = isBerkasAda(b.key);
                    return (
                      <li
                        key={b.key}
                        className={`flex items-center justify-between gap-[10px] p-[10px] rounded-[10px] border text-[13px] ${
                          isChecked
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : 'bg-gray-50 border-gray-200 text-gray-600'
                        }`}
                      >
                        <span className="font-medium">{b.label}</span>
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-[8px] py-[3px] rounded-[6px] shrink-0 ${
                            isChecked
                              ? 'bg-emerald-600 text-white'
                              : 'bg-gray-200 text-gray-600'
                          }`}
                        >
                          {isChecked ? 'Ada' : 'Belum'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
