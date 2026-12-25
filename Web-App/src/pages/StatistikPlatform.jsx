import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  Smartphone,
  Monitor,
  Laptop,
  TabletSmartphone,
  BarChart3,
  RefreshCw,
  Search,
  RotateCcw,
  Users,
  AlertCircle,
  CheckCircle2,
  Globe,
} from 'lucide-react';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

const MAIN_PLATFORMS = [
  {
    id: 'android_app',
    label: 'Aplikasi Android',
    short: 'Android App',
    desc: 'Aplikasi native Android (APK)',
    icon: Smartphone,
    barColor: 'bg-emerald-600',
  },
  {
    id: 'pwa_windows',
    label: 'PWA Windows',
    short: 'Windows',
    desc: 'Web / PWA pada PC & Laptop Windows',
    icon: Monitor,
    barColor: 'bg-primary',
  },
  {
    id: 'pwa_chromebook',
    label: 'PWA Chromebook',
    short: 'Chromebook',
    desc: 'Web / PWA pada perangkat ChromeOS',
    icon: Laptop,
    barColor: 'bg-sky-600',
  },
  {
    id: 'pwa_iphone',
    label: 'PWA iPhone',
    short: 'iPhone / iOS',
    desc: 'Web / PWA pada iPhone & iPad (iOS)',
    icon: TabletSmartphone,
    barColor: 'bg-violet-600',
  },
];

function formatWaktuSingkat(isoStr) {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getPlatformMeta(platformId) {
  const found = MAIN_PLATFORMS.find((p) => p.id === platformId);
  if (found) return found;
  return {
    id: platformId || 'web_lainnya',
    label: 'Web / OS Lainnya',
    short: 'Lainnya',
    desc: 'Perangkat selain 4 platform utama',
    icon: Globe,
    barColor: 'bg-gray-500',
  };
}

export default function StatistikPlatform() {
  const stickyHeaderRef = useStickyPageHeader();

  const [sessions, setSessions] = useState([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);

  const [filterPlatform, setFilterPlatform] = useState('Semua');
  const [filterRole, setFilterRole] = useState('Semua');
  const [filterMode, setFilterMode] = useState('Semua'); // 'Semua' | 'installed' | 'browser'
  const [filterRentang, setFilterRentang] = useState('semua'); // 'semua' | '7hari' | '30hari'
  const [searchQuery, setSearchQuery] = useState('');

  const fetchData = async (soft = false) => {
    if (soft) setIsRefreshing(true);
    else setIsInitialLoading(true);
    try {
      const { data, error } = await supabase
        .from('app_platform_sessions')
        .select('*')
        .order('last_seen_at', { ascending: false });

      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('schema cache')) {
          setTableMissing(true);
          setSessions([]);
          return;
        }
        throw error;
      }

      setTableMissing(false);
      setSessions(data || []);
    } catch (err) {
      console.error('Gagal memuat statistik platform:', err);
    } finally {
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, []);

  // Filter berdasarkan rentang waktu terlebih dahulu untuk KPI & Grafik
  const scopedByTime = useMemo(() => {
    if (filterRentang === 'semua') return sessions;
    const days = filterRentang === '7hari' ? 7 : 30;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return sessions.filter((s) => {
      const t = new Date(s.last_seen_at || s.created_at || 0).getTime();
      return !Number.isNaN(t) && t >= cutoff;
    });
  }, [sessions, filterRentang]);

  const platformStats = useMemo(() => {
    const counts = {};
    MAIN_PLATFORMS.forEach((p) => {
      counts[p.id] = { total: 0, guru: 0, siswa: 0, pwaInstalled: 0 };
    });
    counts.web_lainnya = { total: 0, guru: 0, siswa: 0, pwaInstalled: 0 };

    const uniqueUsers = new Set();
    let totalGuru = 0;
    let totalSiswa = 0;
    const seenGuru = new Set();
    const seenSiswa = new Set();

    scopedByTime.forEach((row) => {
      const key = counts[row.platform] ? row.platform : 'web_lainnya';
      counts[key].total += 1;
      if (row.user_role === 'guru') {
        counts[key].guru += 1;
        seenGuru.add(String(row.user_id));
      } else {
        counts[key].siswa += 1;
        seenSiswa.add(String(row.user_id));
      }
      if (row.is_pwa || row.platform === 'android_app') {
        counts[key].pwaInstalled += 1;
      }
      uniqueUsers.add(`${row.user_role}:${row.user_id}`);
    });

    totalGuru = seenGuru.size;
    totalSiswa = seenSiswa.size;

    const totalMainSessions = MAIN_PLATFORMS.reduce((sum, p) => sum + counts[p.id].total, 0);
    const totalAllSessions = scopedByTime.length;

    return {
      counts,
      totalUniqueUsers: uniqueUsers.size,
      totalGuru,
      totalSiswa,
      totalMainSessions,
      totalAllSessions,
    };
  }, [scopedByTime]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedByTime.filter((row) => {
      if (filterPlatform !== 'Semua' && row.platform !== filterPlatform) return false;
      if (filterRole !== 'Semua' && row.user_role !== filterRole) return false;
      if (filterMode === 'installed' && !(row.platform === 'android_app' || row.is_pwa)) return false;
      if (filterMode === 'browser' && (row.platform === 'android_app' || row.is_pwa)) return false;
      if (q) {
        const hay = `${row.user_name || ''} ${row.user_info || ''} ${row.platform || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedByTime, filterPlatform, filterRole, filterMode, searchQuery]);

  const hasFilter =
    filterPlatform !== 'Semua' ||
    filterRole !== 'Semua' ||
    filterMode !== 'Semua' ||
    filterRentang !== 'semua' ||
    searchQuery.trim() !== '';

  const handleReset = () => {
    setFilterPlatform('Semua');
    setFilterRole('Semua');
    setFilterMode('Semua');
    setFilterRentang('semua');
    setSearchQuery('');
  };

  return (
    <div className="min-h-screen pb-12">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <BarChart3 size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Statistik Pengguna Platform
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                Pemantauan pengguna Aplikasi Android, PWA Windows, PWA Chromebook, dan PWA iPhone
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchData(true)}
              disabled={isRefreshing || isInitialLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>
          </div>
        </div>
      </header>

      {/* Peringatan jika tabel belum dijalankan */}
      {tableMissing && (
        <div className="mb-5 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3">
          <AlertCircle size={18} className="text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 leading-relaxed">
            <p className="font-bold">Tabel `app_platform_sessions` belum tersedia di Supabase.</p>
            <p className="mt-0.5">
              Silakan jalankan script{' '}
              <code className="px-1.5 py-0.5 bg-amber-100 rounded font-mono">
                Backend/setup_app_platform_sessions.sql
              </code>{' '}
              di Supabase SQL Editor agar sistem mulai merekam jumlah pengguna Android, PWA Windows, PWA Chromebook, dan PWA iPhone secara otomatis.
            </p>
          </div>
        </div>
      )}

      {/* 4 Kartu KPI Utama — 4 Platform Diminta (Seragam Putih, Standar SMP IT HM 4C) */}
      {isInitialLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-32 rounded-2xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          {MAIN_PLATFORMS.map((p) => {
            const Icon = p.icon;
            const stat = platformStats.counts[p.id];
            const pct =
              platformStats.totalAllSessions > 0
                ? Math.round((stat.total / platformStats.totalAllSessions) * 100)
                : 0;
            const isSelected = filterPlatform === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setFilterPlatform(isSelected ? 'Semua' : p.id)}
                className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition cursor-pointer ${
                  isSelected
                    ? 'border-primary ring-2 ring-primary/20'
                    : 'border-gray-200 hover:border-primary/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                    {p.label}
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Icon size={16} />
                  </div>
                </div>
                <div className="flex items-baseline gap-2 mt-2">
                  <span className="text-2xl font-extrabold text-primary tabular-nums">
                    {stat.total}
                  </span>
                  <span className="text-xs font-bold text-gray-500 tabular-nums">({pct}%)</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Guru: <strong className="text-gray-700">{stat.guru}</strong> • Siswa:{' '}
                  <strong className="text-gray-700">{stat.siswa}</strong>
                </p>
                {p.id !== 'android_app' && (
                  <p className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                    Terinstall PWA: {stat.pwaInstalled}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Distribusi Visual & Ringkasan Total Pengguna */}
      {!isInitialLoading && (
        <div className="bg-white rounded-2xl border border-gray-200 p-5 mb-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-primary">Distribusi Pengguna per Platform</h3>
              <p className="text-xs text-gray-500">
                Total pengguna unik tercatat: <strong className="text-gray-900">{platformStats.totalUniqueUsers}</strong>{' '}
                (Guru: <strong>{platformStats.totalGuru}</strong>, Siswa: <strong>{platformStats.totalSiswa}</strong>)
                {platformStats.counts.web_lainnya.total > 0 && (
                  <> • OS/Browser lain: <strong>{platformStats.counts.web_lainnya.total}</strong></>
                )}
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl p-1">
              {[
                { id: 'semua', label: 'Semua Waktu' },
                { id: '30hari', label: '30 Hari' },
                { id: '7hari', label: '7 Hari' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilterRentang(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    filterRentang === opt.id
                      ? 'bg-primary text-white shadow-xs'
                      : 'text-gray-600 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {MAIN_PLATFORMS.map((p) => {
              const stat = platformStats.counts[p.id];
              const pct =
                platformStats.totalAllSessions > 0
                  ? Math.round((stat.total / platformStats.totalAllSessions) * 100)
                  : 0;
              return (
                <div key={p.id}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-bold text-gray-800">{p.label}</span>
                    <span className="font-bold text-gray-600 tabular-nums">
                      {stat.total} pengguna ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${p.barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Panel Filter Daftar Pengguna */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 mb-5 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Platform
            </label>
            <select
              value={filterPlatform}
              onChange={(e) => setFilterPlatform(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
            >
              <option value="Semua">Semua Platform</option>
              {MAIN_PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
              <option value="web_lainnya">Web / OS Lainnya</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Peran Pengguna
            </label>
            <select
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
            >
              <option value="Semua">Semua (Guru &amp; Siswa)</option>
              <option value="guru">Guru / Pegawai</option>
              <option value="siswa">Siswa</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Mode Akses
            </label>
            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
            >
              <option value="Semua">Semua Mode</option>
              <option value="installed">Aplikasi / PWA Terinstall</option>
              <option value="browser">Browser Web Biasa</option>
            </select>
          </div>
          <div className="lg:col-span-2 flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                Cari Nama / Kelas / Jabatan
              </label>
              <div className="relative flex items-center">
                <Search size={14} className="absolute left-3 text-gray-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama pengguna..."
                  className="w-full pl-9 pr-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>
            {hasFilter && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 text-xs font-bold transition cursor-pointer shrink-0"
              >
                <RotateCcw size={14} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabel Daftar Pengguna per Platform */}
      {isInitialLoading ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3 shadow-sm">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-11 rounded-xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-12 text-center shadow-sm">
          <Users className="w-11 h-11 text-gray-300 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-gray-800">Belum Ada Data Pengguna Tercatat</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">
            Data akan masuk secara otomatis setiap kali guru atau siswa membuka aplikasi Android maupun Web/PWA.
          </p>
        </div>
      ) : (
        <div
          className={`bg-white rounded-2xl border border-gray-200 shadow-sm overflow-clip transition-opacity ${
            isRefreshing ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky-page-thead bg-primary text-white">
              <tr>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-12">
                  No
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40">
                  Nama Pengguna
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-24">
                  Peran
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-44">
                  Platform
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-36">
                  Mode Akses
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-44">
                  Terakhir Aktif
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredRows.map((row, idx) => {
                const pMeta = getPlatformMeta(row.platform);
                const isNative = row.platform === 'android_app';
                return (
                  <tr
                    key={row.id}
                    className={`${idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'} hover:bg-primaryContainer/35 transition`}
                  >
                    <td className="py-3 px-3 text-center font-bold text-gray-500 border-b border-gray-100 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3 border-b border-gray-100">
                      <p className="font-bold text-gray-900">{row.user_name || `ID #${row.user_id}`}</p>
                      {row.user_info && (
                        <p className="text-[11px] text-gray-500 mt-0.5">{row.user_info}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center border-b border-gray-100">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                          row.user_role === 'guru'
                            ? 'bg-primaryContainer text-primary'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {row.user_role === 'guru' ? 'Guru' : 'Siswa'}
                      </span>
                    </td>
                    <td className="py-3 px-3 border-b border-gray-100 font-bold text-gray-800">
                      {pMeta.label}
                    </td>
                    <td className="py-3 px-3 text-center border-b border-gray-100">
                      {isNative ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[11px]">
                          <CheckCircle2 size={12} /> Native APK
                        </span>
                      ) : row.is_pwa ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primaryContainer text-primary font-bold text-[11px]">
                          <CheckCircle2 size={12} /> PWA Terinstall
                        </span>
                      ) : (
                        <span className="inline-flex px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-600 font-bold text-[11px]">
                          Browser Web
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 border-b border-gray-100 text-gray-600 whitespace-nowrap">
                      {formatWaktuSingkat(row.last_seen_at)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
