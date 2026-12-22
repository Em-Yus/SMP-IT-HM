import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  DeviceEventEmitter,
  ToastAndroid,
  Platform,
  RefreshControl,
  StatusBar,
  Animated,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../../services/supabaseClient';
import { Clock, User, CalendarDays, ChevronLeft, Coffee, MapPin } from 'lucide-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import { getOperationalDayIndex, getOperationalDayName } from '../../utils/dateUtils';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  leading: { xs: 16, sm: 21, base: 26, md: 26, lg: 34 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const DAYS_MAP = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const parseMinutes = (str?: string) => {
  if (!str) return null;
  const [h, m] = str.split(':').map((n) => parseInt(n, 10));
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};

const getSortMinutes = (item: any) => {
  const start = parseMinutes(item?.master_jam?.waktu_mulai);
  return start ?? (item?.master_jam?.urutan || parseInt(item?.jam_ke, 10) || 999) * 60;
};

export default function JadwalScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;

  const hariIniOperasional =
    getOperationalDayName() === 'Minggu' ? 'Senin' : getOperationalDayName();
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  const [selectedHari, setSelectedHari] = useState('');
  const [jadwalData, setJadwalData] = useState<any[]>([]);
  const [userKelas, setUserKelas] = useState('');
  const [namaRuang, setNamaRuang] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonAnim, { toValue: 1, duration: 750, useNativeDriver: true }),
        Animated.timing(skeletonAnim, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    const clockTimer = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60000);
    return () => {
      loop.stop();
      clearInterval(clockTimer);
    };
  }, [skeletonAnim]);

  useEffect(() => {
    let targetDayIndex = getOperationalDayIndex();
    if (params.besok === 'true') {
      targetDayIndex = (targetDayIndex + 1) % 7;
    }
    const targetDay = DAYS_MAP[targetDayIndex];
    setSelectedHari(targetDay === 'Minggu' ? 'Senin' : targetDay);

    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui jadwal...', ToastAndroid.SHORT);
      }
      const today = getOperationalDayName();
      setSelectedHari(today === 'Minggu' ? 'Senin' : today);
    });

    return () => listener.remove();
  }, [params.besok]);

  useEffect(() => {
    if (selectedHari) fetchJadwal(selectedHari, true);
  }, [selectedHari]);

  const fetchJadwal = async (hariTarget: string, showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const localUserStr = await AsyncStorage.getItem('user_siswa');
      const {
        data: { session },
      } = await supabase.auth.getSession();

      let user: any = null;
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

      if (!user || !user.kelas) {
        setUserKelas('');
        setNamaRuang('');
        setJadwalData([]);
        return;
      }

      setUserKelas(user.kelas);

      const { data: dataKelasRes } = await supabase
        .from('data_kelas')
        .select('id, nama_kelas, data_ruang(nama_ruang)')
        .eq('nama_kelas', user.kelas)
        .maybeSingle();

      if (!dataKelasRes) {
        setJadwalData([]);
        return;
      }

      const ruangObj: any = Array.isArray(dataKelasRes.data_ruang)
        ? dataKelasRes.data_ruang[0]
        : dataKelasRes.data_ruang;
      setNamaRuang(ruangObj?.nama_ruang || 'Belum diatur');

      const { data: jadwal } = await supabase
        .from('jadwal_pelajaran')
        .select(
          'id, kelas_id, jam_ke, waktu, is_istirahat, data_mapel(nama_mapel), data_guru(nama), master_jam(urutan, waktu_mulai, waktu_selesai)'
        )
        .eq('hari', hariTarget)
        .or(`kelas_id.eq.${dataKelasRes.id},is_istirahat.eq.true`);

      const formatted = (jadwal || [])
        .filter((j: any) => j.kelas_id === dataKelasRes.id || (j.is_istirahat && !j.kelas_id))
        .sort((a: any, b: any) => {
          const timeDiff = getSortMinutes(a) - getSortMinutes(b);
          if (timeDiff !== 0) return timeDiff;
          return (a.master_jam?.urutan || 999) - (b.master_jam?.urutan || 999);
        })
        .map((item: any) => {
          const startMin = parseMinutes(
            item.master_jam?.waktu_mulai || item.waktu?.split('-')[0]?.trim()
          );
          const endMin = parseMinutes(
            item.master_jam?.waktu_selesai || item.waktu?.split('-')[1]?.trim()
          );
          return {
            id: item.id,
            jam_ke: item.jam_ke,
            waktu: item.master_jam?.waktu_mulai
              ? `${item.master_jam.waktu_mulai.substring(0, 5)} - ${
                  item.master_jam.waktu_selesai?.substring(0, 5) || ''
                }`
              : item.waktu || '-',
            startMin,
            endMin,
            mapel: item.is_istirahat ? 'Istirahat' : item.data_mapel?.nama_mapel || '-',
            guru: item.is_istirahat ? '-' : item.data_guru?.nama || 'Guru belum ditentukan',
            is_istirahat: Boolean(item.is_istirahat),
          };
        });

      setJadwalData(formatted);
    } catch (err) {
      console.error('Error fetching siswa jadwal:', err);
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (selectedHari) await fetchJadwal(selectedHari, false);
    } finally {
      setRefreshing(false);
    }
  };

  const sesiKbmCount = jadwalData.filter((item) => !item.is_istirahat).length;
  const isViewingToday = selectedHari === hariIniOperasional;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED HEADER BIRU PRIMER SOLID (Sub-halaman dalam (tabs) dengan Back Button 42×42) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          activeOpacity={0.75}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel="Kembali"
        >
          <ChevronLeft size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Jadwal Pelajaran
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {userKelas
              ? `Kelas ${userKelas}${namaRuang ? ` • ${namaRuang}` : ''}`
              : 'Jadwal kelas mingguan kamu'}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 92 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* RINGKASAN KPI PUTIH BERSIH (Token Golden Ratio: 10 / 26 / 13) */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>SESI {selectedHari.toUpperCase() || 'HARI INI'}</Text>
            <Text style={styles.kpiValuePrimary}>{sesiKbmCount} Jam</Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {isViewingToday ? 'Jadwal hari ini' : `Jadwal hari ${selectedHari}`}
            </Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>RUANG KELAS</Text>
            <Text style={styles.kpiValueDark} numberOfLines={1}>
              {userKelas || '-'}
            </Text>
            <View style={styles.kpiSubRow}>
              <MapPin size={12} color="#64748B" />
              <Text style={styles.kpiSub} numberOfLines={1}>
                {namaRuang || 'Belum diatur'}
              </Text>
            </View>
          </View>
        </View>

        {/* KARTU PILIHAN HARI (Touch Target ≥ 42px Golden Ratio) */}
        <View style={styles.daySelectorCard}>
          <View style={styles.daySelectorHeader}>
            <Text style={styles.daySelectorLabel}>Pilih Hari</Text>
            {!isViewingToday && (
              <TouchableOpacity
                style={styles.todayShortcutBtn}
                onPress={() => setSelectedHari(hariIniOperasional)}
                activeOpacity={0.75}
                hitSlop={6}
              >
                <Text style={styles.todayShortcutText}>Ke Hari Ini ({hariIniOperasional})</Text>
              </TouchableOpacity>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.daysRow}
          >
            {DAYS.map((hari) => {
              const isSelected = selectedHari === hari;
              const isToday = hari === hariIniOperasional;
              return (
                <TouchableOpacity
                  key={hari}
                  style={[styles.dayChip, isSelected && styles.dayChipActive]}
                  onPress={() => setSelectedHari(hari)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.dayChipText, isSelected && styles.dayChipTextActive]}>
                    {hari}
                  </Text>
                  {isToday && (
                    <View style={styles.todayPill}>
                      <Text style={styles.todayPillText}>Hari Ini</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* ANIMATED SKELETON SHIMMER / EMPTY STATE / TIMELINE SECTION CARD */}
        {loading ? (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <Animated.View style={[styles.skeletonIcon, { opacity: skeletonAnim }]} />
              <Animated.View style={[styles.skeletonTitle, { opacity: skeletonAnim }]} />
            </View>
            {[1, 2, 3, 4].map((k) => (
              <Animated.View
                key={k}
                style={[styles.scheduleRow, k > 1 && styles.rowDivider, { opacity: skeletonAnim }]}
              >
                <View style={styles.skeletonSlot} />
                <View style={{ flex: 1, gap: GOLDEN.space.sm }}>
                  <View style={[styles.skeletonLine, { width: '75%' }]} />
                  <View style={[styles.skeletonLine, { width: '50%', height: 12 }]} />
                </View>
              </Animated.View>
            ))}
          </View>
        ) : jadwalData.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <CalendarDays size={26} color="#94A3B8" />
            </View>
            <Text style={styles.emptyTitle}>Tidak Ada Jadwal</Text>
            <Text style={styles.emptyDesc}>
              Tidak ada jadwal pelajaran untuk kelas {userKelas || '-'} pada hari {selectedHari}.
            </Text>
          </View>
        ) : (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionHeaderLeft}>
                <View style={styles.sectionIconBox}>
                  <CalendarDays size={18} color="#1E257F" />
                </View>
                <Text style={styles.sectionTitle}>Jadwal Hari {selectedHari}</Text>
                {isViewingToday && (
                  <View style={styles.todayPill}>
                    <Text style={styles.todayPillText}>Hari Ini</Text>
                  </View>
                )}
              </View>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{sesiKbmCount} Jam</Text>
              </View>
            </View>

            <View>
              {jadwalData.map((item, idx) => {
                const isOngoing =
                  isViewingToday &&
                  !item.is_istirahat &&
                  item.startMin !== null &&
                  item.endMin !== null &&
                  nowMinutes >= item.startMin &&
                  nowMinutes < item.endMin;

                return (
                  <View
                    key={item.id || `${selectedHari}-${idx}`}
                    style={[
                      styles.scheduleRow,
                      idx > 0 && styles.rowDivider,
                      item.is_istirahat && styles.scheduleRowIstirahat,
                      isOngoing && styles.scheduleRowOngoing,
                    ]}
                  >
                    <View
                      style={[
                        styles.slotBox,
                        item.is_istirahat && styles.slotBoxIstirahat,
                        isOngoing && styles.slotBoxOngoing,
                      ]}
                    >
                      {item.is_istirahat ? (
                        <Coffee size={18} color="#92400E" />
                      ) : (
                        <>
                          <Text style={[styles.slotLabel, isOngoing && styles.slotTextOngoing]}>
                            JAM
                          </Text>
                          <Text style={[styles.slotNum, isOngoing && styles.slotTextOngoing]}>
                            {item.jam_ke}
                          </Text>
                        </>
                      )}
                    </View>

                    <View style={styles.infoSection}>
                      {item.is_istirahat ? (
                        <>
                          <Text style={styles.istirahatTitle}>Istirahat</Text>
                          <View style={styles.metaRow}>
                            <Clock size={13} color="#92400E" />
                            <Text style={styles.istirahatTime}>{item.waktu}</Text>
                          </View>
                        </>
                      ) : (
                        <>
                          <View style={styles.titleBadgeRow}>
                            <Text style={styles.mapelTitle} numberOfLines={2}>
                              {item.mapel}
                            </Text>
                            {isOngoing && (
                              <View style={styles.todayPill}>
                                <Text style={styles.todayPillText}>Berlangsung</Text>
                              </View>
                            )}
                          </View>
                          <View style={styles.metaRow}>
                            <Clock size={13} color="#64748B" />
                            <Text style={styles.metaText}>{item.waktu}</Text>
                          </View>
                          <View style={styles.metaRow}>
                            <User size={13} color="#64748B" />
                            <Text style={styles.metaText} numberOfLines={1}>
                              {item.guru}
                            </Text>
                          </View>
                        </>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: GOLDEN.space.md,
    paddingBottom: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  backBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: GOLDEN.text.md, lineHeight: GOLDEN.leading.md, fontWeight: '700', color: '#FFFFFF' },
  headerSubtitle: { fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#E0E7FF', marginTop: 2 },

  scrollView: { flex: 1 },
  scrollContent: { padding: GOLDEN.space.md, gap: GOLDEN.space.md },

  kpiRow: { flexDirection: 'row', gap: GOLDEN.space.sm },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  kpiLabel: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.4,
  },
  kpiValuePrimary: {
    fontSize: GOLDEN.text.lg,
    lineHeight: GOLDEN.leading.lg,
    fontWeight: '800',
    color: '#1E257F',
    marginTop: GOLDEN.space.xs,
    fontVariant: ['tabular-nums'],
  },
  kpiValueDark: {
    fontSize: GOLDEN.text.lg,
    lineHeight: GOLDEN.leading.lg,
    fontWeight: '800',
    color: '#1A1818',
    marginTop: GOLDEN.space.xs,
  },
  kpiSubRow: { flexDirection: 'row', alignItems: 'center', gap: GOLDEN.space['2xs'], marginTop: GOLDEN.space['2xs'] },
  kpiSub: { fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#64748B', flexShrink: 1 },

  daySelectorCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  daySelectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  daySelectorLabel: {
    fontSize: GOLDEN.text.xs,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  todayShortcutBtn: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space.xs,
    borderRadius: GOLDEN.radius.pill,
  },
  todayShortcutText: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#1E257F' },
  daysRow: { flexDirection: 'row', gap: GOLDEN.space.sm, paddingVertical: 2 },
  dayChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  dayChipActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  dayChipText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#475569' },
  dayChipTextActive: { color: '#FFFFFF' },
  todayPill: {
    backgroundColor: '#84D43F',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: 2,
    borderRadius: GOLDEN.radius.pill,
  },
  todayPillText: { fontSize: GOLDEN.text.xs, fontWeight: '800', color: '#1E257F' },

  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    gap: GOLDEN.space.sm,
  },
  sectionHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    minWidth: 0,
  },
  sectionIconBox: {
    width: 38,
    height: 38,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1E257F', flexShrink: 1 },
  countPill: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space['2xs'],
    borderRadius: GOLDEN.radius.pill,
  },
  countPillText: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#1E257F' },

  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    gap: GOLDEN.space.md,
    backgroundColor: '#FFFFFF',
  },
  scheduleRowIstirahat: { backgroundColor: '#FFFBEB' },
  scheduleRowOngoing: { backgroundColor: '#F5F6FF' },
  rowDivider: { borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  slotBox: {
    width: 54,
    height: 54,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotBoxIstirahat: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A' },
  slotBoxOngoing: { backgroundColor: '#1E257F' },
  slotLabel: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#1E257F', opacity: 0.78 },
  slotNum: { fontSize: GOLDEN.text.base, fontWeight: '800', color: '#1E257F', fontVariant: ['tabular-nums'] },
  slotTextOngoing: { color: '#FFFFFF' },

  infoSection: { flex: 1, minWidth: 0, gap: GOLDEN.space.xs },
  titleBadgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: GOLDEN.space.xs },
  mapelTitle: { fontSize: GOLDEN.text.base, lineHeight: GOLDEN.leading.base, fontWeight: '700', color: '#1A1818' },
  istirahatTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#92400E' },
  istirahatTime: { fontSize: GOLDEN.text.sm, fontWeight: '600', color: '#92400E', fontVariant: ['tabular-nums'] },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: GOLDEN.space.xs },
  metaText: { fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#64748B', fontWeight: '500', flexShrink: 1 },

  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.lg,
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  emptyIconWrap: {
    width: 54,
    height: 54,
    borderRadius: GOLDEN.radius.lg,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1A1818' },
  emptyDesc: { fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#64748B', textAlign: 'center' },

  skeletonIcon: { width: 38, height: 38, borderRadius: GOLDEN.radius.md, backgroundColor: '#E2E8F0' },
  skeletonTitle: { width: 130, height: 16, borderRadius: GOLDEN.radius.sm, backgroundColor: '#E2E8F0' },
  skeletonSlot: { width: 54, height: 54, borderRadius: GOLDEN.radius.md, backgroundColor: '#E2E8F0' },
  skeletonLine: { height: 16, borderRadius: GOLDEN.radius.sm, backgroundColor: '#E2E8F0' },
});
