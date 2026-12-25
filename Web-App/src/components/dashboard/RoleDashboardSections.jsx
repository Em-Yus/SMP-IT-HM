import React, { useState, useMemo, useEffect, useContext, createContext } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Users,
  School,
  Building2,
  Wallet,
  CreditCard,
  TrendingUp,
  TrendingDown,
  Award,
  BookOpen,
  Clock,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Mail,
  ShieldCheck,
  Target,
  Activity,
  UserPlus,
  Book,
  MonitorCheck,
  ArrowUpRight,
  Landmark,
  FileCheck,
  Bell,
  Filter,
  Check,
  RotateCcw,
} from 'lucide-react';
import {
  canAccessRoute,
  formatRupiah,
  formatRupiahCompact,
} from '../../utils/dashboardHelper';
import { getSapaanPegawai } from '../../utils/sapaanHelper';

const RoleSectionItemContext = createContext({
  sectionId: null,
  isHighlighted: false,
  expandSignal: 0,
});

/**
 * Kartu section per jabatan yang bisa dilipat/dibuka (default terbuka)
 * dengan daftar tombol pintasan cepat yang disaring otomatis sesuai hak akses user.
 */
function RoleSectionCard({
  title,
  subtitle,
  badgeText,
  icon: Icon,
  shortcuts = [],
  allowedPermissions = [],
  onNavigate,
  children,
}) {
  const { sectionId, isHighlighted, expandSignal } = useContext(RoleSectionItemContext);
  const [isOpen, setIsOpen] = useState(true);
  const visibleShortcuts = shortcuts.filter((s) => canAccessRoute(allowedPermissions, s.to));

  useEffect(() => {
    if (expandSignal > 0) {
      setIsOpen(true);
    }
  }, [expandSignal]);

  return (
    <section
      id={sectionId || undefined}
      style={{ scrollMarginTop: 'calc(var(--page-header-h, 76px) + 16px)' }}
      className={`bg-white rounded-2xl shadow-sm border overflow-clip transition-all duration-300 ${
        isHighlighted
          ? 'border-secondary ring-2 ring-secondary ring-offset-2 shadow-md'
          : 'border-gray-200'
      }`}
    >
      <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 bg-surface border-b border-gray-200">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex items-center gap-3 text-left flex-1 min-w-[200px] group rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Icon size={19} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-bold text-[#1A1818] group-hover:text-primary transition">
                {title}
              </h3>
              {badgeText && (
                <span
                  className={`px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full ${
                    badgeText === 'Jabatan Utama'
                      ? 'bg-secondary text-primary'
                      : 'bg-primaryContainer text-primary'
                  }`}
                >
                  {badgeText}
                </span>
              )}
            </div>
            {subtitle && <p className="text-xs text-gray-600 mt-0.5">{subtitle}</p>}
          </div>
        </button>

        <div className="flex flex-wrap items-center gap-2 ml-auto shrink-0">
          {isOpen && visibleShortcuts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {visibleShortcuts.map((sc) => (
                <button
                  key={sc.to}
                  type="button"
                  onClick={() => onNavigate(sc.to)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-primary text-primary hover:text-white border border-gray-200 hover:border-primary text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <span>{sc.label}</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          {isOpen && visibleShortcuts.length > 0 && (
            <span className="hidden sm:block w-px h-6 bg-gray-200" aria-hidden="true" />
          )}

          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={isOpen ? `Tutup bagian ${title}` : `Buka bagian ${title}`}
            onClick={() => setIsOpen((prev) => !prev)}
            className="w-9 h-9 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 text-gray-700 hover:text-primary flex items-center justify-center transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            {isOpen ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {isOpen && <div className="p-5 space-y-5">{children}</div>}
    </section>
  );
}

function MetricCard({ label, value, subtext, tone = 'indigo', onClick, clickable = false }) {
  const valueColors = {
    indigo: 'text-primary',
    blue: 'text-primary',
    emerald: 'text-emerald-700',
    teal: 'text-emerald-700',
    amber: 'text-amber-800',
    rose: 'text-red-700',
    purple: 'text-primary',
    slate: 'text-[#1A1818]',
  };
  const dotColors = {
    indigo: 'bg-primary',
    blue: 'bg-primary',
    emerald: 'bg-emerald-600',
    teal: 'bg-emerald-600',
    amber: 'bg-amber-600',
    rose: 'bg-red-600',
    purple: 'bg-primary',
    slate: 'bg-gray-400',
  };
  const valueCls = valueColors[tone] || 'text-[#1A1818]';
  const dotCls = dotColors[tone] || 'bg-primary';
  const Comp = clickable && onClick ? 'button' : 'div';
  return (
    <Comp
      type={clickable && onClick ? 'button' : undefined}
      onClick={clickable ? onClick : undefined}
      className={`p-4 rounded-xl bg-white border border-gray-200 text-left transition flex flex-col justify-between min-w-0 ${
        clickable && onClick
          ? 'hover:border-primary/40 hover:bg-surface/70 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'
          : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600 flex items-center gap-1.5 min-w-0">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls}`} aria-hidden="true" />
          <span className="truncate">{label}</span>
        </p>
        {clickable && onClick && <ArrowUpRight size={14} className="text-primary shrink-0" aria-hidden="true" />}
      </div>
      <p className={`text-2xl font-extrabold mt-2 leading-tight tabular-nums ${valueCls}`}>{value}</p>
      {subtext && <p className="text-xs text-gray-600 mt-1.5 leading-snug">{subtext}</p>}
    </Comp>
  );
}

function ClassBreakdownTable({ classBreakdown = [], totalSummary }) {
  const [selectedClasses, setSelectedClasses] = useState([]);

  const validSelected = useMemo(() => {
    const validSet = new Set((classBreakdown || []).map((c) => c.nama_kelas));
    return selectedClasses.filter((name) => validSet.has(name));
  }, [selectedClasses, classBreakdown]);

  const isFiltered = validSelected.length > 0 && validSelected.length < classBreakdown.length;

  const displayedClasses = useMemo(() => {
    if (!isFiltered) return classBreakdown;
    const selectedSet = new Set(validSelected);
    return classBreakdown.filter((cls) => selectedSet.has(cls.nama_kelas));
  }, [classBreakdown, validSelected, isFiltered]);

  const activeSummary = useMemo(() => {
    if (!isFiltered && totalSummary) return totalSummary;
    return displayedClasses.reduce(
      (acc, cls) => ({
        lk: acc.lk + (Number(cls.lk) || 0),
        pr: acc.pr + (Number(cls.pr) || 0),
        total: acc.total + (Number(cls.total) || 0),
      }),
      { lk: 0, pr: 0, total: 0 }
    );
  }, [displayedClasses, isFiltered, totalSummary]);

  if (!classBreakdown || classBreakdown.length === 0) return null;

  const toggleClass = (namaKelas) => {
    setSelectedClasses((prev) => {
      const validSet = new Set(classBreakdown.map((c) => c.nama_kelas));
      const cleanPrev = prev.filter((name) => validSet.has(name));
      const exists = cleanPrev.includes(namaKelas);
      const next = exists
        ? cleanPrev.filter((name) => name !== namaKelas)
        : [...cleanPrev, namaKelas];
      if (next.length === classBreakdown.length) return [];
      return next;
    });
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-clip shadow-sm">
      <div className="px-4 py-3 bg-surface border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-primary uppercase tracking-wider flex items-center gap-1.5">
          <School size={14} className="text-primary" aria-hidden="true" /> Rincian Siswa Aktif per Kelas (L / P)
        </span>
        <div className="flex items-center gap-2">
          <span
            className={`text-xs font-semibold ${
              isFiltered ? 'px-2.5 py-0.5 rounded-full bg-primaryContainer text-primary' : 'text-gray-600'
            }`}
          >
            {isFiltered
              ? `${displayedClasses.length} dari ${classBreakdown.length} Rombel`
              : `${classBreakdown.length} Rombel`}
          </span>
          {isFiltered && (
            <button
              type="button"
              onClick={() => setSelectedClasses([])}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <RotateCcw size={11} aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Multi-Pilih Kelas */}
      {classBreakdown.length > 1 && (
        <div
          role="group"
          aria-label="Filter beberapa kelas siswa aktif"
          className="px-4 py-2.5 bg-white border-b border-gray-200 flex flex-wrap items-center gap-1.5"
        >
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-600 mr-1">
            <Filter size={12} className="text-primary" aria-hidden="true" />
            <span>Filter Kelas:</span>
          </span>

          <button
            type="button"
            aria-pressed={!isFiltered}
            onClick={() => setSelectedClasses([])}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
              !isFiltered
                ? 'bg-primary text-white border-primary'
                : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
            }`}
          >
            {!isFiltered && <Check size={12} aria-hidden="true" />}
            <span>Semua</span>
          </button>

          {classBreakdown.map((cls) => {
            const isSelected = validSelected.includes(cls.nama_kelas);
            return (
              <button
                key={cls.nama_kelas}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleClass(cls.nama_kelas)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  isSelected
                    ? 'bg-primary text-white border-primary'
                    : 'bg-white text-gray-700 border-gray-200 hover:border-primary/40 hover:bg-primaryContainer/40'
                }`}
              >
                {isSelected && <Check size={12} aria-hidden="true" />}
                <span>{cls.nama_kelas}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Tabel Data Standar SKILL.md 4G: Sticky Solid #1E257F nyangkut tepat di bawah Page Header & bergantian antar tabel */}
      <div className="w-full print:overflow-visible">
        <table className="w-full text-left border-separate border-spacing-0 text-sm">
          <caption className="sr-only">Rincian jumlah siswa aktif laki-laki dan perempuan per kelas</caption>
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th scope="col" className="px-3 sm:px-4 py-3 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-white border-b border-indigo-900/40 whitespace-nowrap text-left">
                Kelas
              </th>
              <th scope="col" className="px-3 sm:px-4 py-3 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-white border-b border-indigo-900/40 whitespace-nowrap text-center">
                Laki-Laki
              </th>
              <th scope="col" className="px-3 sm:px-4 py-3 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-white border-b border-indigo-900/40 whitespace-nowrap text-center">
                Perempuan
              </th>
              <th scope="col" className="px-3 sm:px-4 py-3 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-white border-b border-indigo-900/40 whitespace-nowrap text-center">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {displayedClasses.map((cls, idx) => (
              <tr key={cls.nama_kelas} className={idx % 2 === 1 ? 'bg-slate-50/70 hover:bg-primaryContainer/30' : 'bg-white hover:bg-primaryContainer/30'}>
                <td className="px-4 py-2.5 font-semibold text-[#1A1818] border-b border-gray-100">{cls.nama_kelas}</td>
                <td className="px-4 py-2.5 text-center text-blue-700 font-semibold tabular-nums border-b border-gray-100">{cls.lk}</td>
                <td className="px-4 py-2.5 text-center text-rose-700 font-semibold tabular-nums border-b border-gray-100">{cls.pr}</td>
                <td className="px-4 py-2.5 text-center font-bold text-primary tabular-nums border-b border-gray-100">{cls.total}</td>
              </tr>
            ))}
          </tbody>
          {activeSummary && (
            <tfoot className="bg-primaryContainer font-bold text-xs sm:text-sm">
              <tr>
                <td className="px-4 py-3 text-primary border-t-2 border-indigo-200">
                  {isFiltered
                    ? `TOTAL TERPILIH (${displayedClasses.length} KELAS)`
                    : 'TOTAL KESELURUHAN'}
                </td>
                <td className="px-4 py-3 text-center text-blue-800 tabular-nums border-t-2 border-indigo-200">{activeSummary.lk}</td>
                <td className="px-4 py-3 text-center text-rose-800 tabular-nums border-t-2 border-indigo-200">{activeSummary.pr}</td>
                <td className="px-4 py-3 text-center text-primary tabular-nums border-t-2 border-indigo-200">{activeSummary.total}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

export default function RoleDashboardSections({
  orderedRoles = [],
  rolesData = {},
  classBreakdown = [],
  totalSiswaSummary,
  allowedPermissions = [],
  tahunAjaran,
  semester,
  onNavigate,
  highlightedRoleId = null,
  expandTarget = null,
}) {
  const can = (route) => canAccessRoute(allowedPermissions, route);

  const renderRoleSection = (role) => {
    const badgeText = role.isPrimary ? 'Jabatan Utama' : 'Jabatan Tambahan';

    switch (role.key) {
      case 'kepsek': {
        const d = rolesData.kepsek;
        if (!d) return null;
        const fin = d.finance;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Pemantauan Eksekutif Sekolah (Read-Only) • TP ${tahunAjaran} Semester ${semester}`}
            badgeText={badgeText}
            icon={Landmark}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Tagihan Siswa', to: '/tagihan-siswa' },
              { label: 'Rekap Keuangan', to: '/rekap-keuangan' },
              { label: 'Data Siswa', to: '/data-siswa' },
              { label: 'Presensi Pegawai', to: '/presensi-guru' },
              { label: 'SOP CBT', to: '/cbt/sop-ujian' },
            ]}
          >
            {/* 1. Ringkasan SDM & Siswa */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Siswa Aktif"
                value={d.totalSiswa}
                subtext={`L: ${d.totalL} • P: ${d.totalP}`}
                tone="indigo"
                clickable={can('/data-siswa')}
                onClick={() => onNavigate('/data-siswa')}
              />
              <MetricCard
                label="Pegawai Aktif"
                value={d.totalGuru}
                subtext={`Hadir hari ini: ${d.presensiGuru.hadir}`}
                tone="emerald"
                clickable={can('/presensi-guru')}
                onClick={() => onNavigate('/presensi-guru')}
              />
              <MetricCard
                label="Rombel / Kelas"
                value={d.totalKelas}
                subtext="Rombel aktif"
                tone="blue"
                clickable={can('/data-kelas')}
                onClick={() => onNavigate('/data-kelas')}
              />
              <MetricCard
                label="Status SOP CBT"
                value={d.cbtSop ? (d.cbtSop.is_approved ? 'Disetujui' : 'Menunggu') : 'Belum Ada'}
                subtext={
                  d.cbtSop
                    ? `${d.cbtSop.jenis_ujian || 'CBT'} • Tatib: ${d.cbtSop.is_tata_tertib_approved ? 'OK' : 'Menunggu'}`
                    : 'Belum ada SOP ujian'
                }
                tone={d.cbtSop?.is_approved ? 'teal' : 'amber'}
                clickable={can('/cbt/sop-ujian')}
                onClick={() => onNavigate('/cbt/sop-ujian')}
              />
            </div>

            {/* 2. Pemantauan Keuangan & Tagihan Siswa (Bagian Ringkas dari Bendahara) */}
            {fin && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-surface border border-gray-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                      <Wallet size={15} aria-hidden="true" /> Rekap Keuangan TP {tahunAjaran}
                    </h4>
                    {can('/rekap-keuangan') && (
                      <button
                        type="button"
                        onClick={() => onNavigate('/rekap-keuangan')}
                        className="text-xs font-bold text-primary hover:underline flex items-center gap-0.5"
                      >
                        Detail <ArrowUpRight size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2.5 text-xs">
                    <div className="bg-white p-3 rounded-xl border border-gray-200">
                      <p className="text-gray-600 font-medium">Total Masuk</p>
                      <p className="font-extrabold text-emerald-700 text-sm mt-1 tabular-nums" title={formatRupiah(fin.totalPemasukanTP)}>
                        {formatRupiahCompact(fin.totalPemasukanTP)}
                      </p>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-gray-200">
                      <p className="text-gray-600 font-medium">Pengeluaran</p>
                      <p className="font-extrabold text-red-700 text-sm mt-1 tabular-nums" title={formatRupiah(fin.totalPengeluaranTP)}>
                        {formatRupiahCompact(fin.totalPengeluaranTP)}
                      </p>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-gray-200">
                      <p className="text-gray-600 font-medium">Saldo Kas</p>
                      <p className="font-extrabold text-primary text-sm mt-1 tabular-nums" title={formatRupiah(fin.saldoKasTP)}>
                        {formatRupiahCompact(fin.saldoKasTP)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-surface border border-gray-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                      <CreditCard size={15} aria-hidden="true" /> Pantauan Tagihan Semester {semester}
                    </h4>
                    {can('/tagihan-siswa') && (
                      <button
                        type="button"
                        onClick={() => onNavigate('/tagihan-siswa')}
                        className="text-xs font-bold text-primary hover:underline flex items-center gap-0.5"
                      >
                        Lihat Tagihan <ArrowUpRight size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2.5 text-xs">
                    <div className="bg-white p-3 rounded-xl border border-gray-200">
                      <p className="text-gray-600 font-medium">Lunas</p>
                      <p className="font-extrabold text-emerald-700 text-sm mt-1 tabular-nums">
                        {fin.jumlahLunas} <span className="font-normal text-gray-600">({fin.rasioLunas}%)</span>
                      </p>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-gray-200">
                      <p className="text-gray-600 font-medium">Belum Lunas</p>
                      <p className="font-extrabold text-amber-800 text-sm mt-1 tabular-nums">
                        {fin.jumlahBelumLunas + fin.jumlahBelumBayar} siswa
                      </p>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-gray-200">
                      <p className="text-gray-600 font-medium">Total Kurang</p>
                      <p className="font-extrabold text-red-700 text-sm mt-1 tabular-nums" title={formatRupiah(fin.totalKekurangan)}>
                        {formatRupiahCompact(fin.totalKekurangan)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 3. Presensi Hari Ini (Guru & Siswa) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
              <div className="p-3.5 rounded-xl bg-surface border border-gray-200 flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[#1A1818]">Presensi Pegawai Hari Ini</p>
                  <p className="text-gray-600 mt-0.5">
                    Hadir: <strong className="text-emerald-700">{d.presensiGuru.hadir}</strong> · Izin/Sakit:{' '}
                    <strong className="text-amber-800">{d.presensiGuru.izinSakit}</strong> · Belum Presensi:{' '}
                    <strong className="text-[#1A1818]">{d.presensiGuru.belumPresensi}</strong>
                  </p>
                </div>
                <Clock size={18} className="text-primary shrink-0" aria-hidden="true" />
              </div>
              <div className="p-3.5 rounded-xl bg-surface border border-gray-200 flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[#1A1818]">Presensi Siswa Hari Ini</p>
                  <p className="text-gray-600 mt-0.5">
                    Hadir: <strong className="text-emerald-700">{d.presensiSiswa.hadir}</strong> · Sakit:{' '}
                    <strong className="text-primary">{d.presensiSiswa.sakit}</strong> · Izin:{' '}
                    <strong className="text-amber-800">{d.presensiSiswa.izin}</strong> · Alpha:{' '}
                    <strong className="text-red-700">{d.presensiSiswa.alpha}</strong>
                  </p>
                </div>
                <Users size={18} className="text-primary shrink-0" aria-hidden="true" />
              </div>
            </div>

            {d.showClassTable && (
              <ClassBreakdownTable classBreakdown={classBreakdown} totalSummary={totalSiswaSummary} />
            )}
          </RoleSectionCard>
        );
      }

      case 'operator': {
        const d = rolesData.operator;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle="Statistik Master Data & Kesehatan Data Dapodik"
            badgeText={badgeText}
            icon={Building2}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Data Siswa', to: '/data-siswa' },
              { label: 'VerVal Dapodik', to: '/verval-daposis' },
              { label: 'Data Pegawai', to: '/data-pegawai' },
              { label: 'Data Kelas', to: '/data-kelas' },
              { label: 'Pengumuman', to: '/cms-pengumuman' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Siswa Aktif"
                value={d.totalSiswaAktif}
                subtext={`L: ${d.totalL} • P: ${d.totalP} • Nonaktif: ${d.totalSiswaNonaktif}`}
                tone="blue"
                clickable={can('/data-siswa')}
                onClick={() => onNavigate('/data-siswa')}
              />
              <MetricCard
                label="Pegawai Aktif"
                value={d.totalGuruAktif}
                subtext={`Nonaktif: ${d.totalGuruNonaktif}`}
                tone="emerald"
                clickable={can('/data-pegawai')}
                onClick={() => onNavigate('/data-pegawai')}
              />
              <MetricCard
                label="Kelas & Ruang"
                value={`${d.totalKelas} / ${d.totalRuang}`}
                subtext={`${d.totalMapel} Mata Pelajaran`}
                tone="amber"
                clickable={can('/data-kelas')}
                onClick={() => onNavigate('/data-kelas')}
              />
              <MetricCard
                label="Perangkat Push Aktif"
                value={d.pushTokenCount}
                subtext="Token notifikasi terdaftar"
                tone="purple"
                clickable={can('/cms-pengumuman')}
                onClick={() => onNavigate('/cms-pengumuman')}
              />
            </div>

            {/* Kesehatan Data VerVal Dapodik */}
            <div className="p-4 rounded-xl bg-surface border border-gray-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <ShieldCheck size={15} aria-hidden="true" /> Kelengkapan Data Pokok Siswa (VerVal)
                </span>
                <span className="text-xs font-extrabold text-primary tabular-nums">
                  {d.verval.lengkap}/{d.totalSiswaAktif} Siswa ({d.verval.persenLengkap}%)
                </span>
              </div>
              <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all"
                  style={{ width: `${d.verval.persenLengkap}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-gray-600 pt-1">
                <span>NIK kosong: <strong className={d.verval.missingNik > 0 ? 'text-red-700' : 'text-emerald-700'}>{d.verval.missingNik}</strong></span>
                <span>NISN kosong: <strong className={d.verval.missingNisn > 0 ? 'text-red-700' : 'text-emerald-700'}>{d.verval.missingNisn}</strong></span>
                <span>NIPD kosong: <strong className={d.verval.missingNipd > 0 ? 'text-red-700' : 'text-emerald-700'}>{d.verval.missingNipd}</strong></span>
                <span>Tanpa kelas: <strong className={d.verval.missingKelas > 0 ? 'text-red-700' : 'text-emerald-700'}>{d.verval.missingKelas}</strong></span>
              </div>
            </div>

            {d.showClassTable && (
              <ClassBreakdownTable classBreakdown={classBreakdown} totalSummary={totalSiswaSummary} />
            )}
          </RoleSectionCard>
        );
      }

      case 'bendahara_sekolah': {
        const d = rolesData.bendahara_sekolah;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Rekap Kas & Tagihan Semester ${semester} • TP ${tahunAjaran}`}
            badgeText={badgeText}
            icon={Wallet}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Biaya Mutu', to: '/input-biaya-pengembangan-mutu' },
              { label: 'Tagihan Siswa', to: '/tagihan-siswa' },
              { label: 'Pemasukan Lainnya', to: '/pemasukan-lainnya' },
              { label: 'Pengeluaran', to: '/pengeluaran' },
              { label: 'Rekap Keuangan', to: '/rekap-keuangan' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Pemasukan Tagihan"
                value={formatRupiahCompact(d.totalPemasukanSiswaTP)}
                subtext={formatRupiah(d.totalPemasukanSiswaTP)}
                tone="emerald"
                clickable={can('/tagihan-siswa')}
                onClick={() => onNavigate('/tagihan-siswa')}
              />
              <MetricCard
                label="Pemasukan Lainnya"
                value={formatRupiahCompact(d.totalPemasukanLainnyaTP)}
                subtext={formatRupiah(d.totalPemasukanLainnyaTP)}
                tone="teal"
                clickable={can('/pemasukan-lainnya')}
                onClick={() => onNavigate('/pemasukan-lainnya')}
              />
              <MetricCard
                label="Total Pengeluaran"
                value={formatRupiahCompact(d.totalPengeluaranTP)}
                subtext={formatRupiah(d.totalPengeluaranTP)}
                tone="rose"
                clickable={can('/pengeluaran')}
                onClick={() => onNavigate('/pengeluaran')}
              />
              <MetricCard
                label="Saldo Kas TP"
                value={formatRupiahCompact(d.saldoKasTP)}
                subtext={formatRupiah(d.saldoKasTP)}
                tone="indigo"
                clickable={can('/rekap-keuangan')}
                onClick={() => onNavigate('/rekap-keuangan')}
              />
            </div>

            {/* Status Tagihan Semester */}
            <div className="p-4 rounded-xl bg-surface border border-gray-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase text-primary">
                  Progress Pelunasan Tagihan Semester {semester}
                </span>
                <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                  {d.jumlahLunas}/{d.totalSiswaTagihan} Lunas ({d.rasioLunas}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-gray-200 rounded-full overflow-hidden">
                <div className="h-full bg-secondary rounded-full transition-all" style={{ width: `${d.rasioLunas}%` }} />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-xs">
                <div className="bg-white p-3 rounded-xl border border-gray-200">
                  <span className="text-gray-600 block">Belum Lunas</span>
                  <strong className="text-amber-800 text-sm tabular-nums">{d.jumlahBelumLunas} siswa</strong>
                </div>
                <div className="bg-white p-3 rounded-xl border border-gray-200">
                  <span className="text-gray-600 block">Belum Bayar</span>
                  <strong className="text-red-700 text-sm tabular-nums">{d.jumlahBelumBayar} siswa</strong>
                </div>
                <div className="bg-white p-3 rounded-xl border border-gray-200">
                  <span className="text-gray-600 block">Total Kekurangan</span>
                  <strong className="text-red-700 text-sm tabular-nums">{formatRupiahCompact(d.totalKekurangan)}</strong>
                </div>
                <div className="bg-white p-3 rounded-xl border border-gray-200">
                  <span className="text-gray-600 block">Kelebihan (Carry-over)</span>
                  <strong className="text-emerald-700 text-sm tabular-nums">{formatRupiahCompact(d.totalKelebihan)}</strong>
                </div>
              </div>
            </div>

            {d.recentTx?.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase text-gray-600 mb-2">Transaksi Terbaru (Non-Tagihan)</h4>
                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden bg-white">
                  {d.recentTx.map((tx) => (
                    <div key={tx.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {tx.tipe === 'masuk' ? (
                          <TrendingUp size={15} className="text-emerald-600 shrink-0" />
                        ) : (
                          <TrendingDown size={15} className="text-rose-600 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-bold text-gray-800 truncate">{tx.judul}</p>
                          <p className="text-gray-600 truncate">{tx.tanggal} • {tx.keterangan}</p>
                        </div>
                      </div>
                      <span className={`font-extrabold whitespace-nowrap ${tx.tipe === 'masuk' ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {tx.tipe === 'masuk' ? '+' : '-'}{formatRupiah(tx.nominal)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </RoleSectionCard>
        );
      }

      case 'bendahara_bos': {
        const d = rolesData.bendahara_bos;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Fokus Pos BOS Reguler, BOSDA & Pengganti Dana BOS (> 31 Agt) • TP ${tahunAjaran}`}
            badgeText={badgeText}
            icon={Landmark}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Pemasukan BOS', to: '/pemasukan-lainnya' },
              { label: 'Pengeluaran BOS', to: '/pengeluaran' },
              { label: 'Tagihan Siswa', to: '/tagihan-siswa' },
              { label: 'Rekap Keuangan', to: '/rekap-keuangan' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="BOS Reguler & BOSDA"
                value={formatRupiahCompact(d.totalPemasukanBos)}
                subtext={`Reguler: ${formatRupiahCompact(d.bosRegulerTotal)} • BOSDA: ${formatRupiahCompact(d.bosdaTotal)}`}
                tone="emerald"
                clickable={can('/pemasukan-lainnya')}
                onClick={() => onNavigate('/pemasukan-lainnya')}
              />
              <MetricCard
                label="Pengganti Dana BOS"
                value={formatRupiahCompact(d.totalPotensiPenggantiBos)}
                subtext={`${d.penggantiBosCount} siswa masuk > 31 Agt`}
                tone="amber"
                clickable={can('/tagihan-siswa')}
                onClick={() => onNavigate('/tagihan-siswa')}
              />
              <MetricCard
                label="Pengeluaran Pos BOS"
                value={formatRupiahCompact(d.totalPengeluaranBos)}
                subtext="Transaksi berketerangan BOS"
                tone="rose"
                clickable={can('/pengeluaran')}
                onClick={() => onNavigate('/pengeluaran')}
              />
              <MetricCard
                label="Estimasi Saldo Pos BOS"
                value={formatRupiahCompact(d.estimasiSaldoBos)}
                subtext={formatRupiah(d.estimasiSaldoBos)}
                tone="indigo"
                clickable={can('/rekap-keuangan')}
                onClick={() => onNavigate('/rekap-keuangan')}
              />
            </div>

            {d.bosReplacementStudents?.length > 0 && (
              <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs font-bold text-amber-800">
                  Siswa Terkena Pengganti Dana BOS (Masuk &gt; 31 Agustus)
                </div>
                <div className="divide-y divide-gray-100">
                  {d.bosReplacementStudents.map((s) => (
                    <div key={s.id} className="px-4 py-2.5 flex items-center justify-between text-xs bg-white">
                      <div>
                        <span className="font-bold text-[#1A1818]">{s.nama}</span>
                        <span className="text-gray-600 ml-2">({s.kelas} · Masuk: {s.tanggal_masuk})</span>
                      </div>
                      <span className="font-extrabold text-amber-800 tabular-nums">{formatRupiah(s.nominal)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {d.recentBosTx?.length > 0 ? (
              <div>
                <h4 className="text-xs font-bold uppercase text-gray-600 mb-2">Transaksi Pos BOS Terbaru</h4>
                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden bg-white">
                  {d.recentBosTx.map((tx) => (
                    <div key={tx.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white">
                      <div className="min-w-0">
                        <p className="font-bold text-[#1A1818] truncate">{tx.judul}</p>
                        <p className="text-gray-600 truncate">{tx.tanggal} · {tx.keterangan}</p>
                      </div>
                      <span className={`font-extrabold whitespace-nowrap tabular-nums ${tx.tipe === 'masuk' ? 'text-emerald-700' : 'text-red-700'}`}>
                        {tx.tipe === 'masuk' ? '+' : '-'}{formatRupiah(tx.nominal)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-gray-600 bg-surface px-4 py-3 rounded-xl border border-gray-200">
                Belum ada transaksi pemasukan/pengeluaran berketerangan BOS pada TP {tahunAjaran}. Gunakan sumber dana &ldquo;BOS Reguler/BOSDA&rdquo; di Pemasukan Lainnya atau sertakan kata &ldquo;BOS&rdquo; di keterangan Pengeluaran agar otomatis masuk pos ini.
              </p>
            )}
          </RoleSectionCard>
        );
      }

      case 'kurikulum': {
        const d = rolesData.kurikulum;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Kesiapan Akademik & Penilaian • TP ${tahunAjaran} Semester ${semester}`}
            badgeText={badgeText}
            icon={Target}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Jadwal Mengajar', to: '/jadwal-guru' },
              { label: 'Mata Pelajaran', to: '/mata-pelajaran' },
              { label: 'Tujuan Pembelajaran', to: '/tujuan-pembelajaran' },
              { label: 'Cetak Rapor', to: '/rapor-guru' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label={`KBM Hari ${d.todayDayName}`}
                value={`${d.jadwalHariIniCount} JP`}
                subtext={`Total ${d.totalJadwalMingguan} JP / minggu`}
                tone="indigo"
                clickable={can('/jadwal-guru')}
                onClick={() => onNavigate('/jadwal-guru')}
              />
              <MetricCard
                label="Tujuan Pembelajaran"
                value={d.totalTpAktif}
                subtext={`${d.tpMapelTercakup} mapel-tingkat terisi`}
                tone="blue"
                clickable={can('/tujuan-pembelajaran')}
                onClick={() => onNavigate('/tujuan-pembelajaran')}
              />
              <MetricCard
                label="Progress Input Nilai"
                value={`${d.persenNilai}%`}
                subtext={`${d.nilaiPairsTerisi} dari ${d.totalPembPairs} kelas-mapel`}
                tone={d.persenNilai >= 80 ? 'emerald' : 'amber'}
                clickable={can('/rapor-guru')}
                onClick={() => onNavigate('/rapor-guru')}
              />
              <MetricCard
                label="Mapel & Kegiatan"
                value={`${d.totalMapel} Mapel`}
                subtext={`Ngaji: ${d.totalKelasMengaji} • Ekskul: ${d.totalEkskul}`}
                tone="teal"
                clickable={can('/mata-pelajaran')}
                onClick={() => onNavigate('/mata-pelajaran')}
              />
            </div>
          </RoleSectionCard>
        );
      }

      case 'kesiswaan': {
        const d = rolesData.kesiswaan;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Pembinaan Siswa, Presensi & Kegiatan • TP ${tahunAjaran} Semester ${semester}`}
            badgeText={badgeText}
            icon={Users}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Data Siswa', to: '/data-siswa' },
              { label: 'Prestasi', to: '/prestasi' },
              { label: 'Ekstrakurikuler', to: '/ekstrakurikuler' },
              { label: 'Kokurikuler', to: '/kokurikuler' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Siswa Aktif"
                value={d.totalSiswa}
                subtext={`L: ${d.totalL} • P: ${d.totalP}`}
                tone="teal"
                clickable={can('/data-siswa')}
                onClick={() => onNavigate('/data-siswa')}
              />
              <MetricCard
                label="Absen Hari Ini"
                value={d.presensiHariIni.sakit + d.presensiHariIni.izin + d.presensiHariIni.alpha}
                subtext={`S: ${d.presensiHariIni.sakit} • I: ${d.presensiHariIni.izin} • A: ${d.presensiHariIni.alpha}`}
                tone="amber"
                clickable={can('/presensi-siswa')}
                onClick={() => onNavigate('/presensi-siswa')}
              />
              <MetricCard
                label="Alfa Semester Ini"
                value={d.presensiSemester.alpha}
                subtext={`Sakit: ${d.presensiSemester.sakit} • Izin: ${d.presensiSemester.izin} • Bolos: ${d.presensiSemester.bolos || 0}`}
                tone={d.presensiSemester.alpha > 0 ? 'rose' : 'emerald'}
              />
              <MetricCard
                label="Prestasi & Kegiatan"
                value={d.totalPrestasi}
                subtext={`Ekskul: ${d.totalEkskul} • Kokurikuler: ${d.totalKokurikuler}`}
                tone="purple"
                clickable={can('/prestasi')}
                onClick={() => onNavigate('/prestasi')}
              />
            </div>

            {d.topAlpha?.length > 0 && (
              <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 text-xs font-bold text-red-700">
                  Siswa Perlu Perhatian (Alpha Terbanyak Semester {semester})
                </div>
                <div className="divide-y divide-gray-100">
                  {d.topAlpha.map((s) => (
                    <div key={s.nipd || s.nama} className="px-4 py-2.5 flex items-center justify-between text-xs bg-white">
                      <span className="font-semibold text-[#1A1818]">{s.nama} <span className="text-gray-600 font-normal">({s.kelas})</span></span>
                      <span className="px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 font-bold">{s.count}x Alpha</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {d.showClassTable && (
              <ClassBreakdownTable classBreakdown={classBreakdown} totalSummary={totalSiswaSummary} />
            )}
          </RoleSectionCard>
        );
      }

      case 'tata_usaha': {
        const d = rolesData.tata_usaha;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle="Ringkasan Persuratan, Administrasi SPMB & Portal CMS"
            badgeText={badgeText}
            icon={Mail}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Surat Kepsek', to: '/surat-kepsek' },
              { label: 'Surat Kesiswaan', to: '/surat-kesiswaan' },
              { label: 'Kartu Siswa', to: '/kartu-siswa' },
              { label: 'Verifikasi PPDB', to: '/verifikasi-ppdb' },
              { label: 'Pengumuman', to: '/cms-pengumuman' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Total Arsip Surat"
                value={d.totalSurat}
                subtext={`Bulan ini: ${d.suratBulanIni} surat`}
                tone="amber"
                clickable={can('/surat-kepsek')}
                onClick={() => onNavigate('/surat-kepsek')}
              />
              <MetricCard
                label="Pendaftar SPMB"
                value={d.totalPpdb}
                subtext={`Menunggu verifikasi: ${d.ppdbMenunggu}`}
                tone="blue"
                clickable={can('/verifikasi-ppdb')}
                onClick={() => onNavigate('/verifikasi-ppdb')}
              />
              <MetricCard
                label="Pengumuman Aktif"
                value={d.pengumumanAktifCount}
                subtext="Tayang di portal"
                tone="emerald"
                clickable={can('/cms-pengumuman')}
                onClick={() => onNavigate('/cms-pengumuman')}
              />
              <MetricCard
                label="Foto Galeri CMS"
                value={d.galeriCount}
                subtext="Dokumentasi website"
                tone="purple"
                clickable={can('/cms-galeri')}
                onClick={() => onNavigate('/cms-galeri')}
              />
            </div>

            {d.recentSurat?.length > 0 && (
              <div className="rounded-xl border border-gray-200 overflow-hidden bg-white">
                <div className="px-4 py-2.5 bg-surface border-b border-gray-200 text-xs font-bold text-primary uppercase tracking-wider">
                  Surat Terbaru
                </div>
                <div className="divide-y divide-gray-100">
                  {d.recentSurat.map((sr) => (
                    <div key={sr.id} className="px-4 py-2.5 flex items-center justify-between text-xs bg-white">
                      <span className="font-semibold text-[#1A1818] truncate">{sr.jenis_surat || 'Surat'} · {sr.nama_pihak || '-'}</span>
                      <span className="text-gray-600 shrink-0 ml-2">{String(sr.created_at || '').slice(0, 10)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </RoleSectionCard>
        );
      }

      case 'wali_kelas': {
        const d = rolesData.wali_kelas;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Pembinaan Rombel & Kesiapan Rapor Semester ${semester}`}
            badgeText={badgeText}
            icon={Award}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Presensi Siswa', to: '/presensi-siswa' },
              { label: 'Catatan Wali', to: '/catatan-wali' },
              { label: 'Cetak Rapor', to: '/rapor-guru' },
              { label: 'Prestasi', to: '/prestasi' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Kelas Perwalian"
                value={d.classes.length > 0 ? d.classes.map((c) => c.nama_kelas).join(', ') : 'Belum Diatur'}
                subtext={`${d.totalSiswa} Siswa (L: ${d.totalL} • P: ${d.totalP})`}
                tone="purple"
              />
              <MetricCard
                label="Tidak Hadir Hari Ini"
                value={d.absenHariIni.length}
                subtext={d.absenHariIni.length === 0 ? 'Semua hadir / belum dicatat' : 'Sakit / Izin / Alpha'}
                tone={d.absenHariIni.length > 0 ? 'amber' : 'emerald'}
                clickable={can('/presensi-siswa')}
                onClick={() => onNavigate('/presensi-siswa')}
              />
              <MetricCard
                label="Catatan Wali Terisi"
                value={`${d.catatanTerisi}/${d.totalSiswa}`}
                subtext={`${d.persenCatatan}% siap rapor`}
                tone="indigo"
                clickable={can('/catatan-wali')}
                onClick={() => onNavigate('/catatan-wali')}
              />
              <MetricCard
                label="Mapel Sudah Dinilai"
                value={`${d.mapelSudahDinilai}/${d.totalMapel}`}
                subtext={`Semester ${semester}`}
                tone="blue"
                clickable={can('/rapor-guru')}
                onClick={() => onNavigate('/rapor-guru')}
              />
            </div>

            {d.absenHariIni?.length > 0 && (
              <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs font-bold text-amber-800">
                  Siswa Kelas Perwalian Tidak Hadir Hari Ini
                </div>
                <div className="divide-y divide-gray-100">
                  {d.absenHariIni.map((a, idx) => (
                    <div key={`${a.nipd}-${idx}`} className="px-4 py-2.5 flex items-center justify-between text-xs bg-white">
                      <span className="font-semibold text-[#1A1818]">{a.nama || a.nipd} ({a.kelas})</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold">{a.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </RoleSectionCard>
        );
      }

      case 'guru_mapel': {
        const d = rolesData.guru_mapel;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Jadwal Hari ${d.todayDayName} & Progress Penilaian Semester ${semester}`}
            badgeText={badgeText}
            icon={BookOpen}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Input Nilai', to: '/input-nilai' },
              { label: 'Tujuan Pembelajaran', to: '/tujuan-pembelajaran' },
              { label: 'Paket Soal CBT', to: '/cbt/bank-soal' },
              { label: 'Presensi Siswa', to: '/presensi-siswa' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Beban Mengajar"
                value={`${d.totalKelasDiajar} Kelas`}
                subtext={`${d.totalMapelDiampu} Mapel • ${d.totalJpMingguan} JP/mgg`}
                tone="rose"
              />
              <MetricCard
                label="Progress Nilai"
                value={`${d.persenNilaiTerisi}%`}
                subtext={`${d.nilaiPasanganTerisi}/${d.totalPasanganMengajar} kelas-mapel`}
                tone="indigo"
                clickable={can('/input-nilai')}
                onClick={() => onNavigate('/input-nilai')}
              />
              <MetricCard
                label="TP Aktif Mapel"
                value={d.tpMyCount}
                subtext={`Semester ${semester}`}
                tone="blue"
                clickable={can('/tujuan-pembelajaran')}
                onClick={() => onNavigate('/tujuan-pembelajaran')}
              />
              <MetricCard
                label="Paket Soal CBT"
                value={d.bankSoalMyCount}
                subtext="Bank soal tersedia"
                tone="teal"
                clickable={can('/cbt/bank-soal')}
                onClick={() => onNavigate('/cbt/bank-soal')}
              />
            </div>

            {/* Jadwal Mengajar Hari Ini */}
            <div className="rounded-xl border border-gray-200 overflow-hidden bg-white">
              <div className="px-4 py-2.5 bg-surface border-b border-gray-200 flex items-center justify-between">
                <span className="text-xs font-bold text-primary uppercase tracking-wider flex items-center gap-1.5">
                  <CalendarDays size={14} className="text-primary" aria-hidden="true" /> Jadwal Mengajar Hari {d.todayDayName}
                </span>
                <span className="text-xs font-semibold text-gray-600">{d.jadwalHariIni.length} sesi</span>
              </div>
              {d.jadwalHariIni.length === 0 ? (
                <p className="px-4 py-5 text-xs text-gray-600 text-center bg-white">
                  Tidak ada jadwal mengajar pada hari {d.todayDayName}.
                </p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {d.jadwalHariIni.map((slot) => (
                    <div
                      key={slot.id}
                      className={`px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                        slot.statusWaktu === 'berlangsung' ? 'bg-secondaryContainer/60' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="px-2.5 py-1 rounded-lg bg-primaryContainer text-primary font-bold tabular-nums">
                          {slot.waktu}
                        </span>
                        <div>
                          <p className="font-bold text-[#1A1818]">{slot.namaMapel}</p>
                          <p className="text-gray-600">Kelas {slot.namaKelas} · {slot.jamLabel}</p>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] uppercase ${
                          slot.statusWaktu === 'berlangsung'
                            ? 'bg-secondary text-primary'
                            : slot.statusWaktu === 'selesai'
                            ? 'bg-gray-100 text-gray-700'
                            : 'bg-primaryContainer text-primary'
                        }`}
                      >
                        {slot.statusWaktu === 'berlangsung' ? 'Sedang Berlangsung' : slot.statusWaktu === 'selesai' ? 'Selesai' : 'Berikutnya'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </RoleSectionCard>
        );
      }

      case 'guru_ngaji': {
        const d = rolesData.guru_ngaji;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle="Pembinaan Kelas Mengaji & Santri Binaan"
            badgeText={badgeText}
            icon={Book}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[{ label: 'Kelas Mengaji', to: '/kelas-mengaji' }]}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <MetricCard
                label="Kelompok Binaan"
                value={d.totalKelompok}
                subtext={`Dari ${d.totalSemuaKelompokSekolah} kelompok di sekolah`}
                tone="indigo"
                clickable={can('/kelas-mengaji')}
                onClick={() => onNavigate('/kelas-mengaji')}
              />
              <MetricCard
                label="Total Santri Binaan"
                value={d.totalSantriBinaan}
                subtext="Siswa aktif terdaftar"
                tone="emerald"
              />
            </div>

            {d.groups?.length > 0 ? (
              <div className="rounded-xl border border-gray-200 overflow-hidden bg-white">
                <div className="px-4 py-2.5 bg-surface border-b border-gray-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-primary uppercase tracking-wider">
                    Daftar Kelompok Binaan
                  </span>
                  <span className="text-xs font-semibold text-gray-600">{d.groups.length} kelompok</span>
                </div>
                <div className="divide-y divide-gray-100">
                  {d.groups.map((g) => (
                    <div key={g.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-[#1A1818] text-sm truncate">{g.nama_kelas}</p>
                        <p className="text-xs text-gray-600">Tingkat: {g.tingkat}</p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-secondaryContainer text-[#166534] font-bold text-xs whitespace-nowrap shrink-0">
                        {g.santriCount} Santri
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-gray-600 bg-surface px-4 py-3 rounded-xl border border-gray-200">
                Belum ada kelompok mengaji yang terhubung dengan nama {getSapaanPegawai()} di menu Kelas Mengaji.
              </p>
            )}
          </RoleSectionCard>
        );
      }

      case 'panitia_ujian': {
        const d = rolesData.panitia_ujian;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Operasional Ujian CBT & Asesmen • TP ${tahunAjaran} Semester ${semester}`}
            badgeText={badgeText}
            icon={MonitorCheck}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'SOP Ujian', to: '/cbt/sop-ujian' },
              { label: 'Jadwal Ujian', to: '/cbt/jadwal' },
              { label: 'Paket Soal', to: '/cbt/bank-soal' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Status SOP & Tatib"
                value={d.sop ? (d.sop.is_approved ? 'Disetujui' : 'Menunggu') : 'Belum Ada'}
                subtext={d.sop ? `${d.sop.jenis_ujian || 'CBT'} • Tatib: ${d.sop.is_tata_tertib_approved ? 'Disetujui' : 'Belum'}` : 'Atur di menu SOP'}
                tone={d.sop?.is_approved ? 'emerald' : 'amber'}
                clickable={can('/cbt/sop-ujian')}
                onClick={() => onNavigate('/cbt/sop-ujian')}
              />
              <MetricCard
                label="Bank Soal Siap"
                value={d.totalBankSoalSiap}
                subtext={`Total ${d.totalBankSoalSemua} paket soal`}
                tone="blue"
                clickable={can('/cbt/bank-soal')}
                onClick={() => onNavigate('/cbt/bank-soal')}
              />
              <MetricCard
                label="Jadwal Ujian"
                value={d.totalJadwalUjian}
                subtext={`Hari ini: ${d.jadwalHariIniCount} jadwal`}
                tone="indigo"
                clickable={can('/cbt/jadwal')}
                onClick={() => onNavigate('/cbt/jadwal')}
              />
              <MetricCard
                label="Sesi Peserta CBT"
                value={d.sesi.selesai}
                subtext={`Mengerjakan: ${d.sesi.mengerjakan} • Diblokir: ${d.sesi.diblokir}`}
                tone={d.sesi.diblokir > 0 ? 'rose' : 'teal'}
              />
            </div>

            {d.jadwalMendatang?.length > 0 && (
              <div className="rounded-xl border border-gray-200 overflow-hidden bg-white">
                <div className="px-4 py-2.5 bg-surface border-b border-gray-200 text-xs font-bold text-primary uppercase tracking-wider">
                  Jadwal Ujian CBT Terdekat
                </div>
                <div className="divide-y divide-gray-100">
                  {d.jadwalMendatang.map((j) => (
                    <div key={j.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white">
                      <div>
                        <span className="font-bold text-[#1A1818]">{j.nama_ujian}</span>
                        <span className="ml-2 px-2 py-0.5 rounded-full bg-primaryContainer text-primary font-bold text-[10px]">{j.jenis_ujian || 'CBT'}</span>
                      </div>
                      <span className="text-gray-600">
                        {j.tanggal_ujian} · {String(j.jam_mulai || '').slice(0, 5)} - {String(j.jam_selesai || '').slice(0, 5)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </RoleSectionCard>
        );
      }

      case 'panitia_spmb': {
        const d = rolesData.panitia_spmb;
        if (!d) return null;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle="Penerimaan Murid Baru (SPMB / PPDB)"
            badgeText={badgeText}
            icon={UserPlus}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Pendaftaran SPMB', to: '/admin/pendaftaran-spmb' },
              { label: 'Verifikasi PPDB', to: '/verifikasi-ppdb' },
            ]}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Total Pendaftar"
                value={d.total}
                subtext={`L: ${d.lakiLaki} • P: ${d.perempuan}`}
                tone="blue"
                clickable={can('/admin/pendaftaran-spmb')}
                onClick={() => onNavigate('/admin/pendaftaran-spmb')}
              />
              <MetricCard
                label="Menunggu Verifikasi"
                value={d.menunggu}
                subtext="Perlu segera ditinjau"
                tone={d.menunggu > 0 ? 'amber' : 'emerald'}
                clickable={can('/verifikasi-ppdb')}
                onClick={() => onNavigate('/verifikasi-ppdb')}
              />
              <MetricCard label="Diterima / Valid" value={d.diterima} subtext="Sudah diverifikasi" tone="emerald" />
              <MetricCard label="Ditolak" value={d.ditolak} subtext="Tidak lolos berkas" tone="rose" />
            </div>

            {d.recentMenunggu?.length > 0 && (
              <div className="rounded-xl border border-gray-200 overflow-hidden bg-white">
                <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs font-bold text-amber-800">
                  Pendaftar Terbaru Menunggu Verifikasi
                </div>
                <div className="divide-y divide-gray-100">
                  {d.recentMenunggu.map((p) => (
                    <div key={p.id} className="px-4 py-2.5 flex items-center justify-between text-xs bg-white">
                      <span className="font-semibold text-[#1A1818]">{p.nama || p.nama_lengkap || 'Calon Siswa'}</span>
                      <span className="text-gray-600">{String(p.created_at || '').slice(0, 10)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </RoleSectionCard>
        );
      }

      default:
        return (
          <RoleSectionCard
            key={`${role.key}-${role.label}`}
            title={role.label}
            subtitle="Gunakan menu di sidebar untuk mengakses fitur jabatan ini."
            badgeText={badgeText}
            icon={FileCheck}
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
          >
            <p className="text-xs text-gray-500">
              Belum ada metrik khusus untuk jabatan <strong>{role.label}</strong>.
            </p>
          </RoleSectionCard>
        );
    }
  };

  return (
    <div className="space-y-5">
      {orderedRoles.map((role, idx) => {
        const sectionId = `role-section-${role.key}-${idx}`;
        const ctxValue = {
          sectionId,
          isHighlighted: highlightedRoleId === sectionId,
          expandSignal: expandTarget?.id === sectionId ? expandTarget.seq : 0,
        };
        return (
          <RoleSectionItemContext.Provider key={sectionId} value={ctxValue}>
            {renderRoleSection(role)}
          </RoleSectionItemContext.Provider>
        );
      })}
    </div>
  );
}
