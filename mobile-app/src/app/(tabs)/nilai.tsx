import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  DeviceEventEmitter,
  ToastAndroid,
  Platform,
  RefreshControl,
} from 'react-native';
import { supabase } from '../../../services/supabaseClient';
import { BookOpen, FileText, ChevronLeft } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Animatable from 'react-native-animatable';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getDisplayJenisNilai,
  fetchStudentMergedNilai,
  groupStudentNilaiByMapel,
  StudentMergedNilaiRow,
} from '../../utils/nilaiHelper';
import { resolveFreshSiswaSession } from '../../utils/resolveFreshSiswaSession';
import { autoFinalizeExpiredCbtSessions } from '../../services/cbt/cbtAutoFinalizeService';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';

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

export default function NilaiScreen() {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [nilaiData, setNilaiData] = useState<StudentMergedNilaiRow[]>([]);
  const [mapelDict, setMapelDict] = useState<Record<string, { nama: string; urutan: number }>>({});
  const [studentInfo, setStudentInfo] = useState<{ kelas?: string; tingkat?: any }>({});
  const [sortOrder, setSortOrder] = useState('pelajaran');
  const [filterSemester, setFilterSemester] = useState<'Semua' | 'Ganjil' | 'Genap'>('Semua');

  const fetchNilai = useCallback(async () => {
    try {
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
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
        setLoading(false);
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
          filterTahun: 'Semua',
          filterSemester: 'Semua',
        }),
        supabase.from('data_mapel').select('id, nama_mapel, urutan').order('urutan', { ascending: true }),
      ]);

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
  }, []);

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(fetchNilai);

  useEffect(() => {
    fetchNilai();

    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchNilai();
    });

    return () => listener.remove();
  }, [fetchNilai]);

  const filteredBySemester = useMemo(() => {
    if (filterSemester === 'Semua') return nilaiData;
    const target = filterSemester.toLowerCase();
    return nilaiData.filter((item) => String(item.semester || '').trim().toLowerCase() === target);
  }, [nilaiData, filterSemester]);

  const summary = useMemo(() => {
    return groupStudentNilaiByMapel(filteredBySemester, mapelDict);
  }, [filteredBySemester, mapelDict]);

  const sortedNilai = useMemo(() => {
    return [...filteredBySemester].sort((a, b) => {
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
  }, [filteredBySemester, sortOrder]);

  const filterOptions = [
    { id: 'pelajaran', label: 'Pelajaran' },
    { id: 'jenis', label: 'Jenis Penilaian' },
    { id: 'tertinggi', label: 'Tertinggi' },
    { id: 'terendah', label: 'Terendah' },
  ];

  const semesterOptions: Array<'Semua' | 'Ganjil' | 'Genap'> = ['Semua', 'Ganjil', 'Genap'];

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 12, 48) }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <ChevronLeft size={24} color="#1f2937" />
        </TouchableOpacity>
        <View style={styles.headerTextContainer}>
          <Text style={styles.headerTitle}>Nilai Akademik</Text>
          <Text style={styles.headerSubtitle}>Pantau pencapaian belajar kamu</Text>
        </View>
      </View>

      {/* Filter Row */}
      {!loading && nilaiData.length > 0 && (
        <View style={styles.filterContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterScroll}
          >
            {semesterOptions.map((sem) => (
              <TouchableOpacity
                key={`sem-${sem}`}
                style={[styles.semesterChip, filterSemester === sem && styles.semesterChipActive]}
                onPress={() => setFilterSemester(sem)}
              >
                <Text
                  style={[
                    styles.semesterChipText,
                    filterSemester === sem && styles.semesterChipTextActive,
                  ]}
                >
                  {sem === 'Semua' ? 'Semua Sem.' : `Sem. ${sem}`}
                </Text>
              </TouchableOpacity>
            ))}
            <View style={styles.filterDivider} />
            {filterOptions.map((opt) => (
              <TouchableOpacity
                key={opt.id}
                style={[styles.filterChip, sortOrder === opt.id && styles.filterChipActive]}
                onPress={() => setSortOrder(opt.id)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    sortOrder === opt.id && styles.filterChipTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        contentContainerStyle={[
          styles.contentContainer,
          { paddingBottom: Math.max(insets.bottom + 90, 100) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#2a2c87" />
          </View>
        ) : sortedNilai.length === 0 ? (
          <Animatable.View animation="fadeIn" style={styles.emptyBox}>
            <LinearGradient colors={['#daffcc', '#e5e7eb']} style={styles.emptyIconBg}>
              <FileText size={48} color="#9ca3af" />
            </LinearGradient>
            <Text style={styles.emptyTitle}>Belum Ada Nilai</Text>
            <Text style={styles.emptyText}>
              Data nilai harian maupun hasil ujian CBT kamu belum tersedia untuk filter ini.
            </Text>
            <TouchableOpacity
              style={styles.refreshBtn}
              onPress={() => {
                setLoading(true);
                fetchNilai();
              }}
            >
              <Text style={styles.refreshBtnText}>Segarkan Data</Text>
            </TouchableOpacity>
          </Animatable.View>
        ) : (
          <>
            {/* Ringkasan Rata-rata */}
            <LinearGradient colors={['#1E257F', '#2a349c']} style={styles.summaryCard}>
              <View>
                <Text style={styles.summaryLabel}>
                  {filterSemester === 'Semua'
                    ? 'RATA-RATA NILAI AKADEMIK'
                    : `RATA-RATA SEMESTER ${filterSemester.toUpperCase()}`}
                </Text>
                <Text style={styles.summarySubtext}>
                  Dari {summary.countMapelWithScores} mata pelajaran yang dinilai
                </Text>
              </View>
              <Text style={styles.summaryValue}>{summary.rataRataKeseluruhan}</Text>
            </LinearGradient>

            {sortedNilai.map((item, idx) => (
              <Animatable.View
                key={`nilai-${item.id || idx}`}
                animation="fadeInUp"
                delay={Math.min(idx * 30, 300)}
                duration={350}
              >
                <View style={styles.card}>
                  <View style={styles.cardIcon}>
                    <BookOpen size={20} color="#2a2c87" />
                  </View>
                  <View style={styles.cardContent}>
                    <View style={styles.mapelRow}>
                      <Text style={styles.mapelText} numberOfLines={2}>
                        {item.nama_mapel}
                      </Text>
                    </View>
                    <View style={styles.metaRow}>
                      <Text style={styles.jenisText}>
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
                  <View style={styles.nilaiBadge}>
                    <Text style={styles.nilaiText}>
                      {item.nilai_siswa !== null && item.nilai_siswa !== undefined
                        ? String(item.nilai_siswa)
                        : '-'}
                    </Text>
                  </View>
                </View>
              </Animatable.View>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#daffcc',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 48,
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#daffcc',
  },
  backBtn: {
    padding: 8,
    marginRight: 12,
    marginLeft: -8,
    backgroundColor: '#daffcc',
    borderRadius: 12,
  },
  headerTextContainer: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#111827',
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  contentContainer: {
    padding: 20,
    paddingTop: 12,
  },
  filterContainer: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#daffcc',
  },
  filterScroll: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: 'center',
  },
  filterDivider: {
    width: 1,
    height: 22,
    backgroundColor: '#e5e7eb',
    marginHorizontal: 8,
  },
  semesterChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginRight: 8,
  },
  semesterChipActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  semesterChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4b5563',
  },
  semesterChipTextActive: {
    color: '#fff',
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#daffcc',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginRight: 8,
  },
  filterChipActive: {
    backgroundColor: '#2a2c87',
    borderColor: '#2a2c87',
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6b7280',
  },
  filterChipTextActive: {
    color: '#fff',
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 18,
    borderRadius: 18,
    marginBottom: 14,
    elevation: 3,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
  },
  summaryLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  summarySubtext: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
    marginTop: 4,
  },
  summaryValue: {
    color: '#fff',
    fontSize: 34,
    fontWeight: '900',
  },
  centerBox: {
    marginTop: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    backgroundColor: '#fff',
    padding: 30,
    borderRadius: 24,
    alignItems: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    marginTop: 20,
  },
  emptyIconBg: {
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 8,
  },
  emptyText: {
    color: '#6b7280',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
    paddingHorizontal: 10,
  },
  refreshBtn: {
    backgroundColor: '#daffcc',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  refreshBtnText: {
    color: '#85c226',
    fontWeight: 'bold',
    fontSize: 14,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 16,
    marginBottom: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
  },
  cardIcon: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  cardContent: {
    flex: 1,
    paddingRight: 10,
  },
  mapelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  mapelText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  jenisText: {
    fontSize: 13,
    color: '#6b7280',
  },
  cbtBadge: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  cbtBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#3730a3',
  },
  nilaiBadge: {
    backgroundColor: '#2a2c87',
    minWidth: 52,
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
  },
  nilaiText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
});
