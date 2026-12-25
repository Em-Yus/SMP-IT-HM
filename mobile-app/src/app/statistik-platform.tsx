import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  ChevronLeft,
  Laptop,
  Monitor,
  Search,
  Smartphone,
  TabletSmartphone,
  Users,
} from 'lucide-react-native';
import { supabase } from '../../services/supabaseClient';

const MAIN_PLATFORMS = [
  { id: 'android_app', label: 'Aplikasi Android', color: '#059669', icon: Smartphone },
  { id: 'pwa_windows', label: 'PWA Windows', color: '#1E257F', icon: Monitor },
  { id: 'pwa_chromebook', label: 'PWA Chromebook', color: '#0284C7', icon: Laptop },
  { id: 'pwa_iphone', label: 'PWA iPhone', color: '#7C3AED', icon: TabletSmartphone },
];

function formatWaktu(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function StatistikPlatformScreen() {
  const insets = useSafeAreaInsets();
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);

  const [filterPlatform, setFilterPlatform] = useState('Semua');
  const [filterRole, setFilterRole] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  const fetchData = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const { data, error } = await supabase
        .from('app_platform_sessions')
        .select('*')
        .order('last_seen_at', { ascending: false });

      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('schema cache')) {
          setTableMissing(true);
          setSessions([]);
          return;
        }
        throw error;
      }
      setTableMissing(false);
      setSessions(data || []);
    } catch (err) {
      console.error('Gagal muat statistik platform mobile:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const stats = useMemo(() => {
    const counts: Record<string, { total: number; guru: number; siswa: number }> = {
      android_app: { total: 0, guru: 0, siswa: 0 },
      pwa_windows: { total: 0, guru: 0, siswa: 0 },
      pwa_chromebook: { total: 0, guru: 0, siswa: 0 },
      pwa_iphone: { total: 0, guru: 0, siswa: 0 },
      web_lainnya: { total: 0, guru: 0, siswa: 0 },
    };
    sessions.forEach((r) => {
      const k = counts[r.platform] ? r.platform : 'web_lainnya';
      counts[k].total += 1;
      if (r.user_role === 'guru') counts[k].guru += 1;
      else counts[k].siswa += 1;
    });
    return { counts, totalAll: sessions.length };
  }, [sessions]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((r) => {
      if (filterPlatform !== 'Semua' && r.platform !== filterPlatform) return false;
      if (filterRole !== 'Semua' && r.user_role !== filterRole) return false;
      if (q) {
        const hay = `${r.user_name || ''} ${r.user_info || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, filterPlatform, filterRole, searchQuery]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <ChevronLeft size={24} color="#FFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Statistik Platform
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            Android, PWA Windows, Chromebook, &amp; iPhone
          </Text>
        </View>
      </View>

      {loading ? (
        <View style={{ padding: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={[styles.skeleton, { flex: 1, height: 92 }]} />
            <View style={[styles.skeleton, { flex: 1, height: 92 }]} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={[styles.skeleton, { flex: 1, height: 92 }]} />
            <View style={[styles.skeleton, { flex: 1, height: 92 }]} />
          </View>
          <View style={[styles.skeleton, { height: 110 }]} />
        </View>
      ) : (
        <FlatList
          data={filteredRows}
          keyExtractor={(item) => String(item.id)}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchData(true)}
              colors={['#1E257F']}
              tintColor="#1E257F"
            />
          }
          contentContainerStyle={{
            padding: 16,
            paddingBottom: Math.max(insets.bottom, 16) + 28,
          }}
          ListHeaderComponent={
            <View style={{ marginBottom: 14 }}>
              {tableMissing && (
                <View style={styles.warnBox}>
                  <AlertCircle size={18} color="#92400E" />
                  <Text style={styles.warnText}>
                    Jalankan Backend/setup_app_platform_sessions.sql di Supabase untuk mulai merekam pengguna per platform.
                  </Text>
                </View>
              )}

              {/* 4 KPI Seragam Putih */}
              <View style={styles.kpiGrid}>
                {MAIN_PLATFORMS.map((p) => {
                  const Icon = p.icon;
                  const s = stats.counts[p.id];
                  const pct = stats.totalAll > 0 ? Math.round((s.total / stats.totalAll) * 100) : 0;
                  const selected = filterPlatform === p.id;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      activeOpacity={0.8}
                      onPress={() => setFilterPlatform(selected ? 'Semua' : p.id)}
                      style={[styles.kpiCard, selected && { borderColor: '#1E257F', borderWidth: 1.5 }]}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.kpiLabel} numberOfLines={1}>{p.label}</Text>
                        <Icon size={15} color="#1E257F" />
                      </View>
                      <Text style={styles.kpiVal}>
                        {s.total} <Text style={styles.kpiPct}>({pct}%)</Text>
                      </Text>
                      <Text style={styles.kpiSub}>G: {s.guru} • S: {s.siswa}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Filter */}
              <View style={styles.filterCard}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                  {['Semua', 'guru', 'siswa'].map((r) => (
                    <TouchableOpacity
                      key={r}
                      onPress={() => setFilterRole(r)}
                      style={[styles.chip, filterRole === r && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, filterRole === r && styles.chipTextActive]}>
                        {r === 'Semua' ? 'Semua Peran' : r === 'guru' ? 'Guru' : 'Siswa'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  {['Semua', ...MAIN_PLATFORMS.map((p) => p.id)].map((pid) => {
                    const label =
                      pid === 'Semua'
                        ? 'Semua Platform'
                        : MAIN_PLATFORMS.find((p) => p.id === pid)?.label || pid;
                    return (
                      <TouchableOpacity
                        key={`p-${pid}`}
                        onPress={() => setFilterPlatform(pid)}
                        style={[styles.chip, filterPlatform === pid && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, filterPlatform === pid && styles.chipTextActive]}>
                          {label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <View style={styles.searchWrap}>
                  <Search size={15} color="#6C757D" />
                  <TextInput
                    style={styles.searchInput}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Cari nama pengguna..."
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Users size={38} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>Belum Ada Data Pengguna</Text>
              <Text style={styles.emptySub}>
                Pengguna akan otomatis tercatat saat membuka aplikasi Android maupun Web/PWA.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const pLabel =
              MAIN_PLATFORMS.find((p) => p.id === item.platform)?.label || 'Web / OS Lainnya';
            return (
              <View style={styles.rowCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {item.user_name || `ID #${item.user_id}`}
                  </Text>
                  <Text style={styles.rolePill}>
                    {item.user_role === 'guru' ? 'Guru' : 'Siswa'}
                  </Text>
                </View>
                <Text style={styles.rowSub}>
                  {pLabel} • {item.platform === 'android_app' ? 'Native APK' : item.is_pwa ? 'PWA Terinstall' : 'Browser Web'}
                </Text>
                <Text style={styles.rowTime}>Aktif: {formatWaktu(item.last_seen_at)}</Text>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#FFF', fontSize: 18, fontWeight: '700' },
  headerSub: { color: '#E0E7FF', fontSize: 12, marginTop: 2 },
  skeleton: { backgroundColor: '#E2E8F0', borderRadius: 16 },
  warnBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  warnText: { flex: 1, fontSize: 12, color: '#92400E' },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  kpiCard: {
    width: '48.5%',
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  kpiLabel: { fontSize: 10, fontWeight: '700', color: '#6C757D', flex: 1 },
  kpiVal: { fontSize: 22, fontWeight: '800', color: '#1E257F', marginTop: 6 },
  kpiPct: { fontSize: 12, fontWeight: '700', color: '#6C757D' },
  kpiSub: { fontSize: 11, color: '#6C757D', marginTop: 2 },
  filterCard: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F1F3F5',
    marginRight: 6,
  },
  chipActive: { backgroundColor: '#1E257F' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFF' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  searchInput: { flex: 1, fontSize: 13, color: '#1A1818', padding: 0 },
  emptyCard: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1A1818', marginTop: 10 },
  emptySub: { fontSize: 12, color: '#6C757D', textAlign: 'center', marginTop: 4 },
  rowCard: {
    backgroundColor: '#FFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
    marginBottom: 8,
  },
  rowName: { fontSize: 14, fontWeight: '700', color: '#1A1818', flex: 1, paddingRight: 8 },
  rolePill: {
    backgroundColor: '#ECEEFF',
    color: '#1E257F',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  rowSub: { fontSize: 12, color: '#475569', fontWeight: '600' },
  rowTime: { fontSize: 11, color: '#6C757D', marginTop: 3 },
});
