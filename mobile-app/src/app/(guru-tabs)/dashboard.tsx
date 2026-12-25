import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Platform,
  DeviceEventEmitter,
  ToastAndroid,
  TouchableOpacity,
  RefreshControl,
  Modal,
  StatusBar,
  Animated,
  Pressable,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Picker } from '@react-native-picker/picker';
import { supabase } from '../../../services/supabaseClient';
import {
  Bell,
  Clock,
  CheckCircle2,
  AlertCircle,
  Megaphone,
  Calendar,
  ArrowUpRight,
  ChevronDown,
  SlidersHorizontal,
  Briefcase,
  X,
  RotateCcw,
} from 'lucide-react-native';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchRoleDashboardBundle,
  canAccessRoute,
} from '../../utils/dashboardHelper';
import RoleDashboardSections from '../../components/dashboard/RoleDashboardSections';
import { getSapaanPegawai } from '../../utils/sapaanHelper';
import { trackMobilePlatformUsage } from '../../utils/platformTracker';

function DashboardGuruSkeleton() {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={{ gap: 14 }}>
      {/* Skeleton Kartu Identitas & Periode */}
      <View style={styles.card}>
        <Animated.View style={[styles.skelLine, { width: '58%', height: 20, opacity: pulse }]} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Animated.View style={[styles.skelPill, { width: 108, opacity: pulse }]} />
          <Animated.View style={[styles.skelPill, { width: 88, opacity: pulse }]} />
        </View>
        <Animated.View style={[styles.skelBlock, { height: 44, opacity: pulse }]} />
      </View>

      {/* Skeleton Presensi Saya */}
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Animated.View style={[styles.skelLine, { width: '48%', height: 15, opacity: pulse }]} />
          <Animated.View style={[styles.skelPill, { width: 84, opacity: pulse }]} />
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Animated.View style={[styles.skelBlock, { flex: 1, height: 68, opacity: pulse }]} />
          <Animated.View style={[styles.skelBlock, { flex: 1, height: 68, opacity: pulse }]} />
        </View>
      </View>

      {/* Skeleton Pengumuman */}
      <View style={styles.card}>
        <Animated.View style={[styles.skelLine, { width: '45%', height: 15, opacity: pulse }]} />
        <Animated.View style={[styles.skelBlock, { height: 56, opacity: pulse }]} />
        <Animated.View style={[styles.skelBlock, { height: 56, opacity: pulse }]} />
      </View>

      {/* Skeleton Widget Jabatan */}
      <View style={styles.card}>
        <Animated.View style={[styles.skelLine, { width: '52%', height: 16, opacity: pulse }]} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Animated.View style={[styles.skelBlock, { width: '48%', height: 74, opacity: pulse }]} />
          <Animated.View style={[styles.skelBlock, { width: '48%', height: 74, opacity: pulse }]} />
        </View>
      </View>
    </View>
  );
}

export default function DashboardGuru() {
  const insets = useSafeAreaInsets();
  const [userData, setUserData] = useState<any>(null);
  const [hasUnreadNotif, setHasUnreadNotif] = useState(false);

  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);
  const [filterTahun, setFilterTahun] = useState(() => getDefaultTahunPelajaran());
  const [filterSemester, setFilterSemester] = useState<string>(() => getDefaultSemester());
  const [isPeriodModalOpen, setIsPeriodModalOpen] = useState(false);

  const [bundle, setBundle] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [highlightedRoleId, setHighlightedRoleId] = useState<string | null>(null);
  const [expandTarget, setExpandTarget] = useState<{ id: string; seq: number } | null>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const roleContainerYRef = useRef(0);
  const sectionOffsetsRef = useRef<Record<string, number>>({});
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const handleSectionLayout = useCallback((sectionId: string, y: number) => {
    sectionOffsetsRef.current[sectionId] = y;
  }, []);

  const handleJumpToRole = useCallback((role: any, idx: number) => {
    const sectionId = `role-section-${role.key}-${idx}`;
    setExpandTarget({ id: sectionId, seq: Date.now() });
    setHighlightedRoleId(sectionId);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedRoleId((prev) => (prev === sectionId ? null : prev));
    }, 1500);

    setTimeout(() => {
      const relativeY = sectionOffsetsRef.current[sectionId] ?? 0;
      const targetY = Math.max(roleContainerYRef.current + relativeY - 12, 0);
      scrollViewRef.current?.scrollTo({ y: targetY, animated: true });
    }, 60);
  }, []);

  const checkUnreadNotif = useCallback(async () => {
    try {
      const lastRead = await AsyncStorage.getItem('pengumuman_last_read');
      const { data } = await supabase
        .from('cms_pengumuman')
        .select('created_at')
        .eq('status', 'Aktif')
        .in('target', ['Guru', 'Semua', 'Publik'])
        .order('created_at', { ascending: false })
        .limit(1);
      if (data && data.length > 0) {
        const latestCreatedAt = data[0].created_at;
        setHasUnreadNotif(!lastRead || latestCreatedAt > lastRead);
      } else {
        setHasUnreadNotif(false);
      }
    } catch {
      setHasUnreadNotif(false);
    }
  }, []);

  const loadDashboard = useCallback(
    async (targetUser?: any, silent = false) => {
      const u = targetUser || userData;
      if (!u?.id) return;
      if (!silent) setIsLoading(true);
      setErrorMsg('');
      try {
        const data = await fetchRoleDashboardBundle(supabase, {
          user: u,
          tahunAjaran: filterTahun,
          semester: filterSemester,
        });
        setBundle(data);
      } catch (err) {
        console.error('Gagal memuat Beranda Guru:', err);
        setErrorMsg('Gagal memuat ringkasan dashboard. Tarik ke bawah atau coba lagi.');
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [userData, filterTahun, filterSemester]
  );

  useEffect(() => {
    const initUser = async () => {
      const userStr = await AsyncStorage.getItem('user_guru');
      if (userStr) {
        try {
          const parsed = JSON.parse(userStr);
          setUserData(parsed);
          if (parsed?.id) {
            trackMobilePlatformUsage({
              userRole: 'guru',
              userId: parsed.id,
              userName: parsed.nama || '',
              userInfo: parsed.jabatan || parsed.role || '',
            });
          }
          await loadDashboard(parsed);
        } catch {
          setIsLoading(false);
        }
      } else {
        setIsLoading(false);
      }
    };

    initUser();
    checkUnreadNotif();

    const listener = DeviceEventEmitter.addListener('globalRefresh', async () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui Beranda...', ToastAndroid.SHORT);
      }
      const userStr = await AsyncStorage.getItem('user_guru');
      if (userStr) {
        const parsed = JSON.parse(userStr);
        setUserData(parsed);
        loadDashboard(parsed, true);
      }
      checkUnreadNotif();
    });

    return () => listener.remove();
  }, []);

  useEffect(() => {
    if (userData?.id) {
      loadDashboard(userData);
    }
  }, [filterTahun, filterSemester]);

  const onPullRefresh = () => {
    setRefreshing(true);
    loadDashboard(userData, true);
    checkUnreadNotif();
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 10) return 'Selamat Pagi';
    if (hour < 15) return 'Selamat Siang';
    if (hour < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return '-';
    try {
      return new Date(dateString).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return dateString;
    }
  };

  const orderedRoles = bundle?.orderedRoles || [];
  const myPresensi = bundle?.myPresensiToday || null;
  const pengumuman = bundle?.pengumuman || [];
  const allowedPermissions = bundle?.allowedPermissions || [];
  const todayLabel = `${getGreeting()} · ${bundle?.todayDayName || 'Hari Ini'}, ${formatDate(new Date().toISOString())}`;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED SOLID HEADER (Standar SKILL.md 4B: Solid #1E257F, Tepi Bawah Lurus, Dinamis Safe Area) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Dashboard Pegawai
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {todayLabel}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.bellButton}
            onPress={() => router.push('/pengumuman' as any)}
            activeOpacity={0.8}
            hitSlop={8}
            accessibilityLabel="Buka pengumuman sekolah"
          >
            <Bell size={20} color="#FFFFFF" />
            {hasUnreadNotif && <View style={styles.bellBadgeDot} />}
          </TouchableOpacity>
        </View>
      </View>

      {/* BODY SCROLLABLE */}
      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 84 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* ERROR STATE */}
        {errorMsg ? (
          <View style={styles.errorCard}>
            <View style={styles.errorTextRow}>
              <AlertCircle size={18} color="#B91C1C" />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => loadDashboard(userData)}
              activeOpacity={0.8}
            >
              <RotateCcw size={13} color="#FFFFFF" />
              <Text style={styles.retryBtnText}>Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {isLoading && !bundle ? (
          <DashboardGuruSkeleton />
        ) : (
          <>
            {/* KARTU IDENTITAS PEGAWAI & FILTER PERIODE (Di dalam Body, bukan Header) */}
            <View style={styles.identityCard}>
              <Text style={styles.identityCaption}>Identitas &amp; Periode Aktif</Text>
              <Text style={styles.identityName} numberOfLines={2}>
                {userData?.nama || 'Guru / Pegawai'}
              </Text>

              <View style={styles.rolesWrap}>
                {orderedRoles.length > 0 ? (
                  orderedRoles.map((r: any, idx: number) => (
                    <TouchableOpacity
                      key={`${r.key}-${idx}`}
                      style={[styles.roleBadge, r.isPrimary && styles.roleBadgePrimary]}
                      onPress={() => handleJumpToRole(r, idx)}
                      activeOpacity={0.78}
                      accessibilityRole="button"
                      accessibilityLabel={`Lihat ringkasan ${r.label}`}
                    >
                      <Text style={[styles.roleText, r.isPrimary && styles.roleTextPrimary]}>
                        {r.label}
                      </Text>
                      <ChevronDown size={12} color="#1E257F" />
                    </TouchableOpacity>
                  ))
                ) : (
                  <View style={styles.roleBadge}>
                    <Text style={styles.roleText}>Belum ada jabatan ditetapkan</Text>
                  </View>
                )}
              </View>

              <TouchableOpacity
                style={styles.periodSelector}
                onPress={() => setIsPeriodModalOpen(true)}
                activeOpacity={0.8}
              >
                <SlidersHorizontal size={15} color="#1E257F" />
                <Text style={styles.periodSelectorText} numberOfLines={1}>
                  TP {filterTahun} · Semester {filterSemester}
                </Text>
                <View style={styles.periodChangePill}>
                  <Text style={styles.periodChangeText}>Ubah</Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* 1. STATUS PRESENSI SAYA HARI INI */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardTitleLeft}>
                  <Clock size={17} color="#1E257F" />
                  <Text style={styles.cardTitle}>Presensi Saya Hari Ini</Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    myPresensi ? styles.statusPillOk : styles.statusPillWarn,
                  ]}
                >
                  {myPresensi ? (
                    <CheckCircle2 size={12} color="#047857" />
                  ) : (
                    <AlertCircle size={12} color="#92400E" />
                  )}
                  <Text
                    style={[
                      styles.statusPillText,
                      myPresensi ? { color: '#047857' } : { color: '#92400E' },
                    ]}
                  >
                    {myPresensi ? myPresensi.status || 'Tercatat' : 'Belum Presensi'}
                  </Text>
                </View>
              </View>

              {myPresensi ? (
                <View style={styles.presensiGrid}>
                  <View style={[styles.presensiBox, { backgroundColor: '#F8F9FA', borderColor: '#E2E8F0' }]}>
                    <View style={styles.presensiLabelRow}>
                      <CheckCircle2 size={13} color="#047857" />
                      <Text style={[styles.presensiLabel, { color: '#475569' }]}>Jam Datang</Text>
                    </View>
                    <Text style={[styles.presensiTime, { color: '#047857' }]}>
                      {myPresensi.waktu_datang ? String(myPresensi.waktu_datang).slice(0, 5) : '-'}
                    </Text>
                  </View>
                  <View style={[styles.presensiBox, { backgroundColor: '#F8F9FA', borderColor: '#E2E8F0' }]}>
                    <View style={styles.presensiLabelRow}>
                      <Calendar size={13} color="#1E257F" />
                      <Text style={[styles.presensiLabel, { color: '#475569' }]}>Jam Pulang</Text>
                    </View>
                    <Text style={[styles.presensiTime, { color: '#1E257F' }]}>
                      {myPresensi.waktu_pulang ? String(myPresensi.waktu_pulang).slice(0, 5) : 'Belum'}
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={styles.presensiWarnBox}>
                  <AlertCircle size={16} color="#92400E" />
                  <Text style={styles.presensiWarnText}>
                    {getSapaanPegawai()} belum tercatat melakukan presensi pegawai hari ini.
                  </Text>
                </View>
              )}

              {canAccessRoute(allowedPermissions, '/presensi-guru') && (
                <TouchableOpacity
                  style={styles.cardActionBtn}
                  onPress={() => router.push('/(guru-tabs)/presensi' as any)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.cardActionBtnText}>Buka Presensi Pegawai</Text>
                  <ArrowUpRight size={14} color="#1E257F" />
                </TouchableOpacity>
              )}
            </View>

            {/* 2. PENGUMUMAN SEKOLAH TERBARU */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardTitleLeft}>
                  <Megaphone size={17} color="#1E257F" />
                  <Text style={styles.cardTitle}>Pengumuman Sekolah</Text>
                </View>
                {canAccessRoute(allowedPermissions, '/cms-pengumuman') && (
                  <TouchableOpacity
                    onPress={() => router.push('/pengumuman' as any)}
                    style={styles.headerLinkBtn}
                    activeOpacity={0.75}
                    hitSlop={8}
                  >
                    <Text style={styles.headerLinkText}>Kelola</Text>
                    <ArrowUpRight size={13} color="#1E257F" />
                  </TouchableOpacity>
                )}
              </View>

              {pengumuman.length === 0 ? (
                <View style={styles.emptyCardInner}>
                  <Megaphone size={22} color="#94A3B8" />
                  <Text style={styles.emptyCardTitle}>Belum ada pengumuman aktif</Text>
                  <Text style={styles.emptyCardSub}>
                    Pengumuman sekolah terbaru untuk guru akan muncul di sini.
                  </Text>
                </View>
              ) : (
                <View>
                  {pengumuman.map((item: any, idx: number) => (
                    <View
                      key={item.id}
                      style={[
                        styles.pengumumanRow,
                        idx > 0 && styles.pengumumanRowDivider,
                      ]}
                    >
                      <View style={styles.pengumumanTopRow}>
                        <Text style={styles.pengumumanTitle} numberOfLines={2}>
                          {item.judul}
                        </Text>
                        <View style={styles.pengumumanDatePill}>
                          <Text style={styles.pengumumanDate}>{formatDate(item.created_at)}</Text>
                        </View>
                      </View>
                      <Text style={styles.pengumumanBody} numberOfLines={2}>
                        {item.isi}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* 3. TUMPUKAN WIDGET PER JABATAN */}
            {orderedRoles.length > 0 ? (
              <View
                onLayout={(e) => {
                  roleContainerYRef.current = e.nativeEvent.layout.y;
                }}
              >
                <RoleDashboardSections
                  orderedRoles={orderedRoles}
                  rolesData={bundle?.rolesData || {}}
                  classBreakdown={bundle?.classBreakdown || []}
                  totalSiswaSummary={bundle?.totalSiswaSummary}
                  allowedPermissions={allowedPermissions}
                  tahunAjaran={filterTahun}
                  semester={filterSemester}
                  onNavigate={(mobileRoute) => router.push(mobileRoute as any)}
                  highlightedRoleId={highlightedRoleId}
                  expandTarget={expandTarget}
                  onSectionLayout={handleSectionLayout}
                />
              </View>
            ) : (
              <View style={styles.emptyRoleCard}>
                <View style={styles.emptyRoleIcon}>
                  <Briefcase size={24} color="#1E257F" />
                </View>
                <Text style={styles.emptyRoleTitle}>Jabatan Belum Ditetapkan</Text>
                <Text style={styles.emptyRoleSub}>
                  Hubungi Operator Sekolah untuk menetapkan jabatan {getSapaanPegawai()} agar ringkasan dashboard muncul.
                </Text>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* BOTTOM SHEET FILTER PERIODE (Standar SKILL.md 4H) */}
      <Modal
        visible={isPeriodModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsPeriodModalOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setIsPeriodModalOpen(false)}
          />
          <View style={styles.sheetContainer}>
            {/* Header Tetap */}
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Pilih Periode Dashboard</Text>
              <TouchableOpacity
                onPress={() => setIsPeriodModalOpen(false)}
                style={styles.sheetCloseBtn}
                activeOpacity={0.75}
                hitSlop={8}
                accessibilityLabel="Tutup pilihan periode"
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            {/* Body Scrollable */}
            <ScrollView
              style={styles.sheetBody}
              contentContainerStyle={{ paddingBottom: 8 }}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.modalLabel}>Tahun Pelajaran</Text>
              <View style={styles.pickerBox}>
                <Picker selectedValue={filterTahun} onValueChange={setFilterTahun}>
                  {tahunOptions.map((tp) => (
                    <Picker.Item key={tp} label={`TP ${tp}`} value={tp} />
                  ))}
                </Picker>
              </View>

              <Text style={styles.modalLabel}>Semester</Text>
              <View style={styles.pickerBox}>
                <Picker selectedValue={filterSemester} onValueChange={setFilterSemester}>
                  <Picker.Item label="Semester Ganjil" value="Ganjil" />
                  <Picker.Item label="Semester Genap" value="Genap" />
                </Picker>
              </View>
            </ScrollView>

            {/* Footer Tetap dengan Safe Area Bawah */}
            <View
              style={[
                styles.sheetFooter,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              <TouchableOpacity
                style={styles.sheetDoneBtn}
                onPress={() => setIsPeriodModalOpen(false)}
                activeOpacity={0.85}
              >
                <Text style={styles.sheetDoneText}>Terapkan Periode</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingBottom: 14,
    paddingHorizontal: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: '#E0E7FF',
    fontSize: 12,
    marginTop: 2,
  },
  bellButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadgeDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#84D43F',
  },

  scrollContent: {
    padding: 16,
    gap: 14,
  },

  identityCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    gap: 10,
  },
  identityCaption: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  identityName: {
    fontSize: 19,
    fontWeight: '700',
    color: '#1E257F',
    marginTop: -4,
  },
  rolesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  roleBadgePrimary: {
    backgroundColor: '#84D43F',
  },
  roleText: { color: '#1E257F', fontSize: 11, fontWeight: '700' },
  roleTextPrimary: { color: '#1E257F' },
  periodSelector: {
    marginTop: 2,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  periodSelectorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#1A1818',
  },
  periodChangePill: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  periodChangeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E257F',
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1A1818',
  },
  headerLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: 32,
    paddingHorizontal: 4,
  },
  headerLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E257F',
  },

  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  statusPillOk: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  statusPillWarn: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  presensiGrid: { flexDirection: 'row', gap: 10 },
  presensiBox: {
    flex: 1,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  presensiLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  presensiLabel: { fontSize: 11, fontWeight: '700' },
  presensiTime: { fontSize: 19, fontWeight: '700', marginTop: 4 },
  presensiWarnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
  },
  presensiWarnText: { flex: 1, fontSize: 12, color: '#92400E', lineHeight: 18 },
  cardActionBtn: {
    backgroundColor: '#ECEEFF',
    minHeight: 42,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cardActionBtnText: { fontSize: 12, fontWeight: '700', color: '#1E257F' },

  emptyCardInner: {
    backgroundColor: '#F8F9FA',
    borderRadius: 12,
    paddingVertical: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 4,
  },
  emptyCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginTop: 2,
  },
  emptyCardSub: {
    fontSize: 12,
    color: '#475569',
    textAlign: 'center',
  },

  pengumumanRow: {
    paddingVertical: 10,
  },
  pengumumanRowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  pengumumanTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  pengumumanTitle: { flex: 1, fontSize: 13, fontWeight: '700', color: '#1E257F', lineHeight: 18 },
  pengumumanDatePill: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  pengumumanDate: { fontSize: 10, fontWeight: '700', color: '#1E257F' },
  pengumumanBody: { fontSize: 12, color: '#475569', marginTop: 4, lineHeight: 18 },

  emptyRoleCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyRoleIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyRoleTitle: { fontSize: 14, fontWeight: '700', color: '#1A1818' },
  emptyRoleSub: { fontSize: 12, color: '#475569', textAlign: 'center', lineHeight: 18 },

  errorCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  errorTextRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: '#991B1B',
    lineHeight: 18,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#B91C1C',
    paddingHorizontal: 14,
    minHeight: 38,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },

  skelLine: {
    backgroundColor: '#E2E8F0',
    borderRadius: 8,
  },
  skelPill: {
    height: 24,
    backgroundColor: '#E2E8F0',
    borderRadius: 99,
  },
  skelBlock: {
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
  },

  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: '#1E257F' },
  sheetCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8F9FA',
  },
  sheetBody: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  modalLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  pickerBox: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    marginBottom: 14,
    overflow: 'hidden',
  },
  sheetFooter: {
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  sheetDoneBtn: {
    backgroundColor: '#1E257F',
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetDoneText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});
