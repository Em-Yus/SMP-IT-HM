import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Platform,
  RefreshControl,
  Alert,
  StatusBar,
  KeyboardAvoidingView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../../services/supabaseClient';
import { checkSiswaCbtExamEligibility } from '../../utils/cbtKeuanganHelper';
import {
  Home,
  UserCircle,
  CalendarDays,
  Award,
  BookOpen,
  Trophy,
  Tent,
  GraduationCap,
  ClipboardCheck,
  ClipboardList,
  Wallet,
  Megaphone,
  Laptop,
  Search,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  List,
  X,
  Radio,
  RotateCcw,
} from 'lucide-react-native';

interface SiswaMenuItem {
  name: string;
  desc: string;
  icon: any;
  route: string;
  keywords?: string;
  isCbt?: boolean;
}

interface SiswaMenuGroup {
  id: string;
  title: string;
  icon: any;
  items: SiswaMenuItem[];
}

export default function SiswaMenuScreen() {
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [userData, setUserData] = useState<any>(null);
  const [activeCbtExam, setActiveCbtExam] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const checkActiveExam = async (user: any) => {
    try {
      const isAktif = (user?.status_keaktifan || '').trim().toLowerCase() === 'aktif';
      if (!isAktif) {
        setActiveCbtExam(null);
        return;
      }

      let allocatedJadwalIds: number[] = [];
      if (user.id) {
        const { data: pRuangData } = await supabase
          .from('cbt_peserta_ruang')
          .select('jadwal_id')
          .eq('siswa_id', user.id);
        if (pRuangData && pRuangData.length > 0) {
          allocatedJadwalIds = pRuangData
            .map((p: any) => Number(p.jadwal_id))
            .filter(Boolean);
        }
      }

      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const todayStr = `${year}-${month}-${day}`;
      const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;

      let cbtQuery = supabase
        .from('cbt_jadwal_ujian')
        .select(`
          id, nama_ujian, jenis_ujian, tanggal_ujian, jam_mulai, jam_selesai, durasi_menit, status,
          data_mapel(nama_mapel)
        `);

      if (allocatedJadwalIds.length > 0) {
        cbtQuery = cbtQuery.or(
          `id.in.(${allocatedJadwalIds.join(',')}),tanggal_ujian.eq.${todayStr}`
        );
      } else {
        cbtQuery = cbtQuery.eq('tanggal_ujian', todayStr);
      }

      const { data: jadwals } = await cbtQuery;
      if (jadwals && jadwals.length > 0) {
        const active = jadwals.find((j: any) => {
          const isAllocated = allocatedJadwalIds.includes(Number(j.id));
          if (allocatedJadwalIds.length > 0 && !isAllocated) return false;
          if (j.status === 'selesai' || j.status === 'dibatalkan') return false;
          const isToday = j.tanggal_ujian === todayStr;
          const mulai = j.jam_mulai?.slice(0, 5) || '00:00';
          const selesai = j.jam_selesai?.slice(0, 5) || '23:59';
          return isToday && currentTime >= mulai && currentTime <= selesai;
        });
        setActiveCbtExam(active || null);
      } else {
        setActiveCbtExam(null);
      }
    } catch (e) {
      console.error('Error checkActiveExam in menu:', e);
    }
  };

  const loadData = async () => {
    try {
      const savedLayout = await AsyncStorage.getItem('@siswa_menu_layout');
      if (savedLayout === 'list' || savedLayout === 'grid') {
        setViewMode(savedLayout);
      }

      const userStr = await AsyncStorage.getItem('user_siswa');
      if (userStr) {
        const parsed = JSON.parse(userStr);
        setUserData(parsed);
        await checkActiveExam(parsed);
      }
    } catch (e) {
      console.error('Error loadData menu siswa:', e);
    }
  };

  const handleToggleViewMode = async (mode: 'grid' | 'list') => {
    setViewMode(mode);
    try {
      await AsyncStorage.setItem('@siswa_menu_layout', mode);
    } catch {
      // Abaikan jika storage tidak tersedia
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [])
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadData();
    } finally {
      setRefreshing(false);
    }
  };

  const menuGroups: SiswaMenuGroup[] = useMemo(
    () => [
      {
        id: 'siswa-menu-utama',
        title: 'Menu Utama',
        icon: Home,
        items: [
          {
            name: 'Dashboard',
            desc: 'Ringkasan jadwal, presensi, & status',
            icon: Home,
            route: '/(tabs)/dashboard',
            keywords: 'beranda home ringkasan',
          },
          {
            name: 'Profil Saya',
            desc: 'Biodata pribadi, akademik, & orang tua',
            icon: UserCircle,
            route: '/(tabs)/profil',
            keywords: 'akun data diri nisn nipd',
          },
        ],
      },
      {
        id: 'siswa-akademik-ujian',
        title: 'Akademik & Ujian',
        icon: GraduationCap,
        items: [
          {
            name: 'Jadwal Pelajaran',
            desc: 'Jadwal mata pelajaran kelas mingguan',
            icon: CalendarDays,
            route: '/(tabs)/jadwal',
            keywords: 'mapel kelas harian mingguan',
          },
          {
            name: 'Presensi Saya',
            desc: 'Catatan kehadiran harian sekolah',
            icon: ClipboardCheck,
            route: '/(tabs)/presensi',
            keywords: 'absen hadir sakit izin alpha',
          },
          {
            name: 'Ujian CBT',
            desc: activeCbtExam
              ? 'Ujian sedang berlangsung'
              : 'Jadwal & pelaksanaan tes CBT',
            icon: Laptop,
            route: activeCbtExam
              ? `/cbt-ujian?jadwalId=${activeCbtExam.id}`
              : '/cbt-jadwal-siswa',
            keywords: 'tes ulangan pts pas psas psat soal',
            isCbt: true,
          },
          {
            name: 'Kisi-Kisi Ujian',
            desc: 'Materi & indikator persiapan ujian',
            icon: ClipboardList,
            route: '/kisi-kisi-ujian',
            keywords: 'materi indikator persiapan belajar',
          },
          {
            name: 'Nilai Akademik',
            desc: 'Rekap nilai tugas harian & ujian',
            icon: Award,
            route: '/(tabs)/nilai',
            keywords: 'tugas harian ulangan hasil belajar',
          },
          {
            name: 'Cetak Rapor',
            desc: 'Laporan & cetak hasil belajar semester',
            icon: GraduationCap,
            route: '/(tabs)/rapor',
            keywords: 'rapor digital laporan hasil belajar',
          },
        ],
      },
      {
        id: 'siswa-kesiswaan-keislaman',
        title: 'Kesiswaan & Keislaman',
        icon: BookOpen,
        items: [
          {
            name: 'Kelas Mengaji',
            desc: 'Pembinaan tahsin & tahfidz Al-Quran',
            icon: BookOpen,
            route: '/(tabs)/mengaji',
            keywords: 'tahsin tahfidz quran ngaji iqro',
          },
          {
            name: 'Prestasi Siswa',
            desc: 'Catatan penghargaan & kejuaraan lomba',
            icon: Trophy,
            route: '/(tabs)/prestasi',
            keywords: 'lomba penghargaan juara',
          },
          {
            name: 'Ekstrakurikuler',
            desc: 'Kegiatan pengembangan minat & bakat',
            icon: Tent,
            route: '/(tabs)/ekskul',
            keywords: 'ekskul bakat minat kegiatan',
          },
        ],
      },
      {
        id: 'siswa-keuangan-informasi',
        title: 'Keuangan & Informasi',
        icon: Wallet,
        items: [
          {
            name: 'Tagihan & Pembayaran',
            desc: 'Biaya mutu & riwayat pembayaran',
            icon: Wallet,
            route: '/(tabs)/tagihan',
            keywords: 'spp biaya mutu bayar tunggakan lunas',
          },
          {
            name: 'Pengumuman Sekolah',
            desc: 'Informasi & warta terbaru sekolah',
            icon: Megaphone,
            route: '/(tabs)/pengumuman',
            keywords: 'info berita warta edaran',
          },
        ],
      },
    ],
    [activeCbtExam]
  );

  const totalMenus = useMemo(
    () => menuGroups.reduce((acc, g) => acc + g.items.length, 0),
    [menuGroups]
  );

  const handleOpenActiveCbtExam = async () => {
    if (!activeCbtExam?.id) {
      router.push('/cbt-jadwal-siswa' as any);
      return;
    }
    if (userData?.id) {
      const elig = await checkSiswaCbtExamEligibility(userData.id, {
        jadwalId: activeCbtExam.id,
        namaUjian: activeCbtExam.nama_ujian,
        jenisUjian: activeCbtExam.jenis_ujian,
        tanggalUjian: activeCbtExam.tanggal_ujian,
      });
      if (!elig.isEligible) {
        Alert.alert(
          elig.reason === 'CHECK_ERROR'
            ? 'Gagal Memverifikasi Akses'
            : 'Akses Ujian Ditolak',
          elig.reason === 'CHECK_ERROR'
            ? elig.errorMessage ||
              'Tidak dapat memverifikasi status administrasi keuangan. Periksa koneksi internet kamu dan coba lagi.'
            : `Administrasi keuangan kamu belum lunas (Sisa tunggakan: Rp ${(
                elig.sisaTunggakan || 0
              ).toLocaleString(
                'id-ID'
              )}).\n\nHanya siswa yang sudah lunas atau memiliki izin resmi Kepala Sekolah yang dapat mengikuti ujian CBT.`
        );
        return;
      }
    }
    router.push({
      pathname: '/cbt-ujian' as any,
      params: { jadwalId: activeCbtExam.id },
    });
  };

  const handleNavigate = async (route: string) => {
    if (route.startsWith('/cbt-ujian')) {
      await handleOpenActiveCbtExam();
      return;
    }
    router.push(route as any);
  };

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menuGroups
      .filter((grp) => selectedGroupId === 'all' || grp.id === selectedGroupId)
      .map((grp) => {
        if (!q) return grp;
        const filtered = grp.items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            item.desc.toLowerCase().includes(q) ||
            (item.keywords || '').toLowerCase().includes(q) ||
            grp.title.toLowerCase().includes(q)
        );
        return { ...grp, items: filtered };
      })
      .filter((grp) => grp.items.length > 0);
  }, [menuGroups, selectedGroupId, searchQuery]);

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const handleResetFilter = () => {
    setSearchQuery('');
    setSelectedGroupId('all');
  };

  const isSearching = searchQuery.trim().length > 0;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED HEADER BIRU PRIMER SOLID (Standar SKILL.md 4B) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Menu Siswa
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {userData?.nama || 'Siswa'}
            {userData?.kelas ? ` • Kelas ${userData.kelas}` : ''}
          </Text>
        </View>

        <View style={styles.viewToggleGroup}>
          <TouchableOpacity
            style={[styles.viewToggleBtn, viewMode === 'grid' && styles.viewToggleBtnActive]}
            onPress={() => handleToggleViewMode('grid')}
            activeOpacity={0.75}
            accessibilityLabel="Tampilan kotak menu"
          >
            <LayoutGrid
              size={17}
              color={viewMode === 'grid' ? '#1E257F' : 'rgba(255,255,255,0.8)'}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewToggleBtn, viewMode === 'list' && styles.viewToggleBtnActive]}
            onPress={() => handleToggleViewMode('list')}
            activeOpacity={0.75}
            accessibilityLabel="Tampilan daftar menu"
          >
            <List
              size={17}
              color={viewMode === 'list' ? '#1E257F' : 'rgba(255,255,255,0.8)'}
            />
          </TouchableOpacity>
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.contentScroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 92 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={['#1E257F']}
              tintColor="#1E257F"
            />
          }
        >
          {/* KARTU PENCARIAN & FILTER GRUP (Di dalam body, sesuai SKILL.md 4B & 4C) */}
          <View style={styles.filterCard}>
            <View style={styles.searchBox}>
              <Search size={18} color="#64748B" />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari menu, layanan, atau fitur..."
                placeholderTextColor="#94A3B8"
                value={searchQuery}
                onChangeText={setSearchQuery}
                returnKeyType="search"
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => setSearchQuery('')}
                  style={styles.clearBtn}
                  activeOpacity={0.75}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityLabel="Hapus pencarian"
                >
                  <X size={16} color="#64748B" />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              <TouchableOpacity
                style={[
                  styles.filterChip,
                  selectedGroupId === 'all' && styles.filterChipActive,
                ]}
                onPress={() => setSelectedGroupId('all')}
                activeOpacity={0.75}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    selectedGroupId === 'all' && styles.filterChipTextActive,
                  ]}
                >
                  Semua ({totalMenus})
                </Text>
              </TouchableOpacity>

              {menuGroups.map((group) => {
                const active = selectedGroupId === group.id;
                return (
                  <TouchableOpacity
                    key={group.id}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setSelectedGroupId(group.id)}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}
                    >
                      {group.title}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* BANNER UJIAN CBT AKTIF */}
          {activeCbtExam && (
            <TouchableOpacity
              style={styles.activeExamBanner}
              activeOpacity={0.85}
              onPress={handleOpenActiveCbtExam}
            >
              <View style={styles.activeExamHeader}>
                <View style={styles.activeExamPill}>
                  <Radio size={12} color="#B91C1C" />
                  <Text style={styles.activeExamBadgeText}>
                    UJIAN CBT SEDANG BERLANGSUNG
                  </Text>
                </View>
                <ChevronRight size={18} color="#B91C1C" />
              </View>
              <Text style={styles.activeExamTitle} numberOfLines={2}>
                {activeCbtExam.data_mapel?.nama_mapel || activeCbtExam.nama_ujian}
              </Text>
              <Text style={styles.activeExamSub}>
                Ketuk kartu ini untuk langsung masuk ke ruang ujian.
              </Text>
            </TouchableOpacity>
          )}

          {/* DAFTAR GRUP MENU SELARAS WEB-APP */}
          {filteredGroups.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <Search size={24} color="#94A3B8" />
              </View>
              <Text style={styles.emptyTitle}>Menu Tidak Ditemukan</Text>
              <Text style={styles.emptyDesc}>
                Tidak ada menu yang cocok dengan kata kunci &ldquo;{searchQuery}&rdquo;.
              </Text>
              <TouchableOpacity
                style={styles.resetBtn}
                onPress={handleResetFilter}
                activeOpacity={0.8}
              >
                <RotateCcw size={15} color="#FFFFFF" />
                <Text style={styles.resetBtnText}>Reset Pencarian</Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredGroups.map((group) => {
              const GroupIcon = group.icon;
              const isCollapsed =
                !isSearching &&
                selectedGroupId === 'all' &&
                Boolean(collapsedGroups[group.id]);

              return (
                <View key={group.id} style={styles.sectionCard}>
                  <TouchableOpacity
                    style={[
                      styles.sectionHeader,
                      isCollapsed && { borderBottomWidth: 0 },
                    ]}
                    onPress={() => toggleGroup(group.id)}
                    activeOpacity={0.75}
                  >
                    <View style={styles.sectionHeaderLeft}>
                      <View style={styles.sectionIconBox}>
                        <GroupIcon size={17} color="#1E257F" />
                      </View>
                      <Text style={styles.sectionTitle} numberOfLines={1}>
                        {group.title}
                      </Text>
                      <View style={styles.countBadge}>
                        <Text style={styles.countBadgeText}>{group.items.length}</Text>
                      </View>
                    </View>

                    {!isSearching && selectedGroupId === 'all' && (
                      <View style={styles.collapseIconWrap}>
                        {isCollapsed ? (
                          <ChevronDown size={18} color="#64748B" />
                        ) : (
                          <ChevronUp size={18} color="#64748B" />
                        )}
                      </View>
                    )}
                  </TouchableOpacity>

                  {!isCollapsed &&
                    (viewMode === 'grid' ? (
                      <View style={styles.gridBody}>
                        {group.items.map((item) => {
                          const IconComp = item.icon;
                          const isLiveCbt = Boolean(item.isCbt && activeCbtExam);

                          return (
                            <TouchableOpacity
                              key={item.name}
                              style={styles.gridCell}
                              activeOpacity={0.75}
                              onPress={() => handleNavigate(item.route)}
                            >
                              <View
                                style={[
                                  styles.gridIconBox,
                                  isLiveCbt && styles.gridIconBoxLiveCbt,
                                ]}
                              >
                                <IconComp
                                  size={22}
                                  color={isLiveCbt ? '#B91C1C' : '#1E257F'}
                                />
                                {isLiveCbt && <View style={styles.liveCbtDot} />}
                              </View>
                              <Text style={styles.gridLabel} numberOfLines={2}>
                                {item.name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : (
                      <View style={styles.listBody}>
                        {group.items.map((item, idx) => {
                          const IconComp = item.icon;
                          const isLiveCbt = Boolean(item.isCbt && activeCbtExam);

                          return (
                            <TouchableOpacity
                              key={item.name}
                              style={[
                                styles.listRow,
                                idx > 0 && styles.listRowDivider,
                              ]}
                              activeOpacity={0.75}
                              onPress={() => handleNavigate(item.route)}
                            >
                              <View
                                style={[
                                  styles.listIconBox,
                                  isLiveCbt && styles.gridIconBoxLiveCbt,
                                ]}
                              >
                                <IconComp
                                  size={19}
                                  color={isLiveCbt ? '#B91C1C' : '#1E257F'}
                                />
                              </View>
                              <View style={styles.listTextWrap}>
                                <View style={styles.listTitleRow}>
                                  <Text style={styles.listTitle} numberOfLines={1}>
                                    {item.name}
                                  </Text>
                                  {isLiveCbt && (
                                    <View style={styles.liveTag}>
                                      <Text style={styles.liveTagText}>Aktif</Text>
                                    </View>
                                  )}
                                </View>
                                <Text style={styles.listDesc} numberOfLines={1}>
                                  {item.desc}
                                </Text>
                              </View>
                              <ChevronRight size={17} color="#94A3B8" />
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ))}
                </View>
              );
            })
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingBottom: 14,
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
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#E0E7FF',
    marginTop: 2,
  },
  viewToggleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  viewToggleBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewToggleBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  contentScroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 10,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#1A1818',
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
  },
  clearBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterChipActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  activeExamBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 16,
    padding: 14,
    gap: 4,
  },
  activeExamHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  activeExamPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activeExamBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B91C1C',
    letterSpacing: 0.4,
  },
  activeExamTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#7F1D1D',
    marginTop: 2,
  },
  activeExamSub: {
    fontSize: 12,
    color: '#991B1B',
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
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
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 8,
  },
  sectionHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  sectionIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E257F',
    flexShrink: 1,
  },
  countBadge: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E257F',
  },
  collapseIconWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridBody: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 6,
    paddingVertical: 10,
  },
  gridCell: {
    width: '25%',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  gridIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    position: 'relative',
  },
  gridIconBoxLiveCbt: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  liveCbtDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#DC2626',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  gridLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1A1818',
    textAlign: 'center',
    lineHeight: 15,
  },
  listBody: {
    paddingHorizontal: 14,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
    minHeight: 58,
  },
  listRowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  listIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  listTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  listTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1A1818',
    flexShrink: 1,
  },
  liveTag: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 99,
  },
  liveTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B91C1C',
  },
  listDesc: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1A1818',
  },
  emptyDesc: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
  resetBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    minHeight: 42,
    borderRadius: 12,
  },
  resetBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
});
