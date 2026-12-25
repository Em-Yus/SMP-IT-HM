import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import {
  LayoutDashboard,
  Megaphone,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Calendar,
  ArrowUpRight,
  ChevronDown,
  Briefcase,
  RotateCcw,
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
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

function DashboardGuruSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Menyiapkan ringkasan dashboard pegawai"
      className="space-y-6"
    >
      <span className="sr-only">Menyiapkan ringkasan dashboard jabatan...</span>

      {/* Skeleton Kartu Identitas & Periode */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2.5 flex-1">
            <div className="h-3.5 w-36 bg-gray-200 rounded-md animate-pulse" />
            <div className="h-7 w-60 max-w-full bg-gray-200 rounded-lg animate-pulse" />
            <div className="flex flex-wrap gap-2 pt-1">
              <div className="h-6 w-28 bg-gray-200 rounded-full animate-pulse" />
              <div className="h-6 w-24 bg-gray-200 rounded-full animate-pulse" />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="h-10 w-36 bg-gray-200 rounded-xl animate-pulse" />
            <div className="h-10 w-36 bg-gray-200 rounded-xl animate-pulse" />
          </div>
        </div>
      </div>

      {/* Skeleton Presensi & Pengumuman */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-4 w-36 bg-gray-200 rounded animate-pulse" />
            <div className="h-5 w-20 bg-gray-200 rounded-full animate-pulse" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="h-20 bg-gray-200 rounded-xl animate-pulse" />
            <div className="h-20 bg-gray-200 rounded-xl animate-pulse" />
          </div>
          <div className="h-9 w-full bg-gray-200 rounded-xl animate-pulse" />
        </div>
        <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100">
            <div className="h-4 w-44 bg-gray-200 rounded animate-pulse" />
            <div className="h-4 w-16 bg-gray-200 rounded animate-pulse" />
          </div>
          {[1, 2, 3].map((item) => (
            <div key={item} className="space-y-2 py-2 border-b border-gray-100 last:border-b-0">
              <div className="flex items-center justify-between gap-3">
                <div className="h-4 w-2/3 bg-gray-200 rounded animate-pulse" />
                <div className="h-5 w-20 bg-gray-200 rounded-full animate-pulse" />
              </div>
              <div className="h-3.5 w-full bg-gray-200 rounded animate-pulse" />
            </div>
          ))}
        </div>
      </div>

      {/* Skeleton Widget Jabatan */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gray-200 rounded-xl animate-pulse" />
            <div className="space-y-1.5">
              <div className="h-4 w-40 bg-gray-200 rounded animate-pulse" />
              <div className="h-3 w-56 bg-gray-200 rounded animate-pulse" />
            </div>
          </div>
          <div className="h-8 w-24 bg-gray-200 rounded-lg animate-pulse" />
        </div>
        <div className="p-5 grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((card) => (
            <div key={card} className="h-24 bg-gray-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function DashboardGuru() {
  const navigate = useNavigate();
  const stickyHeaderRef = useStickyPageHeader();
  const [userData, setUserData] = useState(null);

  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);
  const [filterTahun, setFilterTahun] = useState(() => getDefaultTahunPelajaran());
  const [filterSemester, setFilterSemester] = useState(() => getDefaultSemester());

  const [bundle, setBundle] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [highlightedRoleId, setHighlightedRoleId] = useState(null);
  const [expandTarget, setExpandTarget] = useState(null);
  const highlightTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const handleJumpToRole = useCallback((role, idx) => {
    const sectionId = `role-section-${role.key}-${idx}`;
    setExpandTarget({ id: sectionId, seq: Date.now() });
    setHighlightedRoleId(sectionId);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedRoleId((prev) => (prev === sectionId ? null : prev));
    }, 1500);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = document.getElementById(sectionId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }, []);

  useEffect(() => {
    const session = localStorage.getItem('user_guru');
    if (session) {
      try {
        setUserData(JSON.parse(session));
      } catch {
        setUserData(null);
        setIsLoading(false);
      }
    } else {
      setIsLoading(false);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!userData?.id) return;
    setIsLoading(true);
    setErrorMsg('');
    try {
      const data = await fetchRoleDashboardBundle(supabase, {
        user: userData,
        tahunAjaran: filterTahun,
        semester: filterSemester,
      });
      setBundle(data);
    } catch (err) {
      console.error('Gagal memuat dashboard jabatan:', err);
      setErrorMsg('Gagal memuat ringkasan dashboard. Periksa koneksi internet lalu coba muat ulang.');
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
  const isInitialLoading = isLoading && !bundle;
  const isRefreshing = isLoading && Boolean(bundle);

  return (
    <div>
      {/* STICKY PAGE HEADER (Standar SKILL.md 4B: z-30 selalu di atas header tabel z-20) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <LayoutDashboard size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Dashboard Pegawai
              </h2>
              <p className="text-xs sm:text-sm text-gray-600 mt-0.5 truncate">
                {getGreeting()} · {bundle?.todayDayName || 'Hari Ini'}, {formatDate(new Date())}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={loadDashboard}
              disabled={isLoading}
              aria-busy={isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-primary text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
            >
              <RefreshCw
                size={14}
                className={isLoading ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Memperbarui...' : 'Muat Ulang'}</span>
            </button>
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
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Coba Lagi</span>
          </button>
        </div>
      )}

      {/* INITIAL LOADING SKELETON SHIMMER (Standar SKILL.md 4F) */}
      {isInitialLoading ? (
        <DashboardGuruSkeleton />
      ) : (
        <div
          aria-busy={isRefreshing}
          className={`space-y-6 transition-opacity duration-200 ${
            isRefreshing ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          {/* KARTU IDENTITAS PEGAWAI & FILTER PERIODE (Body Card, bukan di Sticky Header) */}
          <section className="bg-primary text-white rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#E0E7FF]">
                  Ringkasan Tugas &amp; Kinerja · TP {filterTahun} Semester {filterSemester}
                </p>
                <h3 className="text-xl sm:text-2xl font-bold text-white mt-1 truncate">
                  {userData?.nama || 'Guru / Pegawai'}
                </h3>
                <div className="mt-3 flex flex-wrap gap-2">
                  {orderedRoles.length > 0 ? (
                    orderedRoles.map((role, idx) => (
                      <button
                        key={`${role.key}-${idx}`}
                        type="button"
                        onClick={() => handleJumpToRole(role, idx)}
                        title={`Lompat ke ringkasan ${role.label}`}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                          role.isPrimary
                            ? 'bg-secondary text-primary hover:bg-[#95df54]'
                            : 'bg-white/15 text-white border border-white/25 hover:bg-white/25'
                        }`}
                      >
                        <span>{role.label}</span>
                        <ChevronDown size={13} aria-hidden="true" />
                      </button>
                    ))
                  ) : (
                    <span className="bg-white/15 text-[#E0E7FF] px-3 py-1 rounded-full text-xs font-semibold">
                      Belum ada jabatan ditetapkan
                    </span>
                  )}
                </div>
              </div>

              {/* Filter Periode (TP & Semester) */}
              <div className="flex flex-col sm:flex-row sm:items-end gap-2.5 shrink-0">
                <div>
                  <label
                    htmlFor="dashboard-filter-tahun"
                    className="block text-[11px] font-semibold text-[#E0E7FF] mb-1"
                  >
                    Tahun Pelajaran
                  </label>
                  <select
                    id="dashboard-filter-tahun"
                    value={filterTahun}
                    onChange={(e) => setFilterTahun(e.target.value)}
                    disabled={isLoading}
                    className="w-full sm:w-auto px-3 py-2 rounded-xl bg-white text-primary text-xs font-bold border border-transparent focus:outline-none focus:ring-2 focus:ring-secondary transition"
                  >
                    {tahunOptions.map((tp) => (
                      <option key={tp} value={tp}>
                        TP {tp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="dashboard-filter-semester"
                    className="block text-[11px] font-semibold text-[#E0E7FF] mb-1"
                  >
                    Semester
                  </label>
                  <select
                    id="dashboard-filter-semester"
                    value={filterSemester}
                    onChange={(e) => setFilterSemester(e.target.value)}
                    disabled={isLoading}
                    className="w-full sm:w-auto px-3 py-2 rounded-xl bg-white text-primary text-xs font-bold border border-transparent focus:outline-none focus:ring-2 focus:ring-secondary transition"
                  >
                    <option value="Ganjil">Semester Ganjil</option>
                    <option value="Genap">Semester Genap</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* BAGIAN UMUM: PRESENSI SAYA HARI INI & PENGUMUMAN SEKOLAH */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Status Presensi Saya Hari Ini */}
            <section className="bg-white p-5 rounded-2xl shadow-sm border border-gray-200 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h3 className="font-bold text-[#1A1818] text-sm flex items-center gap-2">
                    <Clock size={17} className="text-primary shrink-0" aria-hidden="true" />
                    <span>Presensi Saya Hari Ini</span>
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      myPresensi
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {myPresensi ? (
                      <CheckCircle2 size={12} aria-hidden="true" />
                    ) : (
                      <AlertCircle size={12} aria-hidden="true" />
                    )}
                    <span>{myPresensi ? myPresensi.status || 'Tercatat' : 'Belum Presensi'}</span>
                  </span>
                </div>

                {myPresensi ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-surface border border-gray-200">
                      <p className="text-[11px] text-gray-600 font-semibold flex items-center gap-1">
                        <CheckCircle2 size={13} className="text-emerald-700" aria-hidden="true" /> Jam Datang
                      </p>
                      <p className="text-xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                        {myPresensi.waktu_datang ? String(myPresensi.waktu_datang).slice(0, 5) : '-'}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-surface border border-gray-200">
                      <p className="text-[11px] text-gray-600 font-semibold flex items-center gap-1">
                        <Calendar size={13} className="text-primary" aria-hidden="true" /> Jam Pulang
                      </p>
                      <p className="text-xl font-extrabold text-primary mt-1 tabular-nums">
                        {myPresensi.waktu_pulang ? String(myPresensi.waktu_pulang).slice(0, 5) : 'Belum'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900 leading-relaxed">
                    <AlertCircle size={16} className="text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {getSapaanPegawai()} belum tercatat melakukan presensi pegawai hari ini.
                    </span>
                  </div>
                )}
              </div>

              {canAccessRoute(allowedPermissions, '/presensi-guru') && (
                <button
                  type="button"
                  onClick={() => navigate('/presensi-guru')}
                  className="w-full py-2.5 px-3.5 rounded-xl bg-primaryContainer hover:bg-primary text-primary hover:text-white text-xs font-bold transition flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <span>Buka Presensi Pegawai</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </button>
              )}
            </section>

            {/* Pengumuman Sekolah (3 terbaru) */}
            <section className="lg:col-span-2 bg-white p-5 rounded-2xl shadow-sm border border-gray-200 flex flex-col">
              <div className="flex items-center justify-between mb-3 pb-3 border-b border-gray-200">
                <h3 className="font-bold text-[#1A1818] text-sm flex items-center gap-2">
                  <Megaphone size={17} className="text-primary shrink-0" aria-hidden="true" />
                  <span>Pengumuman Sekolah Terbaru</span>
                </h3>
                {canAccessRoute(allowedPermissions, '/cms-pengumuman') && (
                  <button
                    type="button"
                    onClick={() => navigate('/cms-pengumuman')}
                    className="text-xs font-bold text-primary hover:underline inline-flex items-center gap-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded"
                  >
                    <span>Kelola</span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </button>
                )}
              </div>

              {pengumuman.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 rounded-xl bg-surface">
                  <Megaphone size={24} className="text-gray-400 mb-2" aria-hidden="true" />
                  <p className="text-xs font-bold text-gray-700">Belum ada pengumuman aktif</p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    Pengumuman sekolah terbaru untuk guru dan pegawai akan tampil di sini.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {pengumuman.map((item) => (
                    <li key={item.id} className="py-3 first:pt-1 last:pb-0">
                      <div className="flex justify-between items-start gap-3">
                        <h4 className="font-bold text-primary text-sm leading-snug">{item.judul}</h4>
                        <span className="text-[11px] font-bold text-primary bg-primaryContainer px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0">
                          {formatDate(item.created_at)}
                        </span>
                      </div>
                      <p className="text-xs text-gray-600 mt-1.5 line-clamp-2 whitespace-pre-line leading-relaxed">
                        {item.isi}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* TUMPUKAN WIDGET PER JABATAN */}
          {orderedRoles.length > 0 ? (
            <RoleDashboardSections
              orderedRoles={orderedRoles}
              rolesData={bundle?.rolesData || {}}
              classBreakdown={bundle?.classBreakdown || []}
              totalSiswaSummary={bundle?.totalSiswaSummary}
              allowedPermissions={allowedPermissions}
              tahunAjaran={filterTahun}
              semester={filterSemester}
              onNavigate={(route) => navigate(route)}
              highlightedRoleId={highlightedRoleId}
              expandTarget={expandTarget}
            />
          ) : (
            <section className="bg-white p-10 rounded-2xl border border-gray-200 shadow-sm text-center">
              <div className="inline-flex bg-primaryContainer p-4 rounded-2xl text-primary mb-3">
                <Briefcase size={28} aria-hidden="true" />
              </div>
              <h3 className="text-base font-bold text-[#1A1818]">Jabatan Belum Ditetapkan</h3>
              <p className="text-xs text-gray-600 max-w-md mx-auto mt-1 leading-relaxed">
                Hubungi Operator Sekolah untuk menetapkan jabatan {getSapaanPegawai()} di menu Data
                Jabatan agar ringkasan dashboard muncul sesuai tugas {getSapaanPegawai()}.
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
