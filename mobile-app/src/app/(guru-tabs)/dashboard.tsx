import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Platform,
  DeviceEventEmitter,
  ToastAndroid,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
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
  SlidersHorizontal,
  Briefcase,
  X,
} from 'lucide-react-native';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchRoleDashboardBundle,
  canAccessRoute,
  WEB_TO_MOBILE_ROUTE,
} from '../../utils/dashboardHelper';
import RoleDashboardSections from '../../components/dashboard/RoleDashboardSections';
import { getSapaanPegawai } from '../../utils/sapaanHelper';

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
      try {
        const data = await fetchRoleDashboardBundle(supabase, {
          user: u,
          tahunAjaran: filterTahun,
          semester: filterSemester,
        });
        setBundle(data);
      } catch (err) {
        console.error('Gagal memuat Beranda Guru:', err);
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

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={['#1E257F', '#2d37a8']}
        style={[styles.header, { paddingTop: Math.max(insets.top, 20) + 14 }]}
      >
        <View style={styles.headerTopRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.welcomeText}>{getGreeting()},</Text>
            <Text style={styles.nameText} numberOfLines={1}>
              {userData?.nama || 'Guru / Pegawai'}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.bellButton}
            onPress={() => router.push('/pengumuman' as any)}
            activeOpacity={0.8}
          >
            <Bell size={20} color="#ffffff" />
            {hasUnreadNotif && <View style={styles.bellBadgeDot} />}
          </TouchableOpacity>
        </View>

        {/* Badge Seluruh Jabatan */}
        <View style={styles.rolesWrap}>
          {orderedRoles.length > 0 ? (
            orderedRoles.map((r: any, idx: number) => (
              <View
                key={`${r.key}-${idx}`}
                style={[styles.roleBadge, r.isPrimary && styles.roleBadgePrimary]}
              >
                <Text style={[styles.roleText, r.isPrimary && styles.roleTextPrimary]}>
                  {r.label}
                </Text>
              </View>
            ))
          ) : (
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>
                {isLoading ? 'Memuat jabatan...' : 'Pegawai / Guru'}
              </Text>
            </View>
          )}
        </View>

        {/* Pill Filter Periode Ringkas */}
        <TouchableOpacity
          style={styles.periodPill}
          onPress={() => setIsPeriodModalOpen(true)}
          activeOpacity={0.85}
        >
          <SlidersHorizontal size={13} color="#1E257F" />
          <Text style={styles.periodPillText}>
            TP {filterTahun} • Semester {filterSemester}
          </Text>
          <Text style={styles.periodPillChange}>Ubah</Text>
        </TouchableOpacity>
      </LinearGradient>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} colors={['#1E257F']} />
        }
      >
        {/* 1. STATUS PRESENSI SAYA HARI INI */}
        <View style={styles.commonCard}>
          <View style={styles.commonHeaderRow}>
            <View style={styles.commonTitleLeft}>
              <Clock size={17} color="#1E257F" />
              <Text style={styles.commonCardTitle}>Presensi Saya Hari Ini</Text>
            </View>
            <View
              style={[
                styles.statusPill,
                myPresensi ? styles.statusPillOk : styles.statusPillWarn,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  myPresensi ? { color: '#047857' } : { color: '#b45309' },
                ]}
              >
                {myPresensi ? myPresensi.status || 'Tercatat' : 'Belum Presensi'}
              </Text>
            </View>
          </View>

          {myPresensi ? (
            <View style={styles.presensiGrid}>
              <View style={[styles.presensiBox, { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' }]}>
                <View style={styles.presensiLabelRow}>
                  <CheckCircle2 size={13} color="#047857" />
                  <Text style={[styles.presensiLabel, { color: '#047857' }]}>Jam Datang</Text>
                </View>
                <Text style={[styles.presensiTime, { color: '#065f46' }]}>
                  {myPresensi.waktu_datang ? String(myPresensi.waktu_datang).slice(0, 5) : '-'}
                </Text>
              </View>
              <View style={[styles.presensiBox, { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }]}>
                <View style={styles.presensiLabelRow}>
                  <Calendar size={13} color="#1d4ed8" />
                  <Text style={[styles.presensiLabel, { color: '#1d4ed8' }]}>Jam Pulang</Text>
                </View>
                <Text style={[styles.presensiTime, { color: '#1e3a8a' }]}>
                  {myPresensi.waktu_pulang ? String(myPresensi.waktu_pulang).slice(0, 5) : 'Belum'}
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.presensiWarnBox}>
              <AlertCircle size={16} color="#d97706" />
              <Text style={styles.presensiWarnText}>
                {getSapaanPegawai()} belum tercatat melakukan presensi pegawai hari ini.
              </Text>
            </View>
          )}

          {canAccessRoute(allowedPermissions, '/presensi-guru') && (
            <TouchableOpacity
              style={styles.commonActionBtn}
              onPress={() => router.push('/(guru-tabs)/presensi' as any)}
              activeOpacity={0.8}
            >
              <Text style={styles.commonActionBtnText}>Buka Presensi Pegawai</Text>
              <ArrowUpRight size={14} color="#1E257F" />
            </TouchableOpacity>
          )}
        </View>

        {/* 2. PENGUMUMAN SEKOLAH TERBARU (3 ITEM) */}
        <View style={styles.commonCard}>
          <View style={styles.commonHeaderRow}>
            <View style={styles.commonTitleLeft}>
              <Megaphone size={17} color="#1E257F" />
              <Text style={styles.commonCardTitle}>Pengumuman Sekolah</Text>
            </View>
            {canAccessRoute(allowedPermissions, '/cms-pengumuman') && (
              <TouchableOpacity
                onPress={() => router.push('/pengumuman' as any)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
              >
                <Text style={{ fontSize: 12, fontWeight: 'bold', color: '#1E257F' }}>Kelola</Text>
                <ArrowUpRight size={13} color="#1E257F" />
              </TouchableOpacity>
            )}
          </View>

          {pengumuman.length === 0 ? (
            <Text style={styles.emptyPengumuman}>Belum ada pengumuman aktif untuk guru.</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {pengumuman.map((item: any) => (
                <View key={item.id} style={styles.pengumumanItem}>
                  <View style={styles.pengumumanTopRow}>
                    <Text style={styles.pengumumanTitle} numberOfLines={1}>
                      {item.judul}
                    </Text>
                    <Text style={styles.pengumumanDate}>{formatDate(item.created_at)}</Text>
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
        {isLoading && !bundle ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color="#1E257F" />
            <Text style={styles.loadingText}>Memuat dashboard jabatan {getSapaanPegawai()}...</Text>
          </View>
        ) : orderedRoles.length > 0 ? (
          <RoleDashboardSections
            orderedRoles={orderedRoles}
            rolesData={bundle?.rolesData || {}}
            classBreakdown={bundle?.classBreakdown || []}
            totalSiswaSummary={bundle?.totalSiswaSummary}
            allowedPermissions={allowedPermissions}
            tahunAjaran={filterTahun}
            semester={filterSemester}
            onNavigate={(mobileRoute) => router.push(mobileRoute as any)}
          />
        ) : (
          <View style={styles.loadingCard}>
            <Briefcase size={30} color="#94a3b8" />
            <Text style={{ fontSize: 14, fontWeight: 'bold', color: '#334155', marginTop: 6 }}>
              Jabatan Belum Ditetapkan
            </Text>
            <Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center' }}>
              Hubungi Operator Sekolah untuk menetapkan jabatan {getSapaanPegawai()} agar ringkasan dashboard muncul.
            </Text>
          </View>
        )}

        <View style={{ height: 110 }} />
      </ScrollView>

      {/* MODAL FILTER PERIODE TP & SEMESTER */}
      <Modal visible={isPeriodModalOpen} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pilih Periode Dashboard</Text>
              <TouchableOpacity onPress={() => setIsPeriodModalOpen(false)}>
                <X size={22} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalLabel}>Tahun Pelajaran</Text>
            <View style={styles.pickerBox}>
              <Picker selectedValue={filterTahun} onValueChange={setFilterTahun}>
                {tahunOptions.map((tp) => (
                  <Picker.Item key={tp} label={tp} value={tp} />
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

            <TouchableOpacity
              style={styles.modalDoneBtn}
              onPress={() => setIsPeriodModalOpen(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.modalDoneText}>Terapkan Periode</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: {
    paddingBottom: 26,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    elevation: 6,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  welcomeText: { color: '#c7d2fe', fontSize: 13, fontWeight: '600' },
  nameText: { color: '#ffffff', fontSize: 22, fontWeight: 'bold', marginTop: 2 },
  bellButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ef4444',
  },
  rolesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
  },
  roleBadge: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
  },
  roleBadgePrimary: {
    backgroundColor: '#84D43F',
  },
  roleText: { color: '#e0e7ff', fontSize: 11, fontWeight: '700' },
  roleTextPrimary: { color: '#1E257F' },
  periodPill: {
    marginTop: 14,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  periodPillText: { flex: 1, fontSize: 12, fontWeight: 'bold', color: '#1E257F' },
  periodPillChange: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#1E257F',
    backgroundColor: '#eef2ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },

  scrollContent: {
    padding: 16,
    gap: 14,
  },
  commonCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 12,
    elevation: 1,
  },
  commonHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  commonTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  commonCardTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#1e293b',
  },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 1,
  },
  statusPillOk: { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' },
  statusPillWarn: { backgroundColor: '#fffbeb', borderColor: '#fde68a' },
  statusPillText: { fontSize: 11, fontWeight: 'bold' },
  presensiGrid: { flexDirection: 'row', gap: 10 },
  presensiBox: {
    flex: 1,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  presensiLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  presensiLabel: { fontSize: 11, fontWeight: '600' },
  presensiTime: { fontSize: 18, fontWeight: 'bold', marginTop: 4 },
  presensiWarnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 10,
  },
  presensiWarnText: { flex: 1, fontSize: 12, color: '#92400e' },
  commonActionBtn: {
    backgroundColor: '#eef2ff',
    paddingVertical: 9,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  commonActionBtnText: { fontSize: 12, fontWeight: 'bold', color: '#1E257F' },

  emptyPengumuman: {
    fontSize: 12,
    color: '#94a3b8',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 10,
  },
  pengumumanItem: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  pengumumanTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pengumumanTitle: { flex: 1, fontSize: 13, fontWeight: 'bold', color: '#1E257F' },
  pengumumanDate: { fontSize: 10, fontWeight: '600', color: '#64748b' },
  pengumumanBody: { fontSize: 12, color: '#475569', marginTop: 4, lineHeight: 17 },

  loadingCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 32,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  loadingText: { fontSize: 12, color: '#64748b', fontWeight: '600' },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalBox: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 16, fontWeight: 'bold', color: '#1E257F' },
  modalLabel: { fontSize: 12, fontWeight: 'bold', color: '#475569', marginBottom: 4 },
  pickerBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    marginBottom: 12,
    overflow: 'hidden',
  },
  modalDoneBtn: {
    backgroundColor: '#1E257F',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  modalDoneText: { color: '#ffffff', fontSize: 14, fontWeight: 'bold' },
});
