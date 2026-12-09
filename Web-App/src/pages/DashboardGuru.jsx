import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import {
  Megaphone,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Calendar,
  ArrowUpRight,
  Briefcase,
} from 'lucide-react';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchRoleDashboardBundle,
  canAccessRoute,
} from '../utils/dashboardHelper';
import RoleDashboardSections from '../components/dashboard/RoleDashboardSections';
import { getSapaanPegawai } from '../utils/sapaanHelper';

export default function DashboardGuru() {
  const navigate = useNavigate();
  const [userData, setUserData] = useState(null);

  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);
  const [filterTahun, setFilterTahun] = useState(() => getDefaultTahunPelajaran());
  const [filterSemester, setFilterSemester] = useState(() => getDefaultSemester());

  const [bundle, setBundle] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const session = localStorage.getItem('user_guru');
    if (session) {
      try {
        setUserData(JSON.parse(session));
      } catch {
        setUserData(null);
      }
    } else {
      setIsLoading(false);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!userData?.id) return;
    setIsLoading(true);
    try {
      const data = await fetchRoleDashboardBundle(supabase, {
        user: userData,
        tahunAjaran: filterTahun,
        semester: filterSemester,
      });
      setBundle(data);
    } catch (err) {
      console.error('Gagal memuat dashboard jabatan:', err);
    } finally {
      setIsLoading(false);
    }
  }, [userData, filterTahun, filterSemester]);

  useEffect(() => {
    if (userData?.id) {
      loadDashboard();
    }
  }, [userData, loadDashboard]);

  const formatDate = (dateString) => {
    if (!dateString) return '-';
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date(dateString));
    } catch {
      return dateString;
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 10) return 'Selamat Pagi';
    if (hour < 15) return 'Selamat Siang';
    if (hour < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  };

  const orderedRoles = bundle?.orderedRoles || [];
  const myPresensi = bundle?.myPresensiToday || null;
  const pengumuman = bundle?.pengumuman || [];
  const allowedPermissions = bundle?.allowedPermissions || [];

  return (
    <div className="space-y-6">
      {/* HEADER BANNER & FILTER PERIODE */}
      <div className="bg-gradient-to-r from-[#1E257F] to-[#2d37a8] text-white rounded-2xl p-6 shadow-md relative overflow-hidden">
        <div className="absolute -right-10 -top-10 w-44 h-44 bg-[#84D43F]/15 rounded-full pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-200">
              {getGreeting()} • {bundle?.todayDayName || 'Hari Ini'}, {formatDate(new Date())}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold mt-1">
              {userData?.nama || 'Guru / Pegawai'}
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {orderedRoles.length > 0 ? (
                orderedRoles.map((role, idx) => (
                  <span
                    key={`${role.key}-${idx}`}
                    className={`px-3 py-1 rounded-full text-xs font-bold border ${
                      role.isPrimary
                        ? 'bg-[#84D43F] text-[#1E257F] border-[#84D43F]'
                        : 'bg-white/15 text-white border-white/25'
                    }`}
                  >
                    {role.label}
                  </span>
                ))
              ) : (
                <span className="bg-white/15 text-indigo-100 px-3 py-1 rounded-full text-xs font-semibold">
                  {isLoading ? 'Memuat jabatan...' : 'Belum ada jabatan ditetapkan'}
                </span>
              )}
            </div>
          </div>

          {/* Pemilih Periode Ringkas (TP & Semester) + Refresh */}
          <div className="flex flex-wrap items-center gap-2 bg-white/10 backdrop-blur-sm p-2 rounded-xl border border-white/15 self-start lg:self-center">
            <select
              value={filterTahun}
              onChange={(e) => setFilterTahun(e.target.value)}
              aria-label="Tahun Pelajaran"
              className="px-3 py-1.5 rounded-lg bg-white text-[#1E257F] text-xs font-bold outline-none cursor-pointer"
            >
              {tahunOptions.map((tp) => (
                <option key={tp} value={tp}>
                  TP {tp}
                </option>
              ))}
            </select>
            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value)}
              aria-label="Semester"
              className="px-3 py-1.5 rounded-lg bg-white text-[#1E257F] text-xs font-bold outline-none cursor-pointer"
            >
              <option value="Ganjil">Semester Ganjil</option>
              <option value="Genap">Semester Genap</option>
            </select>
            <button
              type="button"
              onClick={loadDashboard}
              disabled={isLoading}
              title="Muat ulang data dashboard"
              className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white transition disabled:opacity-60"
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {/* BAGIAN UMUM (SEMUA PEGAWAI): PRESENSI SAYA HARI INI & PENGUMUMAN SEKOLAH */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Status Presensi Saya Hari Ini */}
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-gray-800 text-sm flex items-center gap-2">
                <Clock size={17} className="text-[#1E257F]" /> Presensi Saya Hari Ini
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  myPresensi
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {myPresensi ? myPresensi.status || 'Tercatat' : 'Belum Presensi'}
              </span>
            </div>

            {myPresensi ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100">
                  <p className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
                    <CheckCircle2 size={13} /> Jam Datang
                  </p>
                  <p className="text-lg font-extrabold text-emerald-900 mt-0.5">
                    {myPresensi.waktu_datang ? String(myPresensi.waktu_datang).slice(0, 5) : '-'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100">
                  <p className="text-[11px] text-blue-700 font-semibold flex items-center gap-1">
                    <Calendar size={13} /> Jam Pulang
                  </p>
                  <p className="text-lg font-extrabold text-blue-900 mt-0.5">
                    {myPresensi.waktu_pulang ? String(myPresensi.waktu_pulang).slice(0, 5) : 'Belum'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-100 flex items-start gap-2.5 text-xs text-amber-900">
                <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <span>{getSapaanPegawai()} belum tercatat melakukan presensi pegawai hari ini.</span>
              </div>
            )}
          </div>

          {canAccessRoute(allowedPermissions, '/presensi-guru') && (
            <button
              type="button"
              onClick={() => navigate('/presensi-guru')}
              className="w-full py-2 px-3 rounded-xl bg-[#1E257F]/5 hover:bg-[#1E257F] text-[#1E257F] hover:text-white text-xs font-bold transition flex items-center justify-center gap-1.5"
            >
              <span>Buka Presensi Pegawai</span>
              <ArrowUpRight size={14} />
            </button>
          )}
        </div>

        {/* Pengumuman Sekolah (3 terbaru) */}
        <div className="lg:col-span-2 bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
          <div className="flex items-center justify-between mb-3 pb-2 border-b border-gray-100">
            <h3 className="font-bold text-gray-800 text-sm flex items-center gap-2">
              <Megaphone size={17} className="text-[#1E257F]" /> Pengumuman Sekolah Terbaru
            </h3>
            {canAccessRoute(allowedPermissions, '/cms-pengumuman') && (
              <button
                type="button"
                onClick={() => navigate('/cms-pengumuman')}
                className="text-xs font-bold text-[#1E257F] hover:underline flex items-center gap-0.5"
              >
                Kelola <ArrowUpRight size={13} />
              </button>
            )}
          </div>

          {pengumuman.length === 0 ? (
            <div className="text-center text-gray-400 py-7 text-xs bg-gray-50 rounded-xl">
              Belum ada pengumuman aktif untuk guru saat ini.
            </div>
          ) : (
            <div className="space-y-2.5">
              {pengumuman.map((item) => (
                <div
                  key={item.id}
                  className="bg-indigo-50/40 p-3.5 rounded-xl border border-indigo-100/80 hover:border-indigo-200 transition"
                >
                  <div className="flex justify-between items-start gap-2">
                    <h4 className="font-bold text-[#1E257F] text-sm leading-snug">{item.judul}</h4>
                    <span className="text-[10px] font-bold text-white bg-[#1E257F] px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                      {formatDate(item.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-gray-600 mt-1.5 line-clamp-2 whitespace-pre-line leading-relaxed">
                    {item.isi}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* TUMPUKAN WIDGET PER JABATAN */}
      {isLoading && !bundle ? (
        <div className="bg-white p-14 rounded-2xl border border-gray-100 flex flex-col items-center justify-center gap-3">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#1E257F]" />
          <p className="text-xs font-semibold text-gray-500">Menyiapkan ringkasan dashboard jabatan {getSapaanPegawai()}...</p>
        </div>
      ) : orderedRoles.length > 0 ? (
        <RoleDashboardSections
          orderedRoles={orderedRoles}
          rolesData={bundle?.rolesData || {}}
          classBreakdown={bundle?.classBreakdown || []}
          totalSiswaSummary={bundle?.totalSiswaSummary}
          allowedPermissions={allowedPermissions}
          tahunAjaran={filterTahun}
          semester={filterSemester}
          onNavigate={(route) => navigate(route)}
        />
      ) : (
        <div className="bg-white p-10 rounded-2xl border border-gray-100 text-center">
          <div className="inline-flex bg-indigo-50 p-4 rounded-full text-[#1E257F] mb-3">
            <Briefcase size={28} />
          </div>
          <h3 className="text-base font-bold text-gray-800">Jabatan Belum Ditetapkan</h3>
          <p className="text-xs text-gray-500 max-w-md mx-auto mt-1">
            Hubungi Operator Sekolah untuk menetapkan jabatan {getSapaanPegawai()} di menu Data Jabatan agar ringkasan dashboard muncul sesuai tugas {getSapaanPegawai()}.
          </p>
        </div>
      )}
    </div>
  );
}
