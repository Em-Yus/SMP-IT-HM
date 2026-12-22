import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  CalendarDays,
  Clock,
  MapPin,
  User,
  RefreshCw,
  Printer,
  LayoutGrid,
  Table2,
  Coffee,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { getOperationalDayName } from '../utils/dateUtils';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

const HARI_LIST = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const HARI_URUTAN = {
  Senin: 1,
  Selasa: 2,
  Rabu: 3,
  Kamis: 4,
  Jumat: 5,
  Sabtu: 6,
  Minggu: 7,
};
const ALL_TABS = [...HARI_LIST, 'Semua Hari'];

const parseMinutes = (str) => {
  if (!str) return null;
  const [h, m] = str.split(':').map((n) => parseInt(n, 10));
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};

const getTimeRange = (item) => {
  if (item?.master_jam?.waktu_mulai) {
    return [
      parseMinutes(item.master_jam.waktu_mulai),
      parseMinutes(item.master_jam.waktu_selesai),
    ];
  }
  if (item?.waktu) {
    const [start, end] = item.waktu.split('-').map((s) => s.trim());
    return [parseMinutes(start), parseMinutes(end)];
  }
  return [null, null];
};

const getSortMinutes = (item) => {
  const [start] = getTimeRange(item);
  return start ?? (item?.master_jam?.urutan || parseInt(item?.jam_ke, 10) || 999) * 60;
};

const isSlotOngoing = (item, todayName, nowMinutes) => {
  if (item.hari !== todayName) return false;
  const [start, end] = getTimeRange(item);
  return start !== null && end !== null && nowMinutes >= start && nowMinutes < end;
};

function JadwalSiswaSkeleton() {
  return (
    <div className="space-y-[26px] animate-pulse" role="status" aria-live="polite">
      <span className="sr-only">Memuat jadwal pelajaran...</span>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
        {[1, 2, 3].map((k) => (
          <div key={k} className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] space-y-[10px]">
            <div className="h-[10px] w-24 bg-gray-200 rounded-[6px]" />
            <div className="h-[26px] w-20 bg-gray-200 rounded-[10px]" />
            <div className="h-[13px] w-36 bg-gray-200 rounded-[6px]" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[26px]">
        <div className="bg-white rounded-[16px] border border-gray-200 overflow-hidden">
          <div className="h-[54px] bg-gray-200" />
          <div className="divide-y divide-gray-100">
            {[1, 2, 3, 4].map((r) => (
              <div key={r} className="px-[26px] py-[16px] flex items-center gap-[16px]">
                <div className="w-[54px] h-[54px] rounded-[10px] bg-gray-200 shrink-0" />
                <div className="flex-1 space-y-[10px]">
                  <div className="h-[16px] w-3/4 bg-gray-200 rounded-[6px]" />
                  <div className="h-[13px] w-1/2 bg-gray-200 rounded-[6px]" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-[16px] border border-gray-200 p-[26px] space-y-[16px]">
          <div className="h-[16px] w-40 bg-gray-200 rounded-[6px]" />
          <div className="h-[13px] w-full bg-gray-200 rounded-[6px]" />
          <div className="h-[13px] w-5/6 bg-gray-200 rounded-[6px]" />
          <div className="h-[13px] w-2/3 bg-gray-200 rounded-[6px]" />
        </div>
      </div>
    </div>
  );
}

export default function JadwalPelajaranSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const tabRefs = useRef({});

  const [jadwal, setJadwal] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [userKelas, setUserKelas] = useState('');
  const [kelasData, setKelasData] = useState(null);

  const hariIniOperasional = getOperationalDayName() === 'Minggu' ? 'Senin' : getOperationalDayName();
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  // Fokus awal ke hari operasional aktif (lebih fokus & langsung berguna untuk siswa)
  const [activeHari, setActiveHari] = useState(hariIniOperasional);
  const [viewMode, setViewMode] = useState('cards');

  useEffect(() => {
    const timer = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const fetchJadwal = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const storedUser = localStorage.getItem('user_siswa');
      if (!storedUser) throw new Error('Sesi tidak ditemukan. Silakan masuk kembali.');

      const userData = JSON.parse(storedUser);
      setUserKelas(userData.kelas || 'Belum ada kelas');
      if (!userData.kelas) {
        setJadwal([]);
        return;
      }

      const { data: dataKelasRes, error: errKelas } = await supabase
        .from('data_kelas')
        .select('id, nama_kelas, ruang_id, data_ruang(nama_ruang)')
        .eq('nama_kelas', userData.kelas)
        .maybeSingle();
      if (errKelas) throw errKelas;

      if (!dataKelasRes) {
        setJadwal([]);
        return;
      }

      setKelasData(dataKelasRes);
      const { data: jadwalRes, error: errJadwal } = await supabase
        .from('jadwal_pelajaran')
        .select(
          '*, data_kelas(nama_kelas, data_ruang(nama_ruang)), data_mapel(nama_mapel), data_guru(nama), master_jam(urutan, waktu_mulai, waktu_selesai)'
        )
        .or(`kelas_id.eq.${dataKelasRes.id},is_istirahat.eq.true`);
      if (errJadwal) throw errJadwal;

      const filteredJadwal = (jadwalRes || [])
        .filter((j) => j.kelas_id === dataKelasRes.id || (j.is_istirahat && !j.kelas_id))
        .map((j) => ({
          ...j,
          waktuDisplay: j.master_jam?.waktu_mulai
            ? `${j.master_jam.waktu_mulai.substring(0, 5)} - ${
                j.master_jam.waktu_selesai?.substring(0, 5) || ''
              }`
            : j.waktu || '-',
        }))
        .sort((a, b) => {
          const hariDiff = (HARI_URUTAN[a.hari] || 99) - (HARI_URUTAN[b.hari] || 99);
          if (hariDiff !== 0) return hariDiff;
          const timeDiff = getSortMinutes(a) - getSortMinutes(b);
          if (timeDiff !== 0) return timeDiff;
          return (a.master_jam?.urutan || 999) - (b.master_jam?.urutan || 999);
        });

      setJadwal(filteredJadwal);
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || 'Terjadi kesalahan saat memuat jadwal pelajaran.');
    } finally {
      setIsLoading(false);
      setHasLoadedOnce(true);
    }
  };

  useEffect(() => {
    fetchJadwal();
  }, []);

  const groupedJadwal = useMemo(() => {
    return jadwal.reduce((acc, curr) => {
      if (!acc[curr.hari]) acc[curr.hari] = [];
      acc[curr.hari].push(curr);
      return acc;
    }, {});
  }, [jadwal]);

  const visibleDays =
    activeHari === 'Semua Hari'
      ? HARI_LIST.filter((h) => groupedJadwal[h]?.length > 0)
      : groupedJadwal[activeHari]?.length > 0
        ? [activeHari]
        : [];

  const visibleFlatList =
    activeHari === 'Semua Hari' ? jadwal : jadwal.filter((j) => j.hari === activeHari);

  const kbmAll = jadwal.filter((j) => !j.is_istirahat);
  const stats = {
    sesiHariIni: kbmAll.filter((j) => j.hari === hariIniOperasional).length,
    totalMingguan: kbmAll.length,
    totalMapel: new Set(kbmAll.map((j) => j.mapel_id).filter(Boolean)).size,
  };

  const handleSelectTab = (hari) => {
    setActiveHari(hari);
    tabRefs.current[hari]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const handleTabKeyDown = (e, idx) => {
    const keyMap = {
      ArrowRight: (idx + 1) % ALL_TABS.length,
      ArrowLeft: (idx - 1 + ALL_TABS.length) % ALL_TABS.length,
      Home: 0,
      End: ALL_TABS.length - 1,
    };
    const nextIdx = keyMap[e.key];
    if (nextIdx === undefined) return;
    e.preventDefault();
    const nextKey = ALL_TABS[nextIdx];
    handleSelectTab(nextKey);
    tabRefs.current[nextKey]?.focus();
  };

  const isInitialLoading = isLoading && !hasLoadedOnce;
  const isRefreshing = isLoading && hasLoadedOnce;
  const namaRuang = kelasData?.data_ruang?.nama_ruang || 'Belum ditentukan';

  const renderDayCard = (hari) => {
    const items = groupedJadwal[hari] || [];
    const isToday = hari === hariIniOperasional;
    const kbmCount = items.filter((j) => !j.is_istirahat).length;

    return (
      <section
        key={hari}
        className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip flex flex-col print:break-inside-avoid"
      >
        <div className="bg-primary px-[16px] sm:px-[26px] py-[16px] flex items-center justify-between gap-[10px] shrink-0">
          <div className="flex items-center gap-[10px] min-w-0">
            <h3 className="text-[20px] leading-[26px] tracking-[-0.01em] font-semibold text-white truncate">
              Hari {hari}
            </h3>
            {isToday && (
              <span className="px-[10px] py-[4px] rounded-full text-[10px] leading-[16px] tracking-[0.04em] uppercase font-bold bg-secondary text-primary shrink-0">
                Hari Ini
              </span>
            )}
          </div>
          <span className="px-[10px] py-[4px] rounded-full text-[13px] font-semibold bg-white/15 text-white tabular-nums shrink-0">
            {kbmCount} Jam
          </span>
        </div>

        <ul className="divide-y divide-gray-100 flex-1">
          {items.map((item, idx) => {
            const isOngoing =
              !item.is_istirahat && isSlotOngoing(item, hariIniOperasional, nowMinutes);
            return (
              <li
                key={item.id || idx}
                className={`px-[16px] sm:px-[26px] py-[16px] flex items-start gap-[16px] transition ${
                  item.is_istirahat
                    ? 'bg-amber-50/70'
                    : isOngoing
                      ? 'bg-primaryContainer/40'
                      : 'bg-white hover:bg-surface/60'
                }`}
              >
                <div
                  className={`shrink-0 w-[54px] h-[54px] rounded-[10px] flex flex-col items-center justify-center tabular-nums ${
                    item.is_istirahat
                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                      : isOngoing
                        ? 'bg-primary text-white'
                        : 'bg-primaryContainer text-primary'
                  }`}
                >
                  {item.is_istirahat ? (
                    <Coffee size={18} aria-hidden="true" />
                  ) : (
                    <>
                      <span className="text-[10px] leading-[12px] uppercase tracking-[0.04em] font-semibold opacity-80">
                        Jam
                      </span>
                      <span className="text-[16px] leading-[20px] font-bold mt-[2px]">
                        {item.jam_ke}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  {item.is_istirahat ? (
                    <div className="py-[4px]">
                      <p className="text-[16px] leading-[26px] font-semibold text-amber-800">
                        Istirahat
                      </p>
                      <p className="text-[13px] leading-[21px] text-amber-800/80 font-medium inline-flex items-center gap-[6px] tabular-nums">
                        <Clock size={13} aria-hidden="true" />
                        <span>{item.waktuDisplay}</span>
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-[6px]">
                      <div className="flex flex-wrap items-center gap-[10px]">
                        <h4 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                          {item.data_mapel?.nama_mapel || 'Mapel tidak diketahui'}
                        </h4>
                        {isOngoing && (
                          <span className="px-[10px] py-[2px] rounded-full text-[10px] leading-[16px] tracking-[0.04em] uppercase font-bold bg-secondary text-primary">
                            Berlangsung
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[6px] text-[13px] leading-[21px] text-gray-600">
                        <span className="inline-flex items-center gap-[6px] tabular-nums">
                          <Clock size={13} aria-hidden="true" className="text-gray-400 shrink-0" />
                          <span>{item.waktuDisplay}</span>
                        </span>
                        <span className="inline-flex items-center gap-[6px] min-w-0">
                          <User size={13} aria-hidden="true" className="text-gray-400 shrink-0" />
                          <span className="truncate">
                            {item.data_guru?.nama || 'Guru belum ditentukan'}
                          </span>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  return (
    <div>
      {/* STICKY PAGE HEADER (Standar SKILL.md 4B + Action Hierarchy Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-[16px] mb-[26px] print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[16px] min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <CalendarDays size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] tracking-[-0.015em] font-bold text-primary truncate">
                Jadwal Pelajaran
              </h2>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-[2px] truncate">
                Kelas <span className="font-semibold text-primary">{userKelas || '-'}</span> • Ruang{' '}
                {namaRuang}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-[10px] self-end sm:self-auto">
            <button
              type="button"
              onClick={fetchJadwal}
              disabled={isLoading}
              aria-busy={isLoading}
              className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-primary text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>{isRefreshing ? 'Memperbarui...' : 'Muat Ulang'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            >
              <Printer size={15} aria-hidden="true" />
              <span>Cetak Jadwal</span>
            </button>
          </div>
        </div>
      </header>

      <div className="space-y-[26px] pb-[42px]">
        {errorMsg && (
          <div
            role="alert"
            className="p-[16px] rounded-[16px] bg-red-50 border border-red-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-[16px] print:hidden"
          >
            <div className="flex items-start gap-[10px] text-red-800 text-[13px] leading-[21px]">
              <AlertCircle size={18} className="text-red-700 shrink-0 mt-[2px]" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={fetchJadwal}
              className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-red-700 hover:bg-red-800 text-white text-[13px] font-semibold transition shrink-0"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Coba Lagi</span>
            </button>
          </div>
        )}

        {isInitialLoading ? (
          <JadwalSiswaSkeleton />
        ) : (
          <>
            {/* RINGKASAN KPI PUTIH BERSIH (Skala Golden Ratio: 10px -> 26px -> 13px) */}
            <section
              aria-label="Ringkasan jadwal pelajaran"
              className="grid grid-cols-1 sm:grid-cols-3 gap-[16px] print:hidden"
            >
              <div className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] shadow-sm">
                <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600">
                  Kelas &amp; Ruang
                </p>
                <p className="text-[26px] leading-[34px] tracking-[-0.015em] font-bold text-primary mt-[6px]">
                  {userKelas || '-'}
                </p>
                <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px] flex items-center gap-[6px]">
                  <MapPin size={13} aria-hidden="true" className="text-gray-400 shrink-0" />
                  <span className="truncate">{namaRuang}</span>
                </p>
              </div>

              <div className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] shadow-sm">
                <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600">
                  Jadwal {hariIniOperasional} (Hari Ini)
                </p>
                <p className="text-[26px] leading-[34px] tracking-[-0.015em] font-bold text-[#1A1818] tabular-nums mt-[6px]">
                  {stats.sesiHariIni}{' '}
                  <span className="text-[13px] font-semibold text-gray-500">Jam</span>
                </p>
                <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px]">
                  Sesi KBM aktif hari operasional
                </p>
              </div>

              <div className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] shadow-sm">
                <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600">
                  Total Mingguan
                </p>
                <p className="text-[26px] leading-[34px] tracking-[-0.015em] font-bold text-[#1A1818] tabular-nums mt-[6px]">
                  {stats.totalMingguan}{' '}
                  <span className="text-[13px] font-semibold text-gray-500">Jam</span>
                </p>
                <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px]">
                  {stats.totalMapel} mata pelajaran per minggu
                </p>
              </div>
            </section>

            {/* KARTU KONTROL TAB HARI & MODE TAMPILAN */}
            <section
              aria-label="Navigasi hari dan mode tampilan"
              className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip print:hidden"
            >
              <div className="px-[16px] sm:px-[26px] py-[12px] border-b border-gray-100 flex flex-wrap items-center justify-between gap-[10px]">
                <p className="text-[13px] leading-[21px] font-medium text-gray-600">
                  Pilih hari untuk melihat jadwal harian atau tampilkan seluruh minggu.
                </p>
                <div
                  role="group"
                  aria-label="Mode tampilan jadwal"
                  className="inline-flex items-center bg-surface p-[4px] rounded-[10px] border border-gray-200"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    aria-pressed={viewMode === 'cards'}
                    className={`inline-flex items-center gap-[6px] min-h-[34px] px-[12px] py-[6px] rounded-[6px] text-[13px] font-semibold transition ${
                      viewMode === 'cards'
                        ? 'bg-primary text-white shadow-xs'
                        : 'text-gray-600 hover:text-primary'
                    }`}
                  >
                    <LayoutGrid size={14} aria-hidden="true" />
                    <span>Timeline</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    aria-pressed={viewMode === 'table'}
                    className={`inline-flex items-center gap-[6px] min-h-[34px] px-[12px] py-[6px] rounded-[6px] text-[13px] font-semibold transition ${
                      viewMode === 'table'
                        ? 'bg-primary text-white shadow-xs'
                        : 'text-gray-600 hover:text-primary'
                    }`}
                  >
                    <Table2 size={14} aria-hidden="true" />
                    <span>Tabel</span>
                  </button>
                </div>
              </div>

              <div
                role="tablist"
                aria-label="Pilih hari jadwal pelajaran"
                className="flex items-center gap-[6px] px-[16px] sm:px-[26px] pt-[10px] overflow-x-auto scrollbar-custom scroll-smooth"
                style={{ scrollSnapType: 'inline proximity' }}
              >
                {ALL_TABS.map((hari, idx) => {
                  const selected = activeHari === hari;
                  const isToday = hari === hariIniOperasional;
                  const count =
                    hari === 'Semua Hari'
                      ? stats.totalMingguan
                      : (groupedJadwal[hari] || []).filter((j) => !j.is_istirahat).length;

                  return (
                    <button
                      key={hari}
                      ref={(el) => {
                        tabRefs.current[hari] = el;
                      }}
                      type="button"
                      role="tab"
                      id={`tab-siswa-${hari}`}
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => handleSelectTab(hari)}
                      onKeyDown={(e) => handleTabKeyDown(e, idx)}
                      style={{ scrollSnapAlign: 'start' }}
                      className={`design-tab-btn flex-none inline-flex items-center gap-[8px] min-h-[42px] px-[16px] py-[10px] text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-t-[10px] ${
                        selected
                          ? 'text-primary bg-primaryContainer/50'
                          : 'text-gray-600 hover:text-primary hover:bg-surface'
                      }`}
                    >
                      <span>{hari}</span>
                      {isToday && (
                        <span className="px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-secondary text-primary">
                          Hari Ini
                        </span>
                      )}
                      <span
                        className={`px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold tabular-nums ${
                          selected ? 'bg-primary text-white' : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* HEADER CETAK KHUSUS PRINT */}
            <div className="hidden print:block pb-[10px] border-b-2 border-gray-800">
              <h1 className="text-[20px] font-bold text-black">
                Jadwal Pelajaran Kelas {userKelas} — SMP IT Hidayatul Mubtadi-ien
              </h1>
              <p className="text-[13px] text-gray-700 mt-[4px]">
                Ruang: {namaRuang} • Tampilan: {activeHari}
              </p>
            </div>

            {/* KONTEN JADWAL */}
            <div
              role="tabpanel"
              aria-labelledby={`tab-siswa-${activeHari}`}
              aria-busy={isRefreshing}
              className={`transition-opacity duration-200 ${
                isRefreshing ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              {visibleFlatList.length === 0 ? (
                <section className="bg-white rounded-[16px] border border-gray-200 px-[26px] py-[42px] text-center shadow-sm">
                  <div className="w-[54px] h-[54px] bg-surface text-gray-400 rounded-[16px] flex items-center justify-center mx-auto mb-[16px] border border-gray-200">
                    <CalendarDays size={26} aria-hidden="true" />
                  </div>
                  <h3 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                    Belum Ada Jadwal
                  </h3>
                  <p className="text-[13px] leading-[21px] text-gray-600 mt-[6px]">
                    Jadwal pelajaran untuk kelas {userKelas || '-'}
                    {activeHari !== 'Semua Hari' ? ` pada hari ${activeHari}` : ''} belum tersedia.
                  </p>
                  {activeHari !== 'Semua Hari' && (
                    <button
                      type="button"
                      onClick={() => handleSelectTab('Semua Hari')}
                      className="mt-[16px] inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-primary hover:bg-primary/90 text-white text-[13px] font-semibold transition"
                    >
                      <span>Lihat Semua Hari</span>
                    </button>
                  )}
                </section>
              ) : viewMode === 'cards' ? (
                activeHari !== 'Semua Hari' ? (
                  /* PROPORSI GOLDEN RATIO 61.8% : 38.2% (1.618fr : 1fr) UNTUK FOKUS HARIAN */
                  <div className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[26px] items-start">
                    <div className="min-w-0">{visibleDays.map(renderDayCard)}</div>

                    <aside className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip print:hidden">
                      <div className="px-[26px] py-[16px] bg-surface border-b border-gray-200">
                        <h3 className="text-[16px] leading-[26px] font-semibold text-primary">
                          Beban Belajar Mingguan
                        </h3>
                        <p className="text-[13px] leading-[21px] text-gray-600">
                          Klik hari untuk langsung membuka jadwalnya.
                        </p>
                      </div>
                      <ul className="divide-y divide-gray-100">
                        {HARI_LIST.map((h) => {
                          const count = (groupedJadwal[h] || []).filter((j) => !j.is_istirahat).length;
                          const isSelected = activeHari === h;
                          const isToday = h === hariIniOperasional;
                          return (
                            <li key={h}>
                              <button
                                type="button"
                                onClick={() => handleSelectTab(h)}
                                className={`w-full px-[26px] py-[12px] flex items-center justify-between gap-[10px] text-left transition ${
                                  isSelected
                                    ? 'bg-primaryContainer/50 text-primary'
                                    : 'hover:bg-surface text-[#1A1818]'
                                }`}
                              >
                                <div className="flex items-center gap-[8px]">
                                  <span className="text-[13px] font-semibold">{h}</span>
                                  {isToday && (
                                    <span className="px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-secondary text-primary">
                                      Hari Ini
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`px-[10px] py-[2px] rounded-full text-[13px] font-semibold tabular-nums ${
                                    isSelected
                                      ? 'bg-primary text-white'
                                      : 'bg-gray-100 text-gray-700'
                                  }`}
                                >
                                  {count} Jam
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </aside>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-[26px] items-start">
                    {visibleDays.map(renderDayCard)}
                  </div>
                )
              ) : (
                /* TABEL DATA STANDAR SKILL.md 4G */
                <section className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip">
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby="jadwal-siswa-table-caption"
                    className="overflow-x-auto lg:overflow-visible print:overflow-visible scrollbar-custom focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    <table className="w-full text-left border-separate border-spacing-0 whitespace-nowrap">
                      <caption id="jadwal-siswa-table-caption" className="sr-only">
                        Tabel jadwal pelajaran kelas {userKelas} ({activeHari})
                      </caption>
                      <thead className="sticky-page-thead bg-primary text-white">
                        <tr>
                          <th
                            scope="col"
                            className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40 w-12"
                          >
                            No
                          </th>
                          <th
                            scope="col"
                            className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                          >
                            Hari
                          </th>
                          <th
                            scope="col"
                            className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                          >
                            Jam Ke
                          </th>
                          <th
                            scope="col"
                            className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                          >
                            Waktu
                          </th>
                          <th
                            scope="col"
                            className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                          >
                            Mata Pelajaran
                          </th>
                          <th
                            scope="col"
                            className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                          >
                            Guru Pengampu
                          </th>
                        </tr>
                      </thead>
                      <tbody className="text-[13px] leading-[21px]">
                        {visibleFlatList.map((item, idx) => {
                          const isOngoing =
                            !item.is_istirahat &&
                            isSlotOngoing(item, hariIniOperasional, nowMinutes);
                          return (
                            <tr
                              key={item.id || idx}
                              className={`transition ${
                                item.is_istirahat
                                  ? 'bg-amber-50/70'
                                  : isOngoing
                                    ? 'bg-primaryContainer/40'
                                    : idx % 2 === 1
                                      ? 'bg-slate-50/60 hover:bg-primaryContainer/25'
                                      : 'bg-white hover:bg-primaryContainer/25'
                              }`}
                            >
                              <td className="px-[16px] py-[12px] text-center font-semibold text-gray-500 border-b border-gray-100 tabular-nums">
                                {idx + 1}
                              </td>
                              <th
                                scope="row"
                                className="px-[16px] py-[12px] font-semibold text-[#1A1818] border-b border-gray-100"
                              >
                                <div className="inline-flex items-center gap-[8px]">
                                  <span>{item.hari}</span>
                                  {item.hari === hariIniOperasional && (
                                    <span className="px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-secondary text-primary">
                                      Hari Ini
                                    </span>
                                  )}
                                </div>
                              </th>
                              <td className="px-[16px] py-[12px] text-center border-b border-gray-100 tabular-nums">
                                <span
                                  className={`inline-flex px-[10px] py-[4px] rounded-full text-[13px] font-semibold ${
                                    item.is_istirahat
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-primaryContainer text-primary'
                                  }`}
                                >
                                  {item.is_istirahat ? 'Istirahat' : `Jam ke-${item.jam_ke}`}
                                </span>
                              </td>
                              <td className="px-[16px] py-[12px] text-center text-gray-600 font-medium border-b border-gray-100 tabular-nums">
                                {item.waktuDisplay}
                              </td>
                              <td className="px-[16px] py-[12px] font-semibold text-[#1A1818] border-b border-gray-100 whitespace-normal">
                                {item.is_istirahat ? (
                                  <span className="text-amber-800 inline-flex items-center gap-[6px]">
                                    <Coffee size={14} aria-hidden="true" />
                                    <span>Istirahat</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-[8px]">
                                    <span>{item.data_mapel?.nama_mapel || '-'}</span>
                                    {isOngoing && (
                                      <span className="px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-secondary text-primary">
                                        Berlangsung
                                      </span>
                                    )}
                                  </span>
                                )}
                              </td>
                              <td className="px-[16px] py-[12px] text-gray-700 font-medium border-b border-gray-100 whitespace-normal">
                                {item.is_istirahat ? '-' : item.data_guru?.nama || '-'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
