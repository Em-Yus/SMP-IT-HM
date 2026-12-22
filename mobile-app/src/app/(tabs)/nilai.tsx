import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  TextInput,
  DeviceEventEmitter,
  ToastAndroid,
  Platform,
  RefreshControl,
  StatusBar,
  Animated,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { BookOpen, FileText, ChevronLeft, RefreshCw, Search, X } from 'lucide-react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../../services/supabaseClient';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  getDisplayJenisNilai,
  fetchStudentMergedNilai,
  groupStudentNilaiByMapel,
  StudentMergedNilaiRow,
} from '../../utils/nilaiHelper';
import { resolveFreshSiswaSession } from '../../utils/resolveFreshSiswaSession';
import { autoFinalizeExpiredCbtSessions } from '../../services/cbt/cbtAutoFinalizeService';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { useKeyboardInset } from '../../hooks/useKeyboardInset';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

const JENIS_ORDER_MAP: Record<string, number> = {
  'Tugas 1': 1,
  'Tugas 2': 2,
  'Tugas 3': 3,
  'Tugas 4': 4,
  Tugas: 5,
  PTS: 6,
  PSTS: 6,
  UTS: 6,
  PAS: 7,
  PAT: 7,
  UAS: 7,
  PSAS: 7,
  PSAT: 7,
  PSAJ: 7,
  'Ujian Praktik': 8,
  'Ujian Praktek': 8,
  Praktik: 8,
  Praktek: 8,
};

const SORT_OPTIONS = [
  { id: 'pelajaran', label: 'Pelajaran' },
  { id: 'jenis', label: 'Jenis' },
  { id: 'tertinggi', label: 'Tertinggi' },
  { id: 'terendah', label: 'Terendah' },
] as const;

function getPredikatBadge(score: number) {
  if (score >= 90) return { huruf: 'A', bg: '#ECFDF5', color: '#047857', border: '#A7F3D0' };
  if (score >= 80) return { huruf: 'B', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' };
  if (score >= 70) return { huruf: 'C', bg: '#FFFBEB', color: '#B45309', border: '#FDE68A' };
  return { huruf: 'D', bg: '#FEF2F2', color: '#B91C1C', border: '#FECACA' };
}

export default function NilaiScreen() {
  const insets = useSafeAreaInsets();
  const { keyboardHeight } = useKeyboardInset();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;
  const bottomSafe = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 16);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const baseTahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [loading, setLoading] = useState(true);
  const [nilaiData, setNilaiData] = useState<StudentMergedNilaiRow[]>([]);
  const [mapelDict, setMapelDict] = useState<Record<string, { nama: string; urutan: number }>>({});
  const [studentInfo, setStudentInfo] = useState<{ kelas?: string; tingkat?: any }>({});
  const [extraTahun, setExtraTahun] = useState<string[]>([]);

  const [filterTahun, setFilterTahun] = useState<string>(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);
  const [sortOrder, setSortOrder] = useState<string>('pelajaran');
  const [searchQuery, setSearchQuery] = useState('');

  const availableTahun = useMemo(() => {
    const merged = new Set([...baseTahunOptions, ...extraTahun]);
    return Array.from(merged).sort((a, b) => b.localeCompare(a));
  }, [baseTahunOptions, extraTahun]);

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

  const fetchNilai = useCallback(async () => {
    setLoading(true);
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

      if (!user) {
        setNilaiData([]);
        return;
      }

      const resolved = await resolveFreshSiswaSession(user, { persist: true });
      const activeUser = resolved?.siswa || user;
      setStudentInfo({ kelas: activeUser.kelas, tingkat: activeUser.tingkat });

      if (activeUser?.id) {
        await autoFinalizeExpiredCbtSessions(supabase, { siswaId: activeUser.id });
      }

      const [mergedRes, mapelRes] = await Promise.all([
        fetchStudentMergedNilai(supabase, {
          siswa: activeUser,
          filterTahun,
          filterSemester,
        }),
        supabase
          .from('data_mapel')
          .select('id, nama_mapel, urutan')
          .order('urutan', { ascending: true }),
      ]);

      if (mergedRes.availableTahun && mergedRes.availableTahun.length > 0) {
        setExtraTahun((prev) => Array.from(new Set([...prev, ...mergedRes.availableTahun])));
      }

      const nextMapelDict: Record<string, { nama: string; urutan: number }> = {};
      (mapelRes.data || []).forEach((m: any) => {
        nextMapelDict[String(m.id)] = {
          nama: m.nama_mapel,
          urutan: m.urutan ?? 999,
        };
      });
      setMapelDict(nextMapelDict);

      const formattedNilai = (mergedRes.rows || []).map((n) => ({
        ...n,
        nama_mapel: nextMapelDict[String(n.id_mapel)]?.nama || `Mapel ID: ${n.id_mapel}`,
        urutan_mapel: nextMapelDict[String(n.id_mapel)]?.urutan ?? 999,
      }));

      setNilaiData(formattedNilai);
    } catch (err) {
      console.error('Error fetching nilai mobile:', err);
    } finally {
      setLoading(false);
    }
  }, [filterTahun, filterSemester]);

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(fetchNilai);

  useEffect(() => {
    fetchNilai();
  }, [fetchNilai]);

  useEffect(() => {
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchNilai();
    });

    return () => listener.remove();
  }, [fetchNilai]);

  const searchedNilai = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return nilaiData;
    return nilaiData.filter((item) => String(item.nama_mapel || '').toLowerCase().includes(q));
  }, [nilaiData, searchQuery]);

  const summary = useMemo(
    () => groupStudentNilaiByMapel(searchedNilai, mapelDict),
    [searchedNilai, mapelDict]
  );

  const sortedNilai = useMemo(() => {
    return [...searchedNilai].sort((a, b) => {
      const urutanA = a.urutan_mapel ?? 999;
      const urutanB = b.urutan_mapel ?? 999;
      const jenisA = JENIS_ORDER_MAP[a.jenis_nilai] || 99;
      const jenisB = JENIS_ORDER_MAP[b.jenis_nilai] || 99;

      if (sortOrder === 'pelajaran') {
        if (urutanA !== urutanB) return urutanA - urutanB;
        return jenisA - jenisB;
      }
      if (sortOrder === 'jenis') {
        if (jenisA !== jenisB) return jenisA - jenisB;
        return urutanA - urutanB;
      }
      if (sortOrder === 'tertinggi') {
        const diff = (Number(b.nilai_siswa) || 0) - (Number(a.nilai_siswa) || 0);
        return diff !== 0 ? diff : urutanA - urutanB;
      }
      if (sortOrder === 'terendah') {
        const diff = (Number(a.nilai_siswa) || 0) - (Number(b.nilai_siswa) || 0);
        return diff !== 0 ? diff : urutanA - urutanB;
      }
      return 0;
    });
  }, [searchedNilai, sortOrder]);

  const avgNum = summary.countMapelWithScores > 0 ? Number(summary.rataRataKeseluruhan) : null;
  const avgPredikat = avgNum !== null && !Number.isNaN(avgNum) ? getPredikatBadge(avgNum) : null;

  const renderListHeader = () => (
    <View style={styles.topStack}>
      {/* KPI Seragam Putih */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>RATA-RATA</Text>
          <View style={styles.kpiValueRow}>
            <Text style={[styles.kpiValue, { color: '#1E257F' }]}>
              {loading ? '—' : avgNum !== null ? summary.rataRataKeseluruhan : '-'}
            </Text>
            {!loading && avgPredikat && (
              <View
                style={[
                  styles.predikatPill,
                  { backgroundColor: avgPredikat.bg, borderColor: avgPredikat.border },
                ]}
              >
                <Text style={[styles.predikatPillText, { color: avgPredikat.color }]}>
                  {avgPredikat.huruf}
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {filterSemester === 'Semua' ? 'Semua Semester' : `Semester ${filterSemester}`}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>MAPEL DINILAI</Text>
          <Text style={styles.kpiValue}>
            {loading ? '—' : summary.countMapelWithScores}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {sortedNilai.length} catatan nilai
          </Text>
        </View>
      </View>

      {/* Filter & Pencarian */}
      <View style={styles.filterCard}>
        <View style={styles.twoColRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>TAHUN PELAJARAN</Text>
            <View style={styles.pickerWrap}>
              <Picker
                selectedValue={filterTahun}
                onValueChange={(v) => setFilterTahun(String(v))}
              >
                <Picker.Item label="Semua Tahun" value="Semua" />
                {availableTahun.map((tp) => (
                  <Picker.Item key={tp} label={tp} value={tp} />
                ))}
              </Picker>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>SEMESTER</Text>
            <View style={styles.pickerWrap}>
              <Picker
                selectedValue={filterSemester}
                onValueChange={(v) => setFilterSemester(String(v))}
              >
                <Picker.Item label="Semua" value="Semua" />
                <Picker.Item label="Ganjil" value="Ganjil" />
                <Picker.Item label="Genap" value="Genap" />
              </Picker>
            </View>
          </View>
        </View>

        <View style={styles.searchWrap}>
          <Search size={16} color="#64748B" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari mata pelajaran..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
              <X size={16} color="#64748B" />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sortRow}
        >
          {SORT_OPTIONS.map((opt) => {
            const active = sortOrder === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                style={[styles.sortChip, active && styles.sortChipActive]}
                onPress={() => setSortOrder(opt.id)}
                activeOpacity={0.8}
              >
                <Text style={[styles.sortChipText, active && styles.sortChipTextActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading && (
        <View style={styles.skeletonStack}>
          {[1, 2, 3, 4].map((idx) => (
            <Animated.View key={idx} style={[styles.skeletonCard, { opacity: skeletonAnim }]} />
          ))}
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* Fixed Solid #1E257F Header dengan Safe Area Dinamis */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => router.back()}
          hitSlop={8}
          activeOpacity={0.75}
          accessibilityLabel="Kembali"
        >
          <ChevronLeft size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Nilai Akademik
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Pantau nilai harian, PSTS, ujian akhir &amp; praktik
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.headerBtn, loading && { opacity: 0.5 }]}
          onPress={fetchNilai}
          disabled={loading}
          activeOpacity={0.75}
          accessibilityLabel="Muat ulang nilai"
        >
          <RefreshCw size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <FlatList
        data={loading ? [] : sortedNilai}
        keyExtractor={(item, idx) => `nilai-${item.id || idx}`}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: bottomSafe + 28 + keyboardHeight },
        ]}
        ListHeaderComponent={renderListHeader()}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyBox}>
              <FileText size={38} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>Belum Ada Nilai</Text>
              <Text style={styles.emptyText}>
                Data nilai harian maupun hasil ujian CBT kamu belum tersedia untuk filter ini.
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const scoreVal =
            item.nilai_siswa !== null && item.nilai_siswa !== undefined
              ? Number(item.nilai_siswa)
              : null;
          const badge = scoreVal !== null && !Number.isNaN(scoreVal) ? getPredikatBadge(scoreVal) : null;
          return (
            <View style={styles.card}>
              <View style={styles.cardIcon}>
                <BookOpen size={18} color="#1E257F" />
              </View>
              <View style={styles.cardContent}>
                <Text style={styles.mapelText} numberOfLines={2}>
                  {item.nama_mapel}
                </Text>
                <View style={styles.metaRow}>
                  <Text style={styles.jenisText} numberOfLines={1}>
                    {getDisplayJenisNilai(
                      item.jenis_nilai,
                      item.semester,
                      studentInfo.tingkat,
                      studentInfo.kelas
                    )}
                    {item.semester ? ` • ${item.semester}` : ''}
                    {item.tahun_ajaran ? ` ${item.tahun_ajaran}` : ''}
                  </Text>
                  {item.source === 'cbt' && (
                    <View style={styles.cbtBadge}>
                      <Text style={styles.cbtBadgeText}>CBT</Text>
                    </View>
                  )}
                </View>
              </View>
              <View
                style={[
                  styles.nilaiBadge,
                  badge
                    ? { backgroundColor: badge.bg, borderColor: badge.border }
                    : undefined,
                ]}
              >
                <Text
                  style={[
                    styles.nilaiText,
                    badge ? { color: badge.color } : undefined,
                  ]}
                >
                  {scoreVal !== null ? String(scoreVal) : '-'}
                </Text>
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

  kpiRow: { flexDirection: 'row', gap: GOLDEN.space.sm },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
  },
  kpiLabel: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#64748B', letterSpacing: 0.5 },
  kpiValueRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  kpiValue: {
    fontSize: GOLDEN.text.md,
    fontWeight: '800',
    color: '#1A1818',
    fontVariant: ['tabular-nums'],
  },
  kpiSub: { fontSize: 11.5, color: '#64748B', marginTop: 2 },
  predikatPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  predikatPillText: { fontSize: 11, fontWeight: '800' },

  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 10,
  },
  twoColRow: { flexDirection: 'row', gap: 10 },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 4,
    letterSpacing: 0.4,
  },
  pickerWrap: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    overflow: 'hidden',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 13, color: '#0F172A' },
  sortRow: { gap: 8, paddingTop: 2 },
  sortChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: GOLDEN.radius.pill,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sortChipActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  sortChipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  sortChipTextActive: { color: '#FFFFFF' },

  skeletonStack: { gap: 10 },
  skeletonCard: { height: 74, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },

  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1E293B', marginTop: 10 },
  emptyText: { fontSize: 12.5, color: '#64748B', textAlign: 'center', marginTop: 4 },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
    gap: 12,
  },
  cardIcon: {
    width: 38,
    height: 38,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardContent: { flex: 1, gap: 3 },
  mapelText: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  jenisText: { fontSize: 11.5, color: '#64748B' },
  cbtBadge: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
  },
  cbtBadgeText: { fontSize: 10, fontWeight: '800', color: '#4338CA' },
  nilaiBadge: {
    minWidth: 46,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  nilaiText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
});
