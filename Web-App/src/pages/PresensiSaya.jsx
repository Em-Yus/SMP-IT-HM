import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  CheckSquare,
  Calendar,
  Filter,
  Clock,
  AlertCircle,
  Award,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  UserMinus,
  ShieldAlert,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { getLocalDate } from '../utils/dateUtils';

const PERIOD_MODES = [
  { id: 'harian', label: 'Harian' },
  { id: 'mingguan', label: 'Mingguan' },
  { id: 'bulanan', label: 'Bulanan' },
  { id: 'semester', label: 'Semester' },
];

const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const STATUS_OPTIONS = [
  { value: 'semua', label: 'Semua Status' },
  { value: 'Hadir', label: 'Hadir' },
  { value: 'Dispensasi', label: 'Dispensasi' },
  { value: 'Izin', label: 'Izin' },
  { value: 'Sakit', label: 'Sakit' },
  { value: 'Terlambat', label: 'Terlambat' },
  { value: 'Bolos', label: 'Bolos' },
  { value: 'Alfa', label: 'Alfa' },
];

const STATUS_BADGE_MAP = {
  Dispensasi: { className: 'bg-primaryContainer text-primary border-primary/20', Icon: Award },
  Hadir: { className: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: UserCheck },
  Izin: { className: 'bg-primaryContainer text-primary border-primary/20', Icon: UserMinus },
  Sakit: { className: 'bg-amber-50 text-amber-800 border-amber-200', Icon: AlertCircle },
  Terlambat: { className: 'bg-amber-50 text-amber-800 border-amber-200', Icon: Clock },
  Bolos: { className: 'bg-red-50 text-red-700 border-red-200', Icon: ShieldAlert },
  Alfa: { className: 'bg-red-50 text-red-700 border-red-200', Icon: XCircle },
};

function classifyStatus(rawStatus) {
  const st = (rawStatus || '').toLowerCase();
  if (st.includes('dispensasi')) return 'Dispensasi';
  if (st.includes('hadir') && !st.includes('terlambat')) return 'Hadir';
  if (st.includes('izin')) return 'Izin';
  if (st.includes('sakit')) return 'Sakit';
  if (st.includes('terlambat')) return 'Terlambat';
  if (st.includes('bolos')) return 'Bolos';
  return 'Alfa';
}

export default function PresensiSaya() {
  const stickyHeaderRef = useStickyPageHeader();
  const tabRefs = useRef({});

  const [presensiData, setPresensiData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [userData, setUserData] = useState(null);

  const nowMonth = new Date().getMonth() + 1;
  const nowYear = new Date().getFullYear();

  const [filterMode, setFilterMode] = useState('bulanan');
  const [filterTanggal, setFilterTanggal] = useState(getLocalDate());
  const [filterWeekOffset, setFilterWeekOffset] = useState(0);
  const [filterBulan, setFilterBulan] = useState(nowMonth);
  const [filterTahun, setFilterTahun] = useState(nowYear);
  const [filterSemester, setFilterSemester] = useState(nowMonth >= 7 ? 'ganjil' : 'genap');
  const [filterTahunSemester, setFilterTahunSemester] = useState(nowYear);
  const [filterStatus, setFilterStatus] = useState('semua');

  const dateRange = useMemo(() => {
    if (filterMode === 'harian') {
      const parsed = new Date(`${filterTanggal}T00:00:00`);
      return {
        startDate: filterTanggal,
        endDate: filterTanggal,
        label: Number.isNaN(parsed.getTime())
          ? filterTanggal
          : parsed.toLocaleDateString('id-ID', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            }),
      };
    }

    if (filterMode === 'mingguan') {
      const now = new Date();
      now.setDate(now.getDate() + filterWeekOffset * 7);
      const day = now.getDay();
      const monday = new Date(now);
      monday.setDate(now.getDate() + ((day === 0 ? -6 : 1) - day));
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      return {
        startDate: getLocalDate(monday),
        endDate: getLocalDate(sunday),
        label: `${monday.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
        })} - ${sunday.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })}`,
      };
    }

    if (filterMode === 'semester') {
      return filterSemester === 'ganjil'
        ? {
            startDate: `${filterTahunSemester}-07-01`,
            endDate: `${filterTahunSemester}-12-31`,
            label: `Semester Ganjil ${filterTahunSemester}/${filterTahunSemester + 1}`,
          }
        : {
            startDate: `${filterTahunSemester}-01-01`,
            endDate: `${filterTahunSemester}-06-30`,
            label: `Semester Genap ${filterTahunSemester - 1}/${filterTahunSemester}`,
          };
    }

    const lastDay = new Date(filterTahun, filterBulan, 0).getDate();
    return {
      startDate: `${filterTahun}-${String(filterBulan).padStart(2, '0')}-01`,
      endDate: `${filterTahun}-${String(filterBulan).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
      label: `${MONTHS[filterBulan - 1] || ''} ${filterTahun}`,
    };
  }, [
    filterMode,
    filterTanggal,
    filterWeekOffset,
    filterBulan,
    filterTahun,
    filterSemester,
    filterTahunSemester,
  ]);

  const fetchPresensi = async (nipd) => {
    if (!nipd) {
      setIsLoading(false);
      setHasLoadedOnce(true);
      return;
    }
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('presensi_siswa')
        .select('*')
        .eq('nipd', nipd)
        .gte('tanggal', dateRange.startDate)
        .lte('tanggal', dateRange.endDate)
        .order('tanggal', { ascending: false });
      if (error) throw error;
      setPresensiData(data || []);
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal memuat data presensi.' });
    } finally {
      setIsLoading(false);
      setHasLoadedOnce(true);
    }
  };

  useEffect(() => {
    const session = localStorage.getItem('user_siswa');
    if (!session) {
      setIsLoading(false);
      setHasLoadedOnce(true);
      return;
    }
    try {
      const parsed = JSON.parse(session);
      setUserData(parsed);
      fetchPresensi(parsed.nipd || parsed.nisn || parsed.nis);
    } catch {
      setIsLoading(false);
      setHasLoadedOnce(true);
    }
  }, [dateRange.startDate, dateRange.endDate]);

  // Derived stats langsung tanpa state ganda (lazy-senior-dev)
  const stats = { Hadir: 0, Dispensasi: 0, Izin: 0, Sakit: 0, Terlambat: 0, Bolos: 0, Alfa: 0 };
  presensiData.forEach((item) => {
    stats[classifyStatus(item.status)] += 1;
  });

  const filteredData =
    filterStatus === 'semua'
      ? presensiData
      : presensiData.filter((item) => classifyStatus(item.status) === filterStatus);

  const formatTanggal = (dateString) => {
    if (!dateString) return '-';
    const parsed = new Date(`${dateString}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return dateString;
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(parsed);
  };

  const handleSelectMode = (modeId) => {
    setFilterMode(modeId);
    tabRefs.current[modeId]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const handleModeKeyDown = (e, idx) => {
    const keyMap = {
      ArrowRight: (idx + 1) % PERIOD_MODES.length,
      ArrowLeft: (idx - 1 + PERIOD_MODES.length) % PERIOD_MODES.length,
      Home: 0,
      End: PERIOD_MODES.length - 1,
    };
    const nextIdx = keyMap[e.key];
    if (nextIdx === undefined) return;
    e.preventDefault();
    const nextId = PERIOD_MODES[nextIdx].id;
    handleSelectMode(nextId);
    tabRefs.current[nextId]?.focus();
  };

  const handleResetFilters = () => {
    setFilterMode('bulanan');
    setFilterTanggal(getLocalDate());
    setFilterWeekOffset(0);
    setFilterBulan(nowMonth);
    setFilterTahun(nowYear);
    setFilterSemester(nowMonth >= 7 ? 'ganjil' : 'genap');
    setFilterTahunSemester(nowYear);
    setFilterStatus('semua');
  };

  const hasActiveFilter =
    filterStatus !== 'semua' ||
    filterMode !== 'bulanan' ||
    filterBulan !== nowMonth ||
    filterTahun !== nowYear;

  const years = Array.from({ length: 5 }, (_, i) => nowYear - i);
  const isInitialLoading = isLoading && !hasLoadedOnce;
  const isRefreshing = isLoading && hasLoadedOnce;

  const kpiCards = [
    { key: 'Hadir', valueClass: 'text-emerald-700' },
    { key: 'Dispensasi', valueClass: 'text-primary' },
    { key: 'Izin', valueClass: 'text-[#1A1818]' },
    { key: 'Sakit', valueClass: 'text-amber-800' },
    { key: 'Terlambat', valueClass: 'text-amber-800' },
    { key: 'Bolos', valueClass: 'text-red-700' },
    { key: 'Alfa', valueClass: 'text-red-700' },
  ];

  return (
    <div className="pb-[42px]">
      {/* STICKY PAGE HEADER (Standar SKILL.md 4B + Skala Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-[16px] mb-[26px] print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[16px] min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <CheckSquare size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] tracking-[-0.015em] font-bold text-primary truncate">
                Presensi Saya
              </h2>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-[2px] truncate">
                Riwayat kehadiran • Periode:{' '}
                <span className="font-semibold text-primary">{dateRange.label}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchPresensi(userData?.nipd || userData?.nisn || userData?.nis)}
            disabled={isLoading}
            aria-busy={isLoading}
            className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-primary text-[13px] font-semibold transition self-end sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
          >
            <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{isRefreshing ? 'Memperbarui...' : 'Muat Ulang'}</span>
          </button>
        </div>
      </header>

      <div className="space-y-[26px]">
        {/* RINGKASAN KPI PUTIH BERSIH (Skala Golden Ratio: 10px -> 26px -> 10px) */}
        {isInitialLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-[10px] sm:gap-[16px]"
          >
            <span className="sr-only">Memuat ringkasan presensi...</span>
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white rounded-[16px] border border-gray-200 p-[16px] shadow-sm space-y-[10px] animate-pulse"
              >
                <div className="h-[10px] w-16 bg-gray-200 rounded-[6px]" />
                <div className="h-[26px] w-10 bg-gray-200 rounded-[10px]" />
              </div>
            ))}
          </div>
        ) : (
          <section
            aria-label="Ringkasan statistik kehadiran"
            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-[10px] sm:gap-[16px]"
          >
            {kpiCards.map((card, index) => {
              const isSelected = filterStatus === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() =>
                    setFilterStatus((prev) => (prev === card.key ? 'semua' : card.key))
                  }
                  className={`text-left bg-white rounded-[16px] border p-[16px] shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    index === kpiCards.length - 1 ? 'col-span-2 sm:col-span-1' : ''
                  } ${
                    isSelected
                      ? 'border-primary ring-2 ring-primary/15 bg-primaryContainer/20'
                      : 'border-gray-200 hover:border-primary/40'
                  }`}
                >
                  <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 truncate">
                    {card.key}
                  </p>
                  <p
                    className={`text-[26px] leading-[34px] tracking-[-0.015em] font-bold tabular-nums mt-[6px] ${card.valueClass}`}
                  >
                    {stats[card.key]}
                  </p>
                  <p className="text-[10px] leading-[16px] text-gray-500 mt-[4px]">
                    {isSelected ? 'Filter aktif' : 'Klik untuk filter'}
                  </p>
                </button>
              );
            })}
          </section>
        )}

        {/* PANEL FILTER & RENTANG WAKTU (<search> landmark + single-row tablist) */}
        <search className="block bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden">
          <div
            role="tablist"
            aria-label="Rentang waktu presensi"
            className="flex items-center gap-[6px] overflow-x-auto px-[16px] sm:px-[26px] pt-[10px] border-b border-gray-200 scrollbar-custom"
            style={{ scrollSnapType: 'inline proximity' }}
          >
            {PERIOD_MODES.map((mode, idx) => {
              const selected = filterMode === mode.id;
              return (
                <button
                  key={mode.id}
                  ref={(el) => {
                    tabRefs.current[mode.id] = el;
                  }}
                  id={`tab-presensi-saya-${mode.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => handleSelectMode(mode.id)}
                  onKeyDown={(e) => handleModeKeyDown(e, idx)}
                  style={{ scrollSnapAlign: 'start' }}
                  className={`design-tab-btn flex-none min-h-[42px] px-[16px] py-[10px] text-[13px] font-semibold rounded-t-[10px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    selected
                      ? 'text-primary bg-primaryContainer/50'
                      : 'text-gray-600 hover:text-primary hover:bg-surface'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          <div className="p-[16px] sm:px-[26px] bg-surface/60 flex flex-wrap items-end justify-between gap-[16px]">
            <div className="flex flex-wrap items-end gap-[16px]">
              {filterMode === 'harian' && (
                <div className="flex flex-col gap-[6px]">
                  <label
                    htmlFor="presensi-saya-tanggal"
                    className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                  >
                    Tanggal
                  </label>
                  <div className="relative">
                    <Calendar
                      size={15}
                      aria-hidden="true"
                      className="absolute left-[12px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    />
                    <input
                      id="presensi-saya-tanggal"
                      type="date"
                      value={filterTanggal}
                      onChange={(e) => setFilterTanggal(e.target.value)}
                      className="min-h-[42px] pl-[36px] pr-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white text-[13px] font-semibold text-[#1A1818] focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                    />
                  </div>
                </div>
              )}

              {filterMode === 'mingguan' && (
                <div className="flex flex-col gap-[6px]">
                  <span className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600">
                    Pekan
                  </span>
                  <div className="inline-flex items-center gap-[4px] bg-white border border-gray-200 p-[4px] rounded-[10px]">
                    <button
                      type="button"
                      onClick={() => setFilterWeekOffset((prev) => prev - 1)}
                      aria-label="Minggu sebelumnya"
                      className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center hover:bg-gray-100 rounded-[6px] text-gray-700 transition"
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <span className="text-[13px] font-semibold px-[10px] text-primary min-w-[120px] text-center">
                      {filterWeekOffset === 0
                        ? 'Minggu Ini'
                        : filterWeekOffset === -1
                          ? '1 Minggu Lalu'
                          : `${Math.abs(filterWeekOffset)} Minggu Lalu`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFilterWeekOffset((prev) => prev + 1)}
                      disabled={filterWeekOffset >= 0}
                      aria-label="Minggu berikutnya"
                      className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center hover:bg-gray-100 rounded-[6px] text-gray-700 transition disabled:opacity-30"
                    >
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {filterMode === 'bulanan' && (
                <>
                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="presensi-saya-bulan"
                      className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                    >
                      Bulan
                    </label>
                    <select
                      id="presensi-saya-bulan"
                      value={filterBulan}
                      onChange={(e) => setFilterBulan(parseInt(e.target.value, 10))}
                      className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white text-[13px] font-semibold text-[#1A1818] focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                    >
                      {MONTHS.map((label, idx) => (
                        <option key={idx + 1} value={idx + 1}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="presensi-saya-tahun"
                      className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                    >
                      Tahun
                    </label>
                    <select
                      id="presensi-saya-tahun"
                      value={filterTahun}
                      onChange={(e) => setFilterTahun(parseInt(e.target.value, 10))}
                      className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white text-[13px] font-semibold text-[#1A1818] focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {filterMode === 'semester' && (
                <>
                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="presensi-saya-semester"
                      className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                    >
                      Semester
                    </label>
                    <select
                      id="presensi-saya-semester"
                      value={filterSemester}
                      onChange={(e) => setFilterSemester(e.target.value)}
                      className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white text-[13px] font-semibold text-[#1A1818] focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                    >
                      <option value="ganjil">Semester Ganjil (Jul - Des)</option>
                      <option value="genap">Semester Genap (Jan - Jun)</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-[6px]">
                    <label
                      htmlFor="presensi-saya-tahun-sem"
                      className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                    >
                      Tahun
                    </label>
                    <select
                      id="presensi-saya-tahun-sem"
                      value={filterTahunSemester}
                      onChange={(e) => setFilterTahunSemester(parseInt(e.target.value, 10))}
                      className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white text-[13px] font-semibold text-[#1A1818] focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className="flex flex-col gap-[6px]">
                <label
                  htmlFor="presensi-saya-status"
                  className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 inline-flex items-center gap-[4px]"
                >
                  <Filter size={12} aria-hidden="true" />
                  <span>Status</span>
                </label>
                <select
                  id="presensi-saya-status"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white text-[13px] font-semibold text-[#1A1818] min-w-[160px] focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-[10px] ml-auto">
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
              <span className="px-[10px] py-[6px] rounded-full bg-primaryContainer text-primary text-[13px] font-semibold tabular-nums">
                {filteredData.length} catatan
              </span>
            </div>
          </div>
        </search>

        {/* TABEL RIWAYAT PRESENSI (Standar SKILL.md 4G) */}
        <div
          role="tabpanel"
          aria-labelledby={`tab-presensi-saya-${filterMode}`}
          aria-busy={isRefreshing}
          className={`transition-opacity duration-200 ${
            isRefreshing ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          {isInitialLoading ? (
            <section
              role="status"
              aria-live="polite"
              className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-hidden"
            >
              <span className="sr-only">Memuat riwayat presensi...</span>
              <div className="h-[46px] bg-primary/90" />
              <div className="divide-y divide-gray-100 p-[16px] space-y-[16px] animate-pulse">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="grid grid-cols-5 gap-[16px] pt-[12px] first:pt-0">
                    <div className="h-[16px] bg-gray-200 rounded-[6px] col-span-2" />
                    <div className="h-[22px] bg-gray-200 rounded-full w-24" />
                    <div className="h-[16px] bg-gray-200 rounded-[6px] w-16" />
                    <div className="h-[16px] bg-gray-200 rounded-[6px] w-28" />
                  </div>
                ))}
              </div>
            </section>
          ) : filteredData.length === 0 ? (
            <section className="bg-white rounded-[16px] border border-gray-200 shadow-sm px-[26px] py-[42px] text-center">
              <div className="w-[54px] h-[54px] rounded-[16px] bg-surface border border-gray-200 text-gray-400 flex items-center justify-center mx-auto mb-[16px]">
                <Calendar size={26} aria-hidden="true" />
              </div>
              <h3 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                Tidak Ada Data Presensi
              </h3>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-[6px] max-w-sm mx-auto">
                {filterStatus !== 'semua'
                  ? `Tidak ditemukan catatan dengan status "${filterStatus}" pada periode ${dateRange.label}.`
                  : `Belum ada catatan kehadiran pada periode ${dateRange.label}.`}
              </p>
              {filterStatus !== 'semua' && (
                <button
                  type="button"
                  onClick={() => setFilterStatus('semua')}
                  className="mt-[16px] inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-primary text-white text-[13px] font-semibold hover:bg-primary/90 transition"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>Tampilkan Semua Status</span>
                </button>
              )}
            </section>
          ) : (
            <section className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip">
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="presensi-saya-table-caption"
                className="overflow-x-auto lg:overflow-visible scrollbar-custom focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <table className="w-full text-left border-separate border-spacing-0 whitespace-nowrap">
                  <caption id="presensi-saya-table-caption" className="sr-only">
                    Tabel riwayat presensi siswa periode {dateRange.label}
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
                        Tanggal
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                      >
                        Status
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                      >
                        Waktu Masuk
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                      >
                        Waktu Pulang
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                      >
                        Keterangan / Alasan
                      </th>
                    </tr>
                  </thead>
                  <tbody className="text-[13px] leading-[21px]">
                    {filteredData.map((item, idx) => {
                      const badge = STATUS_BADGE_MAP[classifyStatus(item.status)];
                      const StatusIcon = badge.Icon;
                      return (
                        <tr
                          key={item.id || idx}
                          className={`transition ${
                            idx % 2 === 1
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
                            {formatTanggal(item.tanggal)}
                          </th>
                          <td className="px-[16px] py-[12px] text-center border-b border-gray-100">
                            <span
                              className={`inline-flex items-center gap-[6px] px-[10px] py-[4px] rounded-full text-[13px] font-semibold border ${badge.className}`}
                            >
                              <StatusIcon size={13} aria-hidden="true" />
                              <span>{item.status || '-'}</span>
                            </span>
                          </td>
                          <td className="px-[16px] py-[12px] text-center text-gray-700 font-semibold border-b border-gray-100 tabular-nums">
                            {item.waktu_masuk ? (
                              <span className="inline-flex items-center gap-[6px]">
                                <Clock size={13} className="text-primary/70" aria-hidden="true" />
                                <span>{item.waktu_masuk.substring(0, 5)}</span>
                              </span>
                            ) : (
                              <span className="text-gray-400">-</span>
                            )}
                          </td>
                          <td className="px-[16px] py-[12px] text-center text-gray-700 font-semibold border-b border-gray-100 tabular-nums">
                            {item.waktu_pulang ? (
                              <span className="inline-flex items-center gap-[6px]">
                                <Clock size={13} className="text-gray-400" aria-hidden="true" />
                                <span>{item.waktu_pulang.substring(0, 5)}</span>
                              </span>
                            ) : (
                              <span className="text-gray-400">-</span>
                            )}
                          </td>
                          <td className="px-[16px] py-[12px] text-gray-600 border-b border-gray-100 whitespace-normal max-w-xs">
                            {item.alasan === '-' || !item.alasan ? (
                              <span className="text-gray-400">-</span>
                            ) : (
                              item.alasan
                            )}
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
      </div>
    </div>
  );
}
