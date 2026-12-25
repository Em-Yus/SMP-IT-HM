import React, { useState, useMemo, useEffect, useContext, createContext } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import {
  ChevronDown,
  ChevronUp,
  Users,
  School,
  Building2,
  Wallet,
  Award,
  BookOpen,
  Clock,
  CalendarDays,
  Mail,
  ShieldCheck,
  Target,
  UserPlus,
  Book,
  MonitorCheck,
  ArrowUpRight,
  Landmark,
  FileCheck,
  Filter,
  Check,
  RotateCcw,
} from 'lucide-react-native';
import {
  OrderedRole,
  WEB_TO_MOBILE_ROUTE,
  canAccessRoute,
  formatRupiah,
  formatRupiahCompact,
} from '../../utils/dashboardHelper';
import { getSapaanPegawai } from '../../utils/sapaanHelper';

interface RoleDashboardSectionsProps {
  orderedRoles: OrderedRole[];
  rolesData: Record<string, any>;
  classBreakdown: { nama_kelas: string; lk: number; pr: number; total: number }[];
  totalSiswaSummary?: { total: number; lk: number; pr: number };
  allowedPermissions: string[];
  tahunAjaran: string;
  semester: string;
  onNavigate: (mobileRoute: string) => void;
  highlightedRoleId?: string | null;
  expandTarget?: { id: string; seq: number } | null;
  onSectionLayout?: (sectionId: string, y: number) => void;
}

const RoleSectionItemContext = createContext<{
  isHighlighted: boolean;
  expandSignal: number;
}>({
  isHighlighted: false,
  expandSignal: 0,
});

function RoleSectionCard({
  title,
  subtitle,
  badgeText,
  icon: Icon,
  accentColor = '#1E257F',
  accentBg = '#eef2ff',
  shortcuts = [],
  allowedPermissions = [],
  onNavigate,
  children,
}: {
  title: string;
  subtitle?: string;
  badgeText?: string;
  icon: any;
  accentColor?: string;
  accentBg?: string;
  shortcuts?: { label: string; to: string }[];
  allowedPermissions: string[];
  onNavigate: (mobileRoute: string) => void;
  children: React.ReactNode;
}) {
  const { isHighlighted, expandSignal } = useContext(RoleSectionItemContext);
  const [isOpen, setIsOpen] = useState(true);
  const visibleShortcuts = shortcuts.filter(
    (s) => canAccessRoute(allowedPermissions, s.to) && WEB_TO_MOBILE_ROUTE[s.to]
  );

  useEffect(() => {
    if (expandSignal > 0) {
      setIsOpen(true);
    }
  }, [expandSignal]);

  return (
    <View style={[styles.sectionCard, isHighlighted && styles.sectionCardHighlighted]}>
      <TouchableOpacity
        style={styles.sectionHeader}
        onPress={() => setIsOpen((prev) => !prev)}
        activeOpacity={0.8}
      >
        <View style={[styles.sectionIconBox, { backgroundColor: '#ECEEFF' }]}>
          <Icon size={18} color="#1E257F" />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle} numberOfLines={1}>
              {title}
            </Text>
            {badgeText && (
              <View
                style={[
                  styles.roleTag,
                  badgeText === 'Utama'
                    ? { backgroundColor: '#84D43F' }
                    : { backgroundColor: '#ECEEFF' },
                ]}
              >
                <Text style={[styles.roleTagText, { color: '#1E257F' }]}>
                  {badgeText}
                </Text>
              </View>
            )}
          </View>
          {subtitle && (
            <Text style={styles.sectionSubtitle} numberOfLines={2}>
              {subtitle}
            </Text>
          )}
        </View>
        <View style={styles.chevronBtn}>
          {isOpen ? <ChevronUp size={18} color="#475569" /> : <ChevronDown size={18} color="#475569" />}
        </View>
      </TouchableOpacity>

      {isOpen && (
        <View style={styles.sectionBody}>
          {children}

          {visibleShortcuts.length > 0 && (
            <View style={styles.shortcutRow}>
              {visibleShortcuts.map((sc) => (
                <TouchableOpacity
                  key={sc.to}
                  style={styles.shortcutBtn}
                  onPress={() => onNavigate(WEB_TO_MOBILE_ROUTE[sc.to])}
                  activeOpacity={0.8}
                >
                  <Text style={styles.shortcutText}>{sc.label}</Text>
                  <ArrowUpRight size={12} color="#1E257F" />
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function resolveSemanticValueColor(rawColor: string): { value: string; dot: string } {
  const c = (rawColor || '').toLowerCase();
  if (c === '#047857' || c === '#0f766e') return { value: '#047857', dot: '#059669' };
  if (c === '#b45309' || c === '#92400e') return { value: '#92400E', dot: '#D97706' };
  if (c === '#be123c' || c === '#b91c1c') return { value: '#B91C1C', dot: '#DC2626' };
  return { value: '#1E257F', dot: '#1E257F' };
}

function MetricBox({
  label,
  value,
  subtext,
  textColor = '#1E257F',
  onPress,
}: {
  label: string;
  value: string | number;
  subtext?: string;
  bg?: string;
  border?: string;
  textColor?: string;
  onPress?: () => void;
}) {
  const Wrapper: any = onPress ? TouchableOpacity : View;
  const sem = resolveSemanticValueColor(textColor);
  return (
    <Wrapper
      style={styles.metricBox}
      onPress={onPress}
      activeOpacity={0.8}
    >
      <View style={styles.metricTopRow}>
        <View style={styles.metricLabelWrap}>
          <View style={[styles.metricDot, { backgroundColor: sem.dot }]} />
          <Text style={styles.metricLabel} numberOfLines={1}>
            {label}
          </Text>
        </View>
        {onPress && <ArrowUpRight size={13} color="#1E257F" />}
      </View>
      <Text style={[styles.metricValue, { color: sem.value }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {subtext ? (
        <Text style={styles.metricSub} numberOfLines={2}>
          {subtext}
        </Text>
      ) : null}
    </Wrapper>
  );
}

function ClassBreakdownMiniTable({
  classBreakdown,
  totalSummary,
}: {
  classBreakdown: { nama_kelas: string; lk: number; pr: number; total: number }[];
  totalSummary?: { total: number; lk: number; pr: number };
}) {
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);

  const validSelected = useMemo(() => {
    const validSet = new Set((classBreakdown || []).map((c) => c.nama_kelas));
    return selectedClasses.filter((name) => validSet.has(name));
  }, [selectedClasses, classBreakdown]);

  const isFiltered = validSelected.length > 0 && validSelected.length < (classBreakdown?.length || 0);

  const displayedClasses = useMemo(() => {
    if (!isFiltered) return classBreakdown || [];
    const selectedSet = new Set(validSelected);
    return (classBreakdown || []).filter((cls) => selectedSet.has(cls.nama_kelas));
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

  const toggleClass = (namaKelas: string) => {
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
    <View style={styles.miniTableBox}>
      <View style={styles.miniTableHeader}>
        <Text style={styles.miniTableTitle}>Rincian Siswa Aktif per Kelas (L / P)</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={[styles.miniTableMeta, isFiltered && { color: '#1E257F' }]}>
            {isFiltered
              ? `${displayedClasses.length}/${classBreakdown.length} Rombel`
              : `${classBreakdown.length} Rombel`}
          </Text>
          {isFiltered && (
            <TouchableOpacity
              onPress={() => setSelectedClasses([])}
              style={styles.classFilterResetBtn}
              activeOpacity={0.75}
            >
              <RotateCcw size={10} color="#be123c" />
              <Text style={styles.classFilterResetText}>Reset</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Filter Multi-Pilih Kelas (Bisa digeser horizontal) */}
      {classBreakdown.length > 1 && (
        <View style={styles.classFilterBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.classFilterScroll}
          >
            <View style={styles.classFilterLabelWrap}>
              <Filter size={11} color="#1E257F" />
            </View>
            <TouchableOpacity
              onPress={() => setSelectedClasses([])}
              style={[styles.classFilterChip, !isFiltered && styles.classFilterChipActive]}
              activeOpacity={0.75}
            >
              {!isFiltered && <Check size={11} color="#ffffff" />}
              <Text style={[styles.classFilterChipText, !isFiltered && styles.classFilterChipTextActive]}>
                Semua
              </Text>
            </TouchableOpacity>
            {classBreakdown.map((cls) => {
              const isSelected = validSelected.includes(cls.nama_kelas);
              return (
                <TouchableOpacity
                  key={cls.nama_kelas}
                  onPress={() => toggleClass(cls.nama_kelas)}
                  style={[styles.classFilterChip, isSelected && styles.classFilterChipActive]}
                  activeOpacity={0.75}
                >
                  {isSelected && <Check size={11} color="#ffffff" />}
                  <Text style={[styles.classFilterChipText, isSelected && styles.classFilterChipTextActive]}>
                    {cls.nama_kelas}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      <View style={styles.tableHeadRow}>
        <Text style={[styles.th, { flex: 1 }]}>Kelas</Text>
        <Text style={[styles.th, { width: 42, textAlign: 'center' }]}>L</Text>
        <Text style={[styles.th, { width: 42, textAlign: 'center' }]}>P</Text>
        <Text style={[styles.th, { width: 50, textAlign: 'right' }]}>Total</Text>
      </View>
      {displayedClasses.map((cls) => (
        <View key={cls.nama_kelas} style={styles.tableRow}>
          <Text style={[styles.td, { flex: 1, fontWeight: '600', color: '#1f2937' }]}>
            {cls.nama_kelas}
          </Text>
          <Text style={[styles.td, { width: 42, textAlign: 'center', color: '#1d4ed8', fontWeight: '600' }]}>
            {cls.lk}
          </Text>
          <Text style={[styles.td, { width: 42, textAlign: 'center', color: '#e11d48', fontWeight: '600' }]}>
            {cls.pr}
          </Text>
          <Text style={[styles.td, { width: 50, textAlign: 'right', color: '#1E257F', fontWeight: 'bold' }]}>
            {cls.total}
          </Text>
        </View>
      ))}
      {activeSummary && (
        <View style={styles.tableFootRow}>
          <Text style={[styles.tf, { flex: 1, color: '#1E257F' }]}>
            {isFiltered ? `TERPILIH (${displayedClasses.length} KELAS)` : 'KESELURUHAN'}
          </Text>
          <Text style={[styles.tf, { width: 42, textAlign: 'center', color: '#1d4ed8' }]}>
            {activeSummary.lk}
          </Text>
          <Text style={[styles.tf, { width: 42, textAlign: 'center', color: '#e11d48' }]}>
            {activeSummary.pr}
          </Text>
          <Text style={[styles.tf, { width: 50, textAlign: 'right', color: '#1E257F' }]}>
            {activeSummary.total}
          </Text>
        </View>
      )}
    </View>
  );
}

export default function RoleDashboardSections({
  orderedRoles,
  rolesData,
  classBreakdown,
  totalSiswaSummary,
  allowedPermissions,
  tahunAjaran,
  semester,
  onNavigate,
  highlightedRoleId = null,
  expandTarget = null,
  onSectionLayout,
}: RoleDashboardSectionsProps) {
  const pressIfAllowed = (webRoute: string) => {
    if (canAccessRoute(allowedPermissions, webRoute) && WEB_TO_MOBILE_ROUTE[webRoute]) {
      return () => onNavigate(WEB_TO_MOBILE_ROUTE[webRoute]);
    }
    return undefined;
  };

  const renderSection = (role: OrderedRole) => {
    const badgeText = role.isPrimary ? 'Utama' : 'Tambahan';

    switch (role.key) {
      case 'kepsek': {
        const d = rolesData.kepsek;
        if (!d) return null;
        const fin = d.finance;
        return (
          <RoleSectionCard
            key={role.key}
            title={role.label}
            subtitle={`Pemantauan Eksekutif • TP ${tahunAjaran} Sem. ${semester}`}
            badgeText={badgeText}
            icon={Landmark}
            accentColor="#1E257F"
            accentBg="#eef2ff"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Tagihan', to: '/tagihan-siswa' },
              { label: 'Rekap Keuangan', to: '/rekap-keuangan' },
              { label: 'Data Siswa', to: '/data-siswa' },
              { label: 'SOP CBT', to: '/cbt/sop-ujian' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Siswa Aktif"
                value={d.totalSiswa}
                subtext={`L: ${d.totalL} • P: ${d.totalP}`}
                onPress={pressIfAllowed('/data-siswa')}
              />
              <MetricBox
                label="Pegawai Aktif"
                value={d.totalGuru}
                subtext={`Hadir: ${d.presensiGuru.hadir} • Belum: ${d.presensiGuru.belumPresensi}`}
                bg="#ecfdf5"
                border="#a7f3d0"
                textColor="#047857"
                onPress={pressIfAllowed('/presensi-guru')}
              />
              <MetricBox
                label="Rombel"
                value={d.totalKelas}
                subtext={`Absen siswa: S ${d.presensiSiswa.sakit} I ${d.presensiSiswa.izin} A ${d.presensiSiswa.alpha}`}
                bg="#eff6ff"
                border="#bfdbfe"
                textColor="#1d4ed8"
              />
              <MetricBox
                label="SOP CBT"
                value={d.cbtSop ? (d.cbtSop.is_approved ? 'Disetujui' : 'Menunggu') : 'Belum Ada'}
                subtext={d.cbtSop ? `${d.cbtSop.jenis_ujian || 'CBT'}` : 'Belum ada SOP'}
                bg={d.cbtSop?.is_approved ? '#f0fdfa' : '#fffbeb'}
                border={d.cbtSop?.is_approved ? '#99f6e4' : '#fde68a'}
                textColor={d.cbtSop?.is_approved ? '#0f766e' : '#b45309'}
                onPress={pressIfAllowed('/cbt/sop-ujian')}
              />
            </View>

            {fin && (
              <View style={styles.highlightBox}>
                <Text style={styles.highlightTitle}>Rekap Keuangan & Tagihan Sem. {semester}</Text>
                <View style={styles.metricGrid}>
                  <MetricBox
                    label="Total Masuk"
                    value={formatRupiahCompact(fin.totalPemasukanTP)}
                    bg="#ecfdf5"
                    border="#a7f3d0"
                    textColor="#047857"
                    onPress={pressIfAllowed('/rekap-keuangan')}
                  />
                  <MetricBox
                    label="Saldo Kas"
                    value={formatRupiahCompact(fin.saldoKasTP)}
                    subtext={`Keluar: ${formatRupiahCompact(fin.totalPengeluaranTP)}`}
                    bg="#eef2ff"
                    border="#c7d2fe"
                    textColor="#1E257F"
                    onPress={pressIfAllowed('/rekap-keuangan')}
                  />
                  <MetricBox
                    label="Lunas Sem."
                    value={`${fin.jumlahLunas} (${fin.rasioLunas}%)`}
                    subtext={`Belum: ${fin.jumlahBelumLunas + fin.jumlahBelumBayar} siswa`}
                    bg="#fffbeb"
                    border="#fde68a"
                    textColor="#b45309"
                    onPress={pressIfAllowed('/tagihan-siswa')}
                  />
                  <MetricBox
                    label="Total Kurang"
                    value={formatRupiahCompact(fin.totalKekurangan)}
                    bg="#fff1f2"
                    border="#fecdd3"
                    textColor="#be123c"
                    onPress={pressIfAllowed('/tagihan-siswa')}
                  />
                </View>
              </View>
            )}

            {d.showClassTable && (
              <ClassBreakdownMiniTable classBreakdown={classBreakdown} totalSummary={totalSiswaSummary} />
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
            subtitle="Statistik Master Data & Kelengkapan VerVal"
            badgeText={badgeText}
            icon={Building2}
            accentColor="#1d4ed8"
            accentBg="#eff6ff"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Data Siswa', to: '/data-siswa' },
              { label: 'VerVal', to: '/verval-daposis' },
              { label: 'Pegawai', to: '/data-pegawai' },
              { label: 'Pengumuman', to: '/cms-pengumuman' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Siswa Aktif"
                value={d.totalSiswaAktif}
                subtext={`L: ${d.totalL} • P: ${d.totalP}`}
                bg="#eff6ff"
                border="#bfdbfe"
                textColor="#1d4ed8"
                onPress={pressIfAllowed('/data-siswa')}
              />
              <MetricBox
                label="Pegawai Aktif"
                value={d.totalGuruAktif}
                subtext={`Nonaktif: ${d.totalGuruNonaktif}`}
                bg="#ecfdf5"
                border="#a7f3d0"
                textColor="#047857"
                onPress={pressIfAllowed('/data-pegawai')}
              />
              <MetricBox
                label="Kelas / Ruang"
                value={`${d.totalKelas} / ${d.totalRuang}`}
                subtext={`${d.totalMapel} Mapel`}
                bg="#fffbeb"
                border="#fde68a"
                textColor="#b45309"
                onPress={pressIfAllowed('/data-kelas')}
              />
              <MetricBox
                label="Perangkat Push"
                value={d.pushTokenCount}
                subtext="Token aktif"
                bg="#faf5ff"
                border="#e9d5ff"
                textColor="#7e22ce"
              />
            </View>

            <View style={styles.progressCard}>
              <View style={styles.progressHeader}>
                <Text style={styles.progressLabel}>Kelengkapan VerVal Siswa</Text>
                <Text style={styles.progressValue}>{d.verval.persenLengkap}%</Text>
              </View>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${d.verval.persenLengkap}%` }]} />
              </View>
              <Text style={styles.progressMeta}>
                NIK kosong: {d.verval.missingNik} • NISN kosong: {d.verval.missingNisn} • NIPD kosong: {d.verval.missingNipd}
              </Text>
            </View>

            {d.showClassTable && (
              <ClassBreakdownMiniTable classBreakdown={classBreakdown} totalSummary={totalSiswaSummary} />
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
            subtitle={`Rekap Kas & Tagihan Sem. ${semester} • TP ${tahunAjaran}`}
            badgeText={badgeText}
            icon={Wallet}
            accentColor="#047857"
            accentBg="#ecfdf5"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Biaya Mutu', to: '/input-biaya-pengembangan-mutu' },
              { label: 'Tagihan', to: '/tagihan-siswa' },
              { label: 'Pengeluaran', to: '/pengeluaran' },
              { label: 'Rekap Keuangan', to: '/rekap-keuangan' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Masuk Tagihan"
                value={formatRupiahCompact(d.totalPemasukanSiswaTP)}
                bg="#ecfdf5"
                border="#a7f3d0"
                textColor="#047857"
                onPress={pressIfAllowed('/tagihan-siswa')}
              />
              <MetricBox
                label="Masuk Lainnya"
                value={formatRupiahCompact(d.totalPemasukanLainnyaTP)}
                bg="#f0fdfa"
                border="#99f6e4"
                textColor="#0f766e"
                onPress={pressIfAllowed('/pemasukan-lainnya')}
              />
              <MetricBox
                label="Pengeluaran"
                value={formatRupiahCompact(d.totalPengeluaranTP)}
                bg="#fff1f2"
                border="#fecdd3"
                textColor="#be123c"
                onPress={pressIfAllowed('/pengeluaran')}
              />
              <MetricBox
                label="Saldo Kas TP"
                value={formatRupiahCompact(d.saldoKasTP)}
                bg="#eef2ff"
                border="#c7d2fe"
                textColor="#1E257F"
                onPress={pressIfAllowed('/rekap-keuangan')}
              />
            </View>

            <View style={styles.progressCard}>
              <View style={styles.progressHeader}>
                <Text style={styles.progressLabel}>Pelunasan Semester {semester}</Text>
                <Text style={[styles.progressValue, { color: '#047857' }]}>
                  {d.jumlahLunas}/{d.totalSiswaTagihan} ({d.rasioLunas}%)
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${d.rasioLunas}%`, backgroundColor: '#84D43F' }]} />
              </View>
              <Text style={styles.progressMeta}>
                Kurang: {formatRupiahCompact(d.totalKekurangan)} • Lebih: {formatRupiahCompact(d.totalKelebihan)}
              </Text>
            </View>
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
            subtitle={`Fokus Pos BOS & Pengganti Dana BOS (> 31 Agt) • TP ${tahunAjaran}`}
            badgeText={badgeText}
            icon={Landmark}
            accentColor="#0f766e"
            accentBg="#f0fdfa"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Pemasukan BOS', to: '/pemasukan-lainnya' },
              { label: 'Pengeluaran', to: '/pengeluaran' },
              { label: 'Tagihan', to: '/tagihan-siswa' },
              { label: 'Rekap', to: '/rekap-keuangan' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="BOS Reg. & BOSDA"
                value={formatRupiahCompact(d.totalPemasukanBos)}
                subtext={`Reg: ${formatRupiahCompact(d.bosRegulerTotal)} • BOSDA: ${formatRupiahCompact(d.bosdaTotal)}`}
                bg="#ecfdf5"
                border="#a7f3d0"
                textColor="#047857"
                onPress={pressIfAllowed('/pemasukan-lainnya')}
              />
              <MetricBox
                label="Pengganti BOS"
                value={formatRupiahCompact(d.totalPotensiPenggantiBos)}
                subtext={`${d.penggantiBosCount} siswa > 31 Agt`}
                bg="#fffbeb"
                border="#fde68a"
                textColor="#b45309"
                onPress={pressIfAllowed('/tagihan-siswa')}
              />
              <MetricBox
                label="Keluar Pos BOS"
                value={formatRupiahCompact(d.totalPengeluaranBos)}
                subtext="Keterangan BOS"
                bg="#fff1f2"
                border="#fecdd3"
                textColor="#be123c"
                onPress={pressIfAllowed('/pengeluaran')}
              />
              <MetricBox
                label="Est. Saldo BOS"
                value={formatRupiahCompact(d.estimasiSaldoBos)}
                bg="#eef2ff"
                border="#c7d2fe"
                textColor="#1E257F"
                onPress={pressIfAllowed('/rekap-keuangan')}
              />
            </View>

            {d.bosReplacementStudents?.length > 0 && (
              <View style={styles.listBox}>
                <Text style={styles.listBoxHeader}>Siswa Kena Pengganti Dana BOS (&gt; 31 Agt)</Text>
                {d.bosReplacementStudents.map((s: any) => (
                  <View key={s.id} style={styles.listRow}>
                    <Text style={styles.listRowLeft} numberOfLines={1}>
                      {s.nama} ({s.kelas})
                    </Text>
                    <Text style={[styles.listRowRight, { color: '#b45309' }]}>
                      {formatRupiah(s.nominal)}
                    </Text>
                  </View>
                ))}
              </View>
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
            subtitle={`Akademik & Penilaian • TP ${tahunAjaran} Sem. ${semester}`}
            badgeText={badgeText}
            icon={Target}
            accentColor="#4338ca"
            accentBg="#eef2ff"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Jadwal', to: '/jadwal-guru' },
              { label: 'Mapel', to: '/mata-pelajaran' },
              { label: 'TP', to: '/tujuan-pembelajaran' },
              { label: 'Rapor', to: '/rapor-guru' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label={`KBM ${d.todayDayName}`}
                value={`${d.jadwalHariIniCount} JP`}
                subtext={`${d.totalJadwalMingguan} JP / minggu`}
                onPress={pressIfAllowed('/jadwal-guru')}
              />
              <MetricBox
                label="TP Aktif"
                value={d.totalTpAktif}
                subtext={`${d.tpMapelTercakup} mapel-tingkat`}
                bg="#eff6ff"
                border="#bfdbfe"
                textColor="#1d4ed8"
                onPress={pressIfAllowed('/tujuan-pembelajaran')}
              />
              <MetricBox
                label="Input Nilai"
                value={`${d.persenNilai}%`}
                subtext={`${d.nilaiPairsTerisi}/${d.totalPembPairs} kelas-mapel`}
                bg="#ecfdf5"
                border="#a7f3d0"
                textColor="#047857"
              />
              <MetricBox
                label="Mapel & Kegiatan"
                value={`${d.totalMapel} Mapel`}
                subtext={`Ngaji: ${d.totalKelasMengaji} • Ekskul: ${d.totalEkskul}`}
                bg="#f0fdfa"
                border="#99f6e4"
                textColor="#0f766e"
              />
            </View>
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
            subtitle={`Siswa, Presensi & Kegiatan • Sem. ${semester}`}
            badgeText={badgeText}
            icon={Users}
            accentColor="#0f766e"
            accentBg="#f0fdfa"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Data Siswa', to: '/data-siswa' },
              { label: 'Prestasi', to: '/prestasi' },
              { label: 'Ekskul', to: '/ekstrakurikuler' },
              { label: 'Kokurikuler', to: '/kokurikuler' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Siswa Aktif"
                value={d.totalSiswa}
                subtext={`L: ${d.totalL} • P: ${d.totalP}`}
                bg="#f0fdfa"
                border="#99f6e4"
                textColor="#0f766e"
                onPress={pressIfAllowed('/data-siswa')}
              />
              <MetricBox
                label="Absen Hari Ini"
                value={d.presensiHariIni.sakit + d.presensiHariIni.izin + d.presensiHariIni.alpha}
                subtext={`S:${d.presensiHariIni.sakit} I:${d.presensiHariIni.izin} A:${d.presensiHariIni.alpha}`}
                bg="#fffbeb"
                border="#fde68a"
                textColor="#b45309"
              />
              <MetricBox
                label="Alfa Semester"
                value={d.presensiSemester.alpha}
                subtext={`S:${d.presensiSemester.sakit} • I:${d.presensiSemester.izin} • B:${d.presensiSemester.bolos || 0}`}
                bg="#fff1f2"
                border="#fecdd3"
                textColor="#be123c"
              />
              <MetricBox
                label="Prestasi"
                value={d.totalPrestasi}
                subtext={`Ekskul: ${d.totalEkskul} • Koku: ${d.totalKokurikuler}`}
                bg="#faf5ff"
                border="#e9d5ff"
                textColor="#7e22ce"
                onPress={pressIfAllowed('/prestasi')}
              />
            </View>

            {d.topAlpha?.length > 0 && (
              <View style={styles.listBox}>
                <Text style={[styles.listBoxHeader, { color: '#be123c' }]}>Alpha Terbanyak Semester Ini</Text>
                {d.topAlpha.map((s: any) => (
                  <View key={s.nipd || s.nama} style={styles.listRow}>
                    <Text style={styles.listRowLeft} numberOfLines={1}>{s.nama} ({s.kelas})</Text>
                    <Text style={[styles.listRowRight, { color: '#be123c' }]}>{s.count}x Alpha</Text>
                  </View>
                ))}
              </View>
            )}

            {d.showClassTable && (
              <ClassBreakdownMiniTable classBreakdown={classBreakdown} totalSummary={totalSiswaSummary} />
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
            subtitle="Persuratan, SPMB & Portal CMS"
            badgeText={badgeText}
            icon={Mail}
            accentColor="#b45309"
            accentBg="#fffbeb"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Data Surat', to: '/data-surat' },
              { label: 'Verifikasi PPDB', to: '/verifikasi-ppdb' },
              { label: 'Pengumuman', to: '/cms-pengumuman' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Arsip Surat"
                value={d.totalSurat}
                subtext={`Bulan ini: ${d.suratBulanIni}`}
                bg="#fffbeb"
                border="#fde68a"
                textColor="#b45309"
              />
              <MetricBox
                label="Pendaftar SPMB"
                value={d.totalPpdb}
                subtext={`Menunggu: ${d.ppdbMenunggu}`}
                bg="#eff6ff"
                border="#bfdbfe"
                textColor="#1d4ed8"
                onPress={pressIfAllowed('/verifikasi-ppdb')}
              />
              <MetricBox
                label="Pengumuman Aktif"
                value={d.pengumumanAktifCount}
                bg="#ecfdf5"
                border="#a7f3d0"
                textColor="#047857"
                onPress={pressIfAllowed('/cms-pengumuman')}
              />
              <MetricBox
                label="Galeri CMS"
                value={d.galeriCount}
                bg="#faf5ff"
                border="#e9d5ff"
                textColor="#7e22ce"
                onPress={pressIfAllowed('/cms-galeri')}
              />
            </View>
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
            subtitle={`Pembinaan Rombel & Kesiapan Rapor Sem. ${semester}`}
            badgeText={badgeText}
            icon={Award}
            accentColor="#7e22ce"
            accentBg="#faf5ff"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Presensi', to: '/presensi-siswa' },
              { label: 'Catatan Wali', to: '/catatan-wali' },
              { label: 'Cetak Rapor', to: '/rapor-guru' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Kelas Perwalian"
                value={d.classes.length > 0 ? d.classes.map((c: any) => c.nama_kelas).join(', ') : '-'}
                subtext={`${d.totalSiswa} Siswa (L:${d.totalL} P:${d.totalP})`}
                bg="#faf5ff"
                border="#e9d5ff"
                textColor="#7e22ce"
              />
              <MetricBox
                label="Absen Hari Ini"
                value={d.absenHariIni.length}
                subtext={d.absenHariIni.length === 0 ? 'Semua hadir' : 'Tidak hadir'}
                bg={d.absenHariIni.length > 0 ? '#fffbeb' : '#ecfdf5'}
                border={d.absenHariIni.length > 0 ? '#fde68a' : '#a7f3d0'}
                textColor={d.absenHariIni.length > 0 ? '#b45309' : '#047857'}
                onPress={pressIfAllowed('/presensi-siswa')}
              />
              <MetricBox
                label="Catatan Wali"
                value={`${d.catatanTerisi}/${d.totalSiswa}`}
                subtext={`${d.persenCatatan}% terisi`}
                onPress={pressIfAllowed('/catatan-wali')}
              />
              <MetricBox
                label="Mapel Dinilai"
                value={`${d.mapelSudahDinilai}/${d.totalMapel}`}
                bg="#eff6ff"
                border="#bfdbfe"
                textColor="#1d4ed8"
                onPress={pressIfAllowed('/rapor-guru')}
              />
            </View>

            {d.absenHariIni?.length > 0 && (
              <View style={styles.listBox}>
                <Text style={[styles.listBoxHeader, { color: '#b45309' }]}>Tidak Hadir Hari Ini</Text>
                {d.absenHariIni.map((a: any, idx: number) => (
                  <View key={`${a.nipd}-${idx}`} style={styles.listRow}>
                    <Text style={styles.listRowLeft} numberOfLines={1}>{a.nama || a.nipd}</Text>
                    <Text style={[styles.listRowRight, { color: '#b45309' }]}>{a.status}</Text>
                  </View>
                ))}
              </View>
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
            subtitle={`Jadwal Hari ${d.todayDayName} & Penilaian Sem. ${semester}`}
            badgeText={badgeText}
            icon={BookOpen}
            accentColor="#be123c"
            accentBg="#fff1f2"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Input Nilai', to: '/input-nilai' },
              { label: 'TP', to: '/tujuan-pembelajaran' },
              { label: 'Presensi', to: '/presensi-siswa' },
              { label: 'Jadwal', to: '/jadwal-guru' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Beban Mengajar"
                value={`${d.totalKelasDiajar} Kls`}
                subtext={`${d.totalMapelDiampu} Mapel • ${d.totalJpMingguan} JP`}
                bg="#fff1f2"
                border="#fecdd3"
                textColor="#be123c"
              />
              <MetricBox
                label="Progress Nilai"
                value={`${d.persenNilaiTerisi}%`}
                subtext={`${d.nilaiPasanganTerisi}/${d.totalPasanganMengajar} kls-mapel`}
                onPress={pressIfAllowed('/input-nilai')}
              />
              <MetricBox
                label="TP Aktif"
                value={d.tpMyCount}
                bg="#eff6ff"
                border="#bfdbfe"
                textColor="#1d4ed8"
                onPress={pressIfAllowed('/tujuan-pembelajaran')}
              />
              <MetricBox
                label="Bank Soal CBT"
                value={d.bankSoalMyCount}
                bg="#f0fdfa"
                border="#99f6e4"
                textColor="#0f766e"
              />
            </View>

            <View style={styles.listBox}>
              <Text style={styles.listBoxHeader}>
                Jadwal Mengajar Hari {d.todayDayName} ({d.jadwalHariIni.length} sesi)
              </Text>
              {d.jadwalHariIni.length === 0 ? (
                <Text style={styles.emptySmallText}>Tidak ada jadwal mengajar hari ini.</Text>
              ) : (
                d.jadwalHariIni.map((slot: any) => (
                  <View
                    key={slot.id}
                    style={[
                      styles.listRow,
                      slot.statusWaktu === 'berlangsung' && { backgroundColor: '#ecfdf5', paddingHorizontal: 8, borderRadius: 8 },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.listRowLeft} numberOfLines={1}>
                        {slot.namaMapel} • Kls {slot.namaKelas}
                      </Text>
                      <Text style={{ fontSize: 11, color: '#64748b' }}>{slot.waktu}</Text>
                    </View>
                    <Text
                      style={[
                        styles.statusChipSmall,
                        slot.statusWaktu === 'berlangsung'
                          ? { backgroundColor: '#059669', color: '#fff' }
                          : slot.statusWaktu === 'selesai'
                          ? { backgroundColor: '#f1f5f9', color: '#64748b' }
                          : { backgroundColor: '#eff6ff', color: '#1d4ed8' },
                      ]}
                    >
                      {slot.statusWaktu === 'berlangsung' ? 'Aktif' : slot.statusWaktu === 'selesai' ? 'Selesai' : 'Nanti'}
                    </Text>
                  </View>
                ))
              )}
            </View>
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
            accentColor="#047857"
            accentBg="#ecfdf5"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[{ label: 'Kelas Mengaji', to: '/kelas-mengaji' }]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Kelompok Binaan"
                value={d.totalKelompok}
                subtext={`Dari ${d.totalSemuaKelompokSekolah} kelompok`}
                bg="#ecfdf5"
                border="#a7f3d0"
                textColor="#047857"
                onPress={pressIfAllowed('/kelas-mengaji')}
              />
              <MetricBox
                label="Total Santri"
                value={d.totalSantriBinaan}
                subtext="Santri aktif binaan"
                bg="#f0fdfa"
                border="#99f6e4"
                textColor="#0f766e"
              />
            </View>

            {d.groups?.length > 0 ? (
              <View style={styles.listBox}>
                <Text style={styles.listBoxHeader}>Daftar Kelompok Binaan</Text>
                {d.groups.map((g: any) => (
                  <View key={g.id} style={styles.listRow}>
                    <Text style={styles.listRowLeft}>{g.nama_kelas} ({g.tingkat})</Text>
                    <Text style={[styles.listRowRight, { color: '#047857' }]}>{g.santriCount} Santri</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.emptySmallText}>Belum ada kelompok mengaji terhubung dengan nama {getSapaanPegawai()}.</Text>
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
            subtitle={`Operasional Ujian CBT • TP ${tahunAjaran} Sem. ${semester}`}
            badgeText={badgeText}
            icon={MonitorCheck}
            accentColor="#1E257F"
            accentBg="#eef2ff"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'SOP Ujian', to: '/cbt/sop-ujian' },
              { label: 'Jadwal Ujian', to: '/cbt/jadwal' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="SOP CBT"
                value={d.sop ? (d.sop.is_approved ? 'Disetujui' : 'Menunggu') : 'Belum Ada'}
                subtext={d.sop?.jenis_ujian || 'CBT'}
                bg={d.sop?.is_approved ? '#ecfdf5' : '#fffbeb'}
                border={d.sop?.is_approved ? '#a7f3d0' : '#fde68a'}
                textColor={d.sop?.is_approved ? '#047857' : '#b45309'}
                onPress={pressIfAllowed('/cbt/sop-ujian')}
              />
              <MetricBox
                label="Bank Soal Siap"
                value={d.totalBankSoalSiap}
                subtext={`Total ${d.totalBankSoalSemua} paket`}
                bg="#eff6ff"
                border="#bfdbfe"
                textColor="#1d4ed8"
              />
              <MetricBox
                label="Jadwal Ujian"
                value={d.totalJadwalUjian}
                subtext={`Hari ini: ${d.jadwalHariIniCount}`}
                onPress={pressIfAllowed('/cbt/jadwal')}
              />
              <MetricBox
                label="Sesi Selesai"
                value={d.sesi.selesai}
                subtext={`Aktif: ${d.sesi.mengerjakan} • Blokir: ${d.sesi.diblokir}`}
                bg={d.sesi.diblokir > 0 ? '#fff1f2' : '#f0fdfa'}
                border={d.sesi.diblokir > 0 ? '#fecdd3' : '#99f6e4'}
                textColor={d.sesi.diblokir > 0 ? '#be123c' : '#0f766e'}
              />
            </View>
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
            accentColor="#1d4ed8"
            accentBg="#eff6ff"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
            shortcuts={[
              { label: 'Pendaftaran', to: '/admin/pendaftaran-spmb' },
              { label: 'Verifikasi', to: '/verifikasi-ppdb' },
            ]}
          >
            <View style={styles.metricGrid}>
              <MetricBox
                label="Total Pendaftar"
                value={d.total}
                subtext={`L:${d.lakiLaki} • P:${d.perempuan}`}
                bg="#eff6ff"
                border="#bfdbfe"
                textColor="#1d4ed8"
                onPress={pressIfAllowed('/admin/pendaftaran-spmb')}
              />
              <MetricBox
                label="Menunggu"
                value={d.menunggu}
                subtext="Perlu verifikasi"
                bg="#fffbeb"
                border="#fde68a"
                textColor="#b45309"
                onPress={pressIfAllowed('/verifikasi-ppdb')}
              />
              <MetricBox label="Diterima" value={d.diterima} bg="#ecfdf5" border="#a7f3d0" textColor="#047857" />
              <MetricBox label="Ditolak" value={d.ditolak} bg="#fff1f2" border="#fecdd3" textColor="#be123c" />
            </View>
          </RoleSectionCard>
        );
      }

      default:
        return (
          <RoleSectionCard
            key={`${role.key}-${role.label}`}
            title={role.label}
            subtitle="Gunakan tab Menu di bawah untuk fitur jabatan ini."
            badgeText={badgeText}
            icon={FileCheck}
            accentColor="#475569"
            accentBg="#f1f5f9"
            allowedPermissions={allowedPermissions}
            onNavigate={onNavigate}
          >
            <Text style={styles.emptySmallText}>Belum ada metrik khusus untuk jabatan {role.label}.</Text>
          </RoleSectionCard>
        );
    }
  };

  return (
    <View style={{ gap: 14 }}>
      {orderedRoles.map((role, idx) => {
        const sectionId = `role-section-${role.key}-${idx}`;
        const ctxValue = {
          isHighlighted: highlightedRoleId === sectionId,
          expandSignal: expandTarget?.id === sectionId ? expandTarget.seq : 0,
        };
        return (
          <View
            key={sectionId}
            onLayout={(e) => {
              onSectionLayout?.(sectionId, e.nativeEvent.layout.y);
            }}
          >
            <RoleSectionItemContext.Provider value={ctxValue}>
              {renderSection(role)}
            </RoleSectionItemContext.Provider>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  sectionCardHighlighted: {
    borderColor: '#84D43F',
    borderWidth: 2,
    elevation: 4,
    shadowColor: '#1E257F',
    shadowOpacity: 0.12,
    shadowRadius: 6,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  sectionIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1A1818',
  },
  roleTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  roleTagText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  sectionSubtitle: {
    fontSize: 11,
    color: '#475569',
    marginTop: 2,
  },
  chevronBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionBody: {
    padding: 14,
    gap: 12,
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metricBox: {
    width: '48.5%',
    flexGrow: 1,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
  },
  metricTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  metricLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  metricDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    flex: 1,
  },
  metricValue: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 6,
  },
  metricSub: {
    fontSize: 11,
    color: '#475569',
    marginTop: 3,
  },
  highlightBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  highlightTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#1E257F',
    textTransform: 'uppercase',
  },
  progressCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 6,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  progressValue: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#1E257F',
  },
  progressTrack: {
    height: 7,
    backgroundColor: '#e2e8f0',
    borderRadius: 99,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#1E257F',
    borderRadius: 99,
  },
  progressMeta: {
    fontSize: 11,
    color: '#64748b',
  },
  miniTableBox: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    overflow: 'hidden',
  },
  miniTableHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  miniTableTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#1E257F',
    textTransform: 'uppercase',
  },
  miniTableMeta: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
  classFilterBar: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  classFilterScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  classFilterLabelWrap: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  classFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  classFilterChipActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  classFilterChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  classFilterChipTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  classFilterResetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#ffe4e6',
  },
  classFilterResetText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#be123c',
  },
  tableHeadRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#1E257F',
  },
  th: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    textTransform: 'uppercase',
  },
  tableRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  td: {
    fontSize: 12,
  },
  tableFootRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#ECEEFF',
    borderTopWidth: 1,
    borderTopColor: '#C7D2FE',
  },
  tf: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  listBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 6,
  },
  listBoxHeader: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#334155',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    gap: 8,
  },
  listRowLeft: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#1e293b',
  },
  listRowRight: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  statusChipSmall: {
    fontSize: 10,
    fontWeight: 'bold',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    overflow: 'hidden',
  },
  emptySmallText: {
    fontSize: 12,
    color: '#475569',
    paddingVertical: 4,
  },
  shortcutRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  shortcutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: 10,
  },
  shortcutText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#1E257F',
  },
});
