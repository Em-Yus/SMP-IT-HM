import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  DeviceEventEmitter,
  ToastAndroid,
  Platform,
  RefreshControl,
  StatusBar,
  Animated,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../../services/supabaseClient';
import { BookOpen, ChevronLeft, MapPin, UserCheck, Users, Search, X } from 'lucide-react-native';
import { router } from 'expo-router';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

export default function MengajiSiswaScreen() {
  const insets = useSafeAreaInsets();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [myNipd, setMyNipd] = useState('');
  const [namaKelas, setNamaKelas] = useState('');
  const [kelasData, setKelasData] = useState<any>(null);
  const [anggota, setAnggota] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(skeletonAnim, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [skeletonAnim]);

  const fetchMengajiData = async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);

    try {
      const localUserStr = await AsyncStorage.getItem('user_siswa');
      const localUser = localUserStr ? JSON.parse(localUserStr) : null;
      const nipd = localUser?.nipd || '';
      setMyNipd(String(nipd));

      let assignedName = '';
      if (nipd) {
        const { data: freshSiswa } = await supabase
          .from('data_siswa')
          .select('kelas_mengaji')
          .eq('nipd', nipd)
          .maybeSingle();
        assignedName = String(freshSiswa?.kelas_mengaji ?? localUser?.kelas_mengaji ?? '').trim();
      } else if (localUser?.kelas_mengaji) {
        assignedName = String(localUser.kelas_mengaji).trim();
      }

      setNamaKelas(assignedName);

      if (!assignedName) {
        setKelasData(null);
        setAnggota([]);
        return;
      }

      const [detailRes, membersRes] = await Promise.all([
        supabase
          .from('data_kelas_mengaji')
          .select('*, data_ruang(nama_ruang)')
          .eq('nama_kelas', assignedName)
          .maybeSingle(),
        supabase
          .from('data_siswa')
          .select('id, nama, nipd, kelas, jenis_kelamin')
          .eq('kelas_mengaji', assignedName)
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
      ]);

      setKelasData(detailRes.data || null);
      setAnggota(membersRes.data || []);
    } catch (err) {
      console.error('Gagal memuat kelas mengaji siswa:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchMengajiData(false);
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchMengajiData(true);
    });
    return () => listener.remove();
  }, []);

  const filteredAnggota = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return anggota;
    return anggota.filter(
      (item) =>
        String(item.nama || '').toLowerCase().includes(q) ||
        String(item.kelas || '').toLowerCase().includes(q)
    );
  }, [anggota, searchQuery]);

  const renderHeaderContent = () => (
    <View style={styles.topStack}>
      {loading ? (
        <View style={styles.skeletonStack}>
          <Animated.View style={[styles.skeletonHero, { opacity: skeletonAnim }]} />
          <Animated.View style={[styles.skeletonBox, { opacity: skeletonAnim }]} />
          <Animated.View style={[styles.skeletonRow, { opacity: skeletonAnim }]} />
          <Animated.View style={[styles.skeletonRow, { opacity: skeletonAnim }]} />
        </View>
      ) : namaKelas ? (
        <>
          {/* Hero Identitas Kelompok Brand #1E257F */}
          <View style={styles.heroCard}>
            <Text style={styles.heroOverline}>KELOMPOK MENGAJI KAMU</Text>
            <Text style={styles.heroTitle}>{namaKelas}</Text>
            {kelasData?.tingkat ? (
              <View style={styles.tingkatBadge}>
                <Text style={styles.tingkatBadgeText}>Tingkat {kelasData.tingkat}</Text>
              </View>
            ) : null}

            <View style={styles.heroDetails}>
              <View style={styles.heroDetailRow}>
                <View style={styles.heroIconWrap}>
                  <UserCheck size={16} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroDetailLabel}>Guru Pengajar</Text>
                  <Text style={styles.heroDetailValue} numberOfLines={1}>
                    {kelasData?.guru_pengajar || 'Belum ditentukan'}
                  </Text>
                </View>
              </View>

              <View style={styles.heroDetailRow}>
                <View style={styles.heroIconWrap}>
                  <MapPin size={16} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroDetailLabel}>Ruang / Tempat</Text>
                  <Text style={styles.heroDetailValue} numberOfLines={1}>
                    {kelasData?.data_ruang?.nama_ruang || 'Belum ditentukan'}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Ringkasan & Pencarian Teman */}
          <View style={styles.sectionHeaderCard}>
            <View style={styles.sectionTitleRow}>
              <View style={styles.sectionIconBox}>
                <Users size={18} color="#1E257F" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Teman Satu Kelompok</Text>
                <Text style={styles.sectionSub}>{anggota.length} santri aktif terdaftar</Text>
              </View>
            </View>

            <View style={styles.searchBox}>
              <Search size={16} color="#94A3B8" />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari nama teman atau kelas..."
                placeholderTextColor="#94A3B8"
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
                  <X size={16} color="#64748B" />
                </TouchableOpacity>
              )}
            </View>
          </View>
        </>
      ) : null}
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* Fixed Solid #1E257F Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.headerBtn}
          hitSlop={8}
          activeOpacity={0.75}
          accessibilityLabel="Kembali"
        >
          <ChevronLeft size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Kelas Mengaji
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Informasi penempatan &amp; teman kelompok
          </Text>
        </View>
      </View>

      <FlatList
        data={loading || !namaKelas ? [] : filteredAnggota}
        keyExtractor={(item, idx) => String(item.id ?? item.nipd ?? idx)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 92 },
        ]}
        ListHeaderComponent={renderHeaderContent()}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchMengajiData(true)}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyCard}>
              <BookOpen size={38} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>
                {!namaKelas ? 'Belum Ada Kelas Mengaji' : 'Teman Tidak Ditemukan'}
              </Text>
              <Text style={styles.emptySub}>
                {!namaKelas
                  ? 'Kamu belum dimasukkan ke kelompok mengaji. Silakan hubungi guru atau admin.'
                  : 'Coba ubah kata kunci pencarian kamu.'}
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const isMe = Boolean(myNipd) && String(item.nipd) === myNipd;
          const jk = String(item.jenis_kelamin || '').trim().toLowerCase();
          const avatarBg = jk.startsWith('p') ? '#FFF1F2' : '#ECEEFF';
          const avatarColor = jk.startsWith('p') ? '#BE123C' : '#1E257F';
          return (
            <View style={[styles.memberRow, isMe && styles.memberRowMe]}>
              <View style={[styles.avatar, { backgroundColor: avatarBg }]}>
                <Text style={[styles.avatarText, { color: avatarColor }]}>
                  {String(item.nama || 'S').charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.memberNameRow}>
                  <Text style={styles.memberName} numberOfLines={1}>
                    {item.nama}
                  </Text>
                  {isMe && (
                    <View style={styles.meBadge}>
                      <Text style={styles.meBadgeText}>Kamu</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.memberClass}>Kelas Reguler: {item.kelas || '-'}</Text>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingBottom: 14,
    paddingHorizontal: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  headerBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: { flex: 1 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  headerSubtitle: { fontSize: 12, color: '#E0E7FF', marginTop: 2 },

  listContent: { padding: GOLDEN.space.md, gap: 10 },
  topStack: { gap: 12, marginBottom: 4 },

  skeletonStack: { gap: 12 },
  skeletonHero: { height: 196, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },
  skeletonBox: { height: 108, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },
  skeletonRow: { height: 60, borderRadius: GOLDEN.radius.md, backgroundColor: '#E2E8F0' },

  heroCard: {
    backgroundColor: '#1E257F',
    borderRadius: GOLDEN.radius.lg,
    padding: 20,
    gap: 12,
  },
  heroOverline: {
    fontSize: GOLDEN.text.xs,
    fontWeight: '700',
    color: '#C7D2FE',
    letterSpacing: 0.6,
  },
  heroTitle: { fontSize: GOLDEN.text.lg, fontWeight: '800', color: '#FFFFFF' },
  tingkatBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#84D43F',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: GOLDEN.radius.pill,
  },
  tingkatBadgeText: { fontSize: 12, fontWeight: '800', color: '#1E257F' },
  heroDetails: {
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.16)',
  },
  heroDetailRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIconWrap: {
    width: 34,
    height: 34,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroDetailLabel: { fontSize: 11, color: '#C7D2FE' },
  heroDetailValue: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#FFFFFF' },

  sectionHeaderCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 12,
  },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sectionIconBox: {
    width: 38,
    height: 38,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#1A1818' },
  sectionSub: { fontSize: 12, color: '#64748B' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: GOLDEN.space.xl,
    paddingHorizontal: 12,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  searchInput: { flex: 1, fontSize: GOLDEN.text.sm, color: '#1A1818', paddingVertical: 8 },

  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
  },
  memberRowMe: {
    backgroundColor: '#ECEEFF',
    borderColor: '#C7D2FE',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: GOLDEN.text.base, fontWeight: '800' },
  memberNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  memberName: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#1A1818', flexShrink: 1 },
  meBadge: {
    backgroundColor: '#84D43F',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: GOLDEN.radius.pill,
  },
  meBadgeText: { fontSize: 10, fontWeight: '800', color: '#1E257F' },
  memberClass: { fontSize: 12, color: '#64748B', marginTop: 2 },

  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.lg,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#334155', marginTop: 4 },
  emptySub: { fontSize: 12, color: '#64748B', textAlign: 'center', lineHeight: 18 },
});
