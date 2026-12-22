import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  DeviceEventEmitter,
  ToastAndroid,
  Platform,
  Modal,
  RefreshControl,
  StatusBar,
  Animated,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../../services/supabaseClient';
import {
  UserCheck,
  UserX,
  UserMinus,
  ChevronLeft,
  ChevronRight,
  CalendarCheck,
  Calendar,
  Filter,
  Clock,
  Award,
  ShieldAlert,
  AlertCircle,
  RefreshCw,
  Check,
  X,
  RotateCcw,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { getLocalDate } from '../../utils/dateUtils';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  leading: { xs: 16, sm: 21, base: 26, md: 26, lg: 34 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

type StatusKey = 'Hadir' | 'Dispensasi' | 'Izin' | 'Sakit' | 'Terlambat' | 'Bolos' | 'Alfa';
type PeriodMode = 'harian' | 'mingguan' | 'bulanan' | 'semester';

const MONTHS = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
];

const STATUS_OPTIONS: Array<{ value: 'semua' | StatusKey; label: string }> = [
  { value: 'semua', label: 'Semua Status' },
  { value: 'Hadir', label: 'Hadir' },
  { value: 'Dispensasi', label: 'Dispensasi' },
  { value: 'Izin', label: 'Izin' },
  { value: 'Sakit', label: 'Sakit' },
  { value: 'Terlambat', label: 'Terlambat' },
  { value: 'Bolos', label: 'Bolos' },
  { value: 'Alfa', label: 'Alfa' },
];

const PERIOD_MODES: Array<{ id: PeriodMode; label: string }> = [
  { id: 'harian', label: 'Harian' },
  { id: 'mingguan', label: 'Mingguan' },
  { id: 'bulanan', label: 'Bulanan' },
  { id: 'semester', label: 'Semester' },
];

const STATUS_META: Record<
  StatusKey,
  { bg: string; text: string; border: string; kpiColor: string; Icon: React.ComponentType<any> }
> = {
  Hadir: { bg: '#ECFDF5', text: '#047857', border: '#A7F3D0', kpiColor: '#047857', Icon: UserCheck },
  Dispensasi: { bg: '#ECEEFF', text: '#1E257F', border: '#C7D2FE', kpiColor: '#1E257F', Icon: Award },
  Izin: { bg: '#ECEEFF', text: '#1E257F', border: '#C7D2FE', kpiColor: '#1A1818', Icon: UserMinus },
  Sakit: { bg: '#FFFBEB', text: '#92400E', border: '#FDE68A', kpiColor: '#92400E', Icon: AlertCircle },
  Terlambat: { bg: '#FFFBEB', text: '#92400E', border: '#FDE68A', kpiColor: '#92400E', Icon: Clock },
  Bolos: { bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA', kpiColor: '#B91C1C', Icon: ShieldAlert },
  Alfa: { bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA', kpiColor: '#B91C1C', Icon: UserX },
};

const TOP_KPI_KEYS: Array<{ key: StatusKey; label: string }> = [
  { key: 'Hadir', label: 'Hadir' },
  { key: 'Dispensasi', label: 'Dispen' },
  { key: 'Izin', label: 'Izin' },
  { key: 'Sakit', label: 'Sakit' },
];

const BOTTOM_KPI_KEYS: Array<{ key: StatusKey; label: string }> = [
  { key: 'Terlambat', label: 'Terlambat' },
  { key: 'Bolos', label: 'Bolos' },
  { key: 'Alfa', label: 'Alfa' },
];

function classifyStatus(status?: string): StatusKey {
  const s = (status || '').toLowerCase();
  if (s.includes('dispensasi')) return 'Dispensasi';
  if (s.includes('hadir') && !s.includes('terlambat')) return 'Hadir';
  if (s.includes('izin')) return 'Izin';
  if (s.includes('sakit')) return 'Sakit';
  if (s.includes('terlambat')) return 'Terlambat';
  if (s.includes('bolos')) return 'Bolos';
  return 'Alfa';
}

export default function PresensiScreen() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
  const insets = useSafeAreaInsets();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;

  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [presensiData, setPresensiData] = useState<any[]>([]);
  const [userData, setUserData] = useState<any>(null);

  const nowMonth = new Date().getMonth() + 1;
  const nowYear = new Date().getFullYear();

  const [filterMode, setFilterMode] = useState<PeriodMode>('bulanan');
  const [filterTanggal, setFilterTanggal] = useState(getLocalDate());
  const [filterWeekOffset, setFilterWeekOffset] = useState(0);
  const [filterBulan, setFilterBulan] = useState(nowMonth);
  const [filterTahun, setFilterTahun] = useState(nowYear);
  const [filterSemester, setFilterSemester] = useState<'ganjil' | 'genap'>(
    nowMonth >= 7 ? 'ganjil' : 'genap'
  );
  const [filterTahunSemester, setFilterTahunSemester] = useState(nowYear);

  const [filterStatus, setFilterStatus] = useState<'semua' | StatusKey>('semua');
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showMonthModal, setShowMonthModal] = useState(false);
  const [showSemesterModal, setShowSemesterModal] = useState(false);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonAnim, { toValue: 1, duration: 750, useNativeDriver: true }),
        Animated.timing(skeletonAnim, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [skeletonAnim]);

  const dateRange = useMemo(() => {
    if (filterMode === 'harian') {
      const d = new Date(`${filterTanggal}T00:00:00`);
      const label = Number.isNaN(d.getTime())
        ? filterTanggal
        : d.toLocaleDateString('id-ID', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          });
      return { startDate: filterTanggal, endDate: filterTanggal, label };
    }

    if (filterMode === 'mingguan') {
      const now = new Date();
      now.setDate(now.getDate() + filterWeekOffset * 7);
      const day = now.getDay();
      const diffToMonday = (day === 0 ? -6 : 1) - day;
      const monday = new Date(now);
      monday.setDate(now.getDate() + diffToMonday);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);

      const startDate = getLocalDate(monday);
      const endDate = getLocalDate(sunday);
      const label = `${monday.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
      })} - ${sunday.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}`;
      return { startDate, endDate, label };
    }

    if (filterMode === 'semester') {
      if (filterSemester === 'ganjil') {
        return {
          startDate: `${filterTahunSemester}-07-01`,
          endDate: `${filterTahunSemester}-12-31`,
          label: `Sem. Ganjil ${filterTahunSemester}/${filterTahunSemester + 1}`,
        };
      }
      return {
        startDate: `${filterTahunSemester}-01-01`,
        endDate: `${filterTahunSemester}-06-30`,
        label: `Sem. Genap ${filterTahunSemester - 1}/${filterTahunSemester}`,
      };
    }

    const startDate = `${filterTahun}-${String(filterBulan).padStart(2, '0')}-01`;
    const lastDay = new Date(filterTahun, filterBulan, 0).getDate();
    const endDate = `${filterTahun}-${String(filterBulan).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const monthName = MONTHS.find((m) => m.value === filterBulan)?.label || '';
    return { startDate, endDate, label: `${monthName} ${filterTahun}` };
  }, [
    filterMode,
    filterTanggal,
    filterWeekOffset,
    filterBulan,
    filterTahun,
    filterSemester,
    filterTahunSemester,
  ]);

  const fetchPresensi = async (nipd: string) => {
    if (!nipd) {
      setLoading(false);
      setHasLoadedOnce(true);
      return;
    }
    setLoading(true);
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
    } finally {
      setLoading(false);
      setHasLoadedOnce(true);
    }
  };

  const loadUserAndFetch = async () => {
    try {
      const localUserStr = await AsyncStorage.getItem('user_siswa');
      const {
        data: { session },
      } = await supabase.auth.getSession();

      let user = null;
      if (localUserStr) {
        user = JSON.parse(localUserStr);
      } else if (session?.user?.email) {
        const { data } = await supabase
          .from('data_siswa')
          .select('*')
          .eq('email', session.user.email)
          .maybeSingle();
        user = data;
      }

      if (user) {
        setUserData(user);
        await fetchPresensi(user.nipd || user.nisn || user.nis);
      } else {
        setLoading(false);
        setHasLoadedOnce(true);
      }
    } catch (err) {
      console.error(err);
      setLoading(false);
      setHasLoadedOnce(true);
    }
  };

  useEffect(() => {
    loadUserAndFetch();

    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      loadUserAndFetch();
    });

    return () => listener.remove();
  }, [dateRange.startDate, dateRange.endDate]);

  const stats = useMemo(() => {
    const counts: Record<StatusKey, number> = {
      Hadir: 0,
      Dispensasi: 0,
      Izin: 0,
      Sakit: 0,
      Terlambat: 0,
      Bolos: 0,
      Alfa: 0,
    };
    presensiData.forEach((p: any) => {
      counts[classifyStatus(p.status)] += 1;
    });
    return counts;
  }, [presensiData]);

  const filteredPresensi = useMemo(() => {
    if (filterStatus === 'semua') return presensiData;
    return presensiData.filter((item: any) => classifyStatus(item.status) === filterStatus);
  }, [presensiData, filterStatus]);

  const changeDateHarian = (offsetDays: number) => {
    const cur = new Date(`${filterTanggal}T00:00:00`);
    cur.setDate(cur.getDate() + offsetDays);
    setFilterTanggal(getLocalDate(cur));
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '-';
    const date = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(date.getTime())) return dateStr;
    return date.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const handleToggleKpi = (statusKey: StatusKey) => {
    setFilterStatus((prev) => (prev === statusKey ? 'semua' : statusKey));
  };

  const isInitialLoading = loading && !hasLoadedOnce;
  const sheetBottomPad = Math.max(insets.bottom, GOLDEN.space.md) + GOLDEN.space.sm;

  const renderKpiRow = (items: Array<{ key: StatusKey; label: string }>) => (
    <View style={styles.kpiRow}>
      {items.map((item) => {
        const isSelected = filterStatus === item.key;
        const meta = STATUS_META[item.key];
        return (
          <TouchableOpacity
            key={item.key}
            style={[styles.kpiTile, isSelected && styles.kpiTileSelected]}
            onPress={() => handleToggleKpi(item.key)}
            activeOpacity={0.78}
          >
            <Text style={styles.kpiLabel} numberOfLines={1}>
              {item.label}
            </Text>
            <Text style={[styles.kpiValue, { color: meta.kpiColor }]}>{stats[item.key]}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED SOLID HEADER (Bottom Tab — tanpa back button) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + GOLDEN.space.sm, 44) }]}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Presensi Saya
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Periode: {dateRange.label}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.headerActionBtn}
          onPress={() => {
            if (userData) fetchPresensi(userData.nipd || userData.nisn || userData.nis);
            else loadUserAndFetch();
          }}
          disabled={loading}
          activeOpacity={0.75}
          hitSlop={8}
          accessibilityLabel="Muat ulang data presensi"
        >
          <RefreshCw size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {/* BODY SCROLLABLE */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.contentContainer,
          { paddingBottom: Math.max(insets.bottom, GOLDEN.space.md) + 92 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* KARTU FILTER PERIODE & STATUS */}
        <View style={styles.filterCard}>
          <View style={styles.segmentTrack}>
            {PERIOD_MODES.map((mode) => {
              const active = filterMode === mode.id;
              return (
                <TouchableOpacity
                  key={mode.id}
                  style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  onPress={() => setFilterMode(mode.id)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                    {mode.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.filterControlRow}>
            {filterMode === 'harian' && (
              <View style={styles.periodNavigator}>
                <TouchableOpacity
                  style={styles.navArrowBtn}
                  onPress={() => changeDateHarian(-1)}
                  activeOpacity={0.75}
                  hitSlop={8}
                  accessibilityLabel="Hari sebelumnya"
                >
                  <ChevronLeft size={18} color="#1E257F" />
                </TouchableOpacity>
                <Text style={styles.navLabel} numberOfLines={1}>
                  {dateRange.label}
                </Text>
                <TouchableOpacity
                  style={styles.navArrowBtn}
                  onPress={() => changeDateHarian(1)}
                  activeOpacity={0.75}
                  hitSlop={8}
                  accessibilityLabel="Hari berikutnya"
                >
                  <ChevronRight size={18} color="#1E257F" />
                </TouchableOpacity>
              </View>
            )}

            {filterMode === 'mingguan' && (
              <View style={styles.periodNavigator}>
                <TouchableOpacity
                  style={styles.navArrowBtn}
                  onPress={() => setFilterWeekOffset((prev) => prev - 1)}
                  activeOpacity={0.75}
                  hitSlop={8}
                  accessibilityLabel="Minggu sebelumnya"
                >
                  <ChevronLeft size={18} color="#1E257F" />
                </TouchableOpacity>
                <Text style={styles.navLabel} numberOfLines={1}>
                  {filterWeekOffset === 0
                    ? 'Minggu Ini'
                    : `${Math.abs(filterWeekOffset)} Minggu Lalu`}
                </Text>
                <TouchableOpacity
                  style={[styles.navArrowBtn, filterWeekOffset >= 0 && styles.navArrowDisabled]}
                  onPress={() => setFilterWeekOffset((prev) => prev + 1)}
                  disabled={filterWeekOffset >= 0}
                  activeOpacity={0.75}
                  hitSlop={8}
                  accessibilityLabel="Minggu berikutnya"
                >
                  <ChevronRight size={18} color="#1E257F" />
                </TouchableOpacity>
              </View>
            )}

            {(filterMode === 'bulanan' || filterMode === 'semester') && (
              <TouchableOpacity
                style={styles.selectorBtn}
                onPress={() =>
                  filterMode === 'bulanan' ? setShowMonthModal(true) : setShowSemesterModal(true)
                }
                activeOpacity={0.8}
              >
                <Calendar size={16} color="#1E257F" />
                <Text style={styles.selectorBtnText} numberOfLines={1}>
                  {dateRange.label}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.statusBtn, filterStatus !== 'semua' && styles.statusBtnActive]}
              onPress={() => setShowStatusModal(true)}
              activeOpacity={0.8}
            >
              <Filter size={15} color={filterStatus !== 'semua' ? '#FFFFFF' : '#1E257F'} />
              <Text
                style={[
                  styles.statusBtnText,
                  filterStatus !== 'semua' && styles.statusBtnTextActive,
                ]}
                numberOfLines={1}
              >
                {filterStatus === 'semua' ? 'Status' : filterStatus}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* RINGKASAN KPI SERAGAM PUTIH BERSIH */}
        {isInitialLoading ? (
          <View style={styles.kpiGroup}>
            {[4, 3].map((count, rowIdx) => (
              <View key={rowIdx} style={styles.kpiRow}>
                {Array.from({ length: count }).map((_, idx) => (
                  <Animated.View
                    key={idx}
                    style={[styles.kpiTile, { opacity: skeletonAnim }]}
                  >
                    <View style={styles.skeletonLabel} />
                    <View style={styles.skeletonValue} />
                  </Animated.View>
                ))}
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.kpiGroup}>
            {renderKpiRow(TOP_KPI_KEYS)}
            {renderKpiRow(BOTTOM_KPI_KEYS)}
          </View>
        )}

        {/* KARTU RIWAYAT KEHADIRAN */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeaderLeft}>
              <View style={styles.sectionIconBox}>
                <CalendarCheck size={18} color="#1E257F" />
              </View>
              <View style={styles.flexOne}>
                <Text style={styles.sectionTitle}>Riwayat Kehadiran</Text>
                <Text style={styles.sectionSubtitle}>
                  {filteredPresensi.length} catatan ditemukan
                </Text>
              </View>
            </View>

            {filterStatus !== 'semua' && (
              <TouchableOpacity
                style={styles.resetPill}
                onPress={() => setFilterStatus('semua')}
                activeOpacity={0.8}
                hitSlop={6}
              >
                <RotateCcw size={13} color="#1E257F" />
                <Text style={styles.resetPillText}>Reset</Text>
              </TouchableOpacity>
            )}
          </View>

          {isInitialLoading ? (
            <View style={styles.skeletonList}>
              {[0, 1, 2, 3, 4].map((idx) => (
                <Animated.View
                  key={idx}
                  style={[
                    styles.skeletonRow,
                    idx > 0 && styles.rowDivider,
                    { opacity: skeletonAnim },
                  ]}
                >
                  <View style={styles.skeletonCircle} />
                  <View style={styles.skeletonBody}>
                    <View style={[styles.skeletonLine, { width: '70%' }]} />
                    <View style={[styles.skeletonLine, { width: '48%' }]} />
                  </View>
                  <View style={styles.skeletonBadge} />
                </Animated.View>
              ))}
            </View>
          ) : filteredPresensi.length === 0 ? (
            <View style={styles.emptyBox}>
              <CalendarCheck size={42} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>Tidak Ada Data Presensi</Text>
              <Text style={styles.emptyText}>
                {filterStatus !== 'semua'
                  ? `Tidak ditemukan catatan berstatus "${filterStatus}" pada periode ${dateRange.label}.`
                  : `Belum ada catatan kehadiran pada periode ${dateRange.label}.`}
              </Text>
              {filterStatus !== 'semua' && (
                <TouchableOpacity
                  style={styles.emptyResetBtn}
                  onPress={() => setFilterStatus('semua')}
                  activeOpacity={0.8}
                >
                  <RotateCcw size={15} color="#FFFFFF" />
                  <Text style={styles.emptyResetBtnText}>Tampilkan Semua Status</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <View style={loading ? styles.listDimmed : undefined}>
              {filteredPresensi.map((item: any, idx: number) => {
                const statusKey = classifyStatus(item.status);
                const meta = STATUS_META[statusKey];
                const StatusIcon = meta.Icon;
                return (
                  <View
                    key={`presensi-${item.id || idx}`}
                    style={[styles.historyRow, idx > 0 && styles.rowDivider]}
                  >
                    <View style={[styles.historyIconBox, { backgroundColor: meta.bg }]}>
                      <StatusIcon size={18} color={meta.text} />
                    </View>
                    <View style={styles.historyContent}>
                      <Text style={styles.dateText} numberOfLines={1}>
                        {formatDate(item.tanggal)}
                      </Text>
                      <Text style={styles.timeText}>
                        Masuk: {item.waktu_masuk ? item.waktu_masuk.substring(0, 5) : '-'} • Pulang:{' '}
                        {item.waktu_pulang ? item.waktu_pulang.substring(0, 5) : '-'}
                      </Text>
                      {item.alasan && item.alasan !== '-' ? (
                        <Text style={styles.alasanText} numberOfLines={2}>
                          Keterangan: {item.alasan}
                        </Text>
                      ) : null}
                    </View>
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: meta.bg, borderColor: meta.border },
                      ]}
                    >
                      <Text style={[styles.statusBadgeText, { color: meta.text }]}>
                        {item.status || '-'}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* BOTTOM SHEET 1: PILIH FILTER STATUS */}
      <Modal
        visible={showStatusModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowStatusModal(false)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity
            style={styles.sheetDismissArea}
            activeOpacity={1}
            onPress={() => setShowStatusModal(false)}
          />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Pilih Filter Status</Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                onPress={() => setShowStatusModal(false)}
                activeOpacity={0.75}
                hitSlop={8}
                accessibilityLabel="Tutup filter status"
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={[styles.sheetBody, { paddingBottom: sheetBottomPad }]}>
              {STATUS_OPTIONS.map((opt) => {
                const isSelected = filterStatus === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.sheetOption, isSelected && styles.sheetOptionActive]}
                    onPress={() => {
                      setFilterStatus(opt.value);
                      setShowStatusModal(false);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[styles.sheetOptionText, isSelected && styles.sheetOptionTextActive]}
                    >
                      {opt.label}
                    </Text>
                    {isSelected && <Check size={18} color="#1E257F" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* BOTTOM SHEET 2: PILIH BULAN & TAHUN */}
      <Modal
        visible={showMonthModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowMonthModal(false)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity
            style={styles.sheetDismissArea}
            activeOpacity={1}
            onPress={() => setShowMonthModal(false)}
          />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Pilih Bulan &amp; Tahun</Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                onPress={() => setShowMonthModal(false)}
                activeOpacity={0.75}
                hitSlop={8}
                accessibilityLabel="Tutup pemilih bulan"
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={styles.yearRow}>
              {[nowYear, nowYear - 1, nowYear - 2].map((yr) => {
                const active = filterTahun === yr;
                return (
                  <TouchableOpacity
                    key={yr}
                    style={[styles.yearChip, active && styles.yearChipActive]}
                    onPress={() => setFilterTahun(yr)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.yearChipText, active && styles.yearChipTextActive]}>
                      {yr}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={[styles.sheetBody, { paddingBottom: sheetBottomPad }]}
            >
              {MONTHS.map((m) => {
                const isSelected = filterBulan === m.value;
                return (
                  <TouchableOpacity
                    key={m.value}
                    style={[styles.sheetOption, isSelected && styles.sheetOptionActive]}
                    onPress={() => {
                      setFilterBulan(m.value);
                      setShowMonthModal(false);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[styles.sheetOptionText, isSelected && styles.sheetOptionTextActive]}
                    >
                      {m.label} {filterTahun}
                    </Text>
                    {isSelected && <Check size={18} color="#1E257F" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* BOTTOM SHEET 3: PILIH SEMESTER & TAHUN */}
      <Modal
        visible={showSemesterModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSemesterModal(false)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity
            style={styles.sheetDismissArea}
            activeOpacity={1}
            onPress={() => setShowSemesterModal(false)}
          />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Pilih Semester &amp; Tahun</Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                onPress={() => setShowSemesterModal(false)}
                activeOpacity={0.75}
                hitSlop={8}
                accessibilityLabel="Tutup pemilih semester"
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={[styles.sheetBody, { paddingBottom: sheetBottomPad }]}>
              {[
                {
                  sem: 'ganjil' as const,
                  tahun: nowYear,
                  label: `Sem. Ganjil ${nowYear}/${nowYear + 1} (Jul - Des)`,
                },
                {
                  sem: 'genap' as const,
                  tahun: nowYear,
                  label: `Sem. Genap ${nowYear - 1}/${nowYear} (Jan - Jun)`,
                },
                {
                  sem: 'ganjil' as const,
                  tahun: nowYear - 1,
                  label: `Sem. Ganjil ${nowYear - 1}/${nowYear} (Tahun Lalu)`,
                },
                {
                  sem: 'genap' as const,
                  tahun: nowYear - 1,
                  label: `Sem. Genap ${nowYear - 2}/${nowYear - 1} (Tahun Lalu)`,
                },
              ].map((opt, idx) => {
                const isSelected =
                  filterSemester === opt.sem && filterTahunSemester === opt.tahun;
                return (
                  <TouchableOpacity
                    key={idx}
                    style={[styles.sheetOption, isSelected && styles.sheetOptionActive]}
                    onPress={() => {
                      setFilterSemester(opt.sem);
                      setFilterTahunSemester(opt.tahun);
                      setShowSemesterModal(false);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[styles.sheetOptionText, isSelected && styles.sheetOptionTextActive]}
                    >
                      {opt.label}
                    </Text>
                    {isSelected && <Check size={18} color="#1E257F" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  flexOne: {
    flex: 1,
  },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: GOLDEN.space.md,
    paddingBottom: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: GOLDEN.space.sm,
  },
  headerTextWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: GOLDEN.text.md,
    lineHeight: GOLDEN.leading.md,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  headerSubtitle: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#E0E7FF',
    marginTop: GOLDEN.space['2xs'],
  },
  headerActionBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.md,
  },
  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  segmentTrack: {
    flexDirection: 'row',
    backgroundColor: '#F1F3F5',
    borderRadius: GOLDEN.radius.md,
    padding: GOLDEN.space['2xs'],
    gap: GOLDEN.space['2xs'],
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: GOLDEN.radius.sm,
    minHeight: GOLDEN.space.xl,
  },
  segmentBtnActive: {
    backgroundColor: '#1E257F',
  },
  segmentText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#6C757D',
  },
  segmentTextActive: {
    color: '#FFFFFF',
  },
  filterControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  periodNavigator: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: GOLDEN.space['2xs'],
    minHeight: GOLDEN.space.xl,
  },
  navArrowBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navArrowDisabled: {
    opacity: 0.35,
  },
  navLabel: {
    flex: 1,
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
    textAlign: 'center',
    paddingHorizontal: GOLDEN.space['2xs'],
  },
  selectorBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
  },
  selectorBtnText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
  },
  statusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: GOLDEN.radius.md,
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
  },
  statusBtnActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  statusBtnText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1E257F',
  },
  statusBtnTextActive: {
    color: '#FFFFFF',
  },
  kpiGroup: {
    gap: GOLDEN.space.sm,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: GOLDEN.space.sm,
  },
  kpiTile: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 68,
    elevation: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
  },
  kpiTileSelected: {
    borderColor: '#1E257F',
    borderWidth: 1.5,
    backgroundColor: '#F8F9FF',
  },
  kpiLabel: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#6C757D',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  kpiValue: {
    fontSize: GOLDEN.text.md,
    lineHeight: GOLDEN.leading.md,
    fontWeight: '800',
    marginTop: GOLDEN.space['2xs'],
    fontVariant: ['tabular-nums'],
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  sectionHeader: {
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: GOLDEN.space.sm,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    flex: 1,
  },
  sectionIconBox: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
  },
  sectionSubtitle: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
  },
  resetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.pill,
  },
  resetPillText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1E257F',
  },
  listDimmed: {
    opacity: 0.55,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
    backgroundColor: '#FFFFFF',
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  historyIconBox: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyContent: {
    flex: 1,
  },
  dateText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#1A1818',
  },
  timeText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
    marginTop: GOLDEN.space['2xs'],
    fontVariant: ['tabular-nums'],
  },
  alasanText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#1E257F',
    marginTop: GOLDEN.space['2xs'],
  },
  statusBadge: {
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    borderRadius: GOLDEN.radius.pill,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontWeight: '700',
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
  },
  emptyBox: {
    paddingVertical: GOLDEN.space.xl,
    paddingHorizontal: GOLDEN.space.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
    marginTop: GOLDEN.space.sm,
  },
  emptyText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    color: '#6C757D',
    textAlign: 'center',
    marginTop: GOLDEN.space.xs,
  },
  emptyResetBtn: {
    marginTop: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#1E257F',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
  },
  emptyResetBtnText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  skeletonLabel: {
    height: 10,
    width: '65%',
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#E2E8F0',
  },
  skeletonValue: {
    height: 20,
    width: '40%',
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#E2E8F0',
    marginTop: GOLDEN.space.xs,
  },
  skeletonList: {
    paddingHorizontal: GOLDEN.space.md,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.md,
  },
  skeletonBody: {
    flex: 1,
    gap: GOLDEN.space.xs,
  },
  skeletonCircle: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#E2E8F0',
  },
  skeletonLine: {
    height: 10,
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#E2E8F0',
  },
  skeletonBadge: {
    width: 68,
    height: 26,
    borderRadius: GOLDEN.radius.pill,
    backgroundColor: '#E2E8F0',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  sheetDismissArea: {
    flex: 1,
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: GOLDEN.radius.xl,
    borderTopRightRadius: GOLDEN.radius.xl,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  sheetTitle: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '700',
    color: '#1A1818',
  },
  sheetCloseBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    maxHeight: 360,
  },
  sheetBody: {
    paddingHorizontal: GOLDEN.space.md,
    paddingTop: GOLDEN.space.sm,
    gap: GOLDEN.space['2xs'],
  },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    borderRadius: GOLDEN.radius.md,
    minHeight: 46,
  },
  sheetOptionActive: {
    backgroundColor: '#ECEEFF',
  },
  sheetOptionText: {
    fontSize: GOLDEN.text.base,
    lineHeight: GOLDEN.leading.base,
    fontWeight: '600',
    color: '#1A1818',
  },
  sheetOptionTextActive: {
    color: '#1E257F',
    fontWeight: '700',
  },
  yearRow: {
    flexDirection: 'row',
    gap: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.md,
    paddingTop: GOLDEN.space.md,
    paddingBottom: GOLDEN.space.xs,
  },
  yearChip: {
    flex: 1,
    minHeight: GOLDEN.space.xl,
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.md,
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearChipActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  yearChipText: {
    fontSize: GOLDEN.text.sm,
    lineHeight: GOLDEN.leading.sm,
    fontWeight: '700',
    color: '#6C757D',
  },
  yearChipTextActive: {
    color: '#FFFFFF',
  },
});
