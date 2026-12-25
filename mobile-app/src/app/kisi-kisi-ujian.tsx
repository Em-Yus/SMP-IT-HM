import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  ClipboardList,
  Search,
  BookOpen,
  Calendar,
  Lightbulb,
  ChevronDown,
  ChevronUp,
  Laptop,
  AlertCircle,
  Sparkles,
  UserCheck,
  X,
  RefreshCw,
} from 'lucide-react-native';
import { supabase } from '../../services/supabaseClient';
import { resolveFreshSiswaSession } from '../utils/resolveFreshSiswaSession';
import {
  fetchPublishedKisiKisiForSiswa,
  normalizeDifficultyLevel,
  PublishedKisiKisiEntry,
} from '../utils/cbtKisiKisiHelper';

function resolveTingkatFromKelas(tingkatVal: any, namaKelas = ''): string {
  if (tingkatVal) return String(tingkatVal).trim();
  const upper = String(namaKelas || '').toUpperCase().trim();
  if (upper.includes('VII') && !upper.includes('VIII')) return '7';
  if (upper.includes('VIII')) return '8';
  if (upper.includes('IX')) return '9';
  const m = upper.match(/\b([789])\b/);
  return m ? m[1] : '';
}

function formatDateIndo(dateStr?: string | null): string {
  if (!dateStr) return '-';
  try {
    return new Date(dateStr).toLocaleDateString('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(dateStr);
  }
}

export default function KisiKisiUjianSiswaScreen() {
  const insets = useSafeAreaInsets();
  const { bankId: queryBankId } = useLocalSearchParams<{ bankId?: string }>();

  const [siswa, setSiswa] = useState<any>(null);
  const [tingkatSiswa, setTingkatSiswa] = useState('');
  const [isStudentActive, setIsStudentActive] = useState(true);
  const [kisiList, setKisiList] = useState<PublishedKisiKisiEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusCheckError, setStatusCheckError] = useState<string | null>(null);

  const [filterJenis, setFilterJenis] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const userStr = await AsyncStorage.getItem('user_siswa');
      if (!userStr) {
        router.replace('/login');
        return;
      }
      const parsed = JSON.parse(userStr);
      setSiswa(parsed);

      const resolved = await resolveFreshSiswaSession(parsed);
      if (resolved.status === 'network_error') {
        setStatusCheckError(
          resolved.errorMessage ||
            'Gagal memeriksa status akun karena koneksi internet tidak stabil.'
        );
        setIsStudentActive(true);
        setKisiList([]);
        return;
      }
      if (resolved.status !== 'active') {
        setStatusCheckError(null);
        setIsStudentActive(false);
        setKisiList([]);
        return;
      }

      setStatusCheckError(null);
      setIsStudentActive(true);
      setSiswa(resolved.siswa);
      const dbSiswa = resolved.dbSiswa;

      const kelasNama = dbSiswa.kelas || parsed.kelas || '';
      let kelasId: any = null;
      let tingkat = '';

      if (kelasNama) {
        const { data: kData } = await supabase
          .from('data_kelas')
          .select('id, tingkat')
          .ilike('nama_kelas', kelasNama.trim())
          .maybeSingle();
        if (kData) {
          kelasId = kData.id;
          tingkat = resolveTingkatFromKelas(kData.tingkat, kelasNama);
        } else {
          tingkat = resolveTingkatFromKelas(null, kelasNama);
        }
      }
      setTingkatSiswa(tingkat);

      const list = await fetchPublishedKisiKisiForSiswa(supabase, {
        tingkatSiswa: tingkat,
        kelasId,
      });
      setKisiList(list);

      const initExpanded: Record<string, boolean> = {};
      if (queryBankId && list.some((it) => String(it.bankId) === String(queryBankId))) {
        initExpanded[String(queryBankId)] = true;
      } else if (list.length > 0) {
        initExpanded[String(list[0].bankId)] = true;
      }
      setExpandedIds(initExpanded);
    } catch (err) {
      console.error('Gagal memuat Kisi-Kisi Ujian:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [queryBankId]);

  const jenisOptions = useMemo(() => {
    const set = new Set<string>(['Semua']);
    kisiList.forEach((it) => {
      if (it.jenisUjian) set.add(it.jenisUjian);
    });
    return Array.from(set);
  }, [kisiList]);

  const filteredList = useMemo(() => {
    return kisiList.filter((it) => {
      if (filterJenis !== 'Semua' && it.jenisUjian !== filterJenis) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const inMapel = (it.namaMapel || '').toLowerCase().includes(q);
      const inJudul = (it.judul || '').toLowerCase().includes(q);
      const inRingkasan = (it.kisiKisi?.ringkasan || '').toLowerCase().includes(q);
      const inItems = (it.kisiKisi?.items || []).some(
        (p) =>
          (p.materi || '').toLowerCase().includes(q) ||
          (p.indikator || '').toLowerCase().includes(q)
      );
      return inMapel || inJudul || inRingkasan || inItems;
    });
  }, [kisiList, filterJenis, searchQuery]);

  const toggleExpand = (bankId: number) => {
    setExpandedIds((prev) => ({ ...prev, [String(bankId)]: !prev[String(bankId)] }));
  };

  return (
    <View style={styles.container}>
      {/* Header Solid #1E257F (Standar SMP IT HM 4B) */}
      <View
        style={[
          styles.header,
          { backgroundColor: '#1E257F', paddingTop: Math.max(insets.top + 10, 44), borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
        ]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
            <ChevronLeft size={22} color="#ffffff" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Kisi-Kisi Ujian CBT</Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {siswa?.kelas ? `Kelas ${siswa.kelas}` : 'Portal Siswa'}
              {tingkatSiswa ? ` • Tingkat ${tingkatSiswa}` : ''}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.cbtShortcutBtn}
            onPress={() => router.push('/cbt-jadwal-siswa' as any)}
          >
            <Laptop size={14} color="#1E257F" />
            <Text style={styles.cbtShortcutText}>Jadwal</Text>
          </TouchableOpacity>
        </View>
      </View>

      {statusCheckError ? (
        <View style={styles.centerCard}>
          <AlertCircle size={36} color="#d97706" />
          <Text style={styles.emptyTitle}>Koneksi Tidak Stabil</Text>
          <Text style={styles.emptySub}>{statusCheckError}</Text>
          <TouchableOpacity
            onPress={() => loadData(false)}
            style={{
              marginTop: 12,
              backgroundColor: '#d97706',
              paddingHorizontal: 16,
              paddingVertical: 9,
              borderRadius: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <RefreshCw size={14} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12.5 }}>Muat Ulang</Text>
          </TouchableOpacity>
        </View>
      ) : !isStudentActive ? (
        <View style={styles.centerCard}>
          <AlertCircle size={36} color="#dc2626" />
          <Text style={styles.emptyTitle}>Akun Siswa Tidak Aktif</Text>
          <Text style={styles.emptySub}>
            Kisi-kisi ujian hanya tersedia bagi peserta didik aktif.
          </Text>
          <TouchableOpacity
            onPress={() => loadData(false)}
            style={{
              marginTop: 12,
              backgroundColor: '#dc2626',
              paddingHorizontal: 16,
              paddingVertical: 9,
              borderRadius: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <RefreshCw size={14} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12.5 }}>Muat Ulang</Text>
          </TouchableOpacity>
        </View>
      ) : loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#1E257F" />
          <Text style={styles.loadingText}>Memuat kisi-kisi ujian kelas kamu...</Text>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 48) + 56 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadData(true);
              }}
              colors={['#1E257F']}
              tintColor="#1E257F"
            />
          }
        >
          {/* Search Bar & Filter Jenis Ujian */}
          <View style={styles.filterCard}>
            <View style={styles.searchBox}>
              <Search size={16} color="#94a3b8" />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari mata pelajaran atau materi..."
                placeholderTextColor="#94a3b8"
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <X size={15} color="#94a3b8" />
                </TouchableOpacity>
              ) : null}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {jenisOptions.map((jenis) => {
                  const active = filterJenis === jenis;
                  return (
                    <TouchableOpacity
                      key={jenis}
                      onPress={() => setFilterJenis(jenis)}
                      style={[styles.filterChip, active && styles.filterChipActive]}
                    >
                      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                        {jenis}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          </View>

          {filteredList.length === 0 ? (
            <View style={styles.emptyBox}>
              <Sparkles size={34} color="#94a3b8" />
              <Text style={styles.emptyTitle}>
                {kisiList.length === 0
                  ? 'Belum Ada Kisi-Kisi Diterbitkan'
                  : 'Kisi-Kisi Tidak Ditemukan'}
              </Text>
              <Text style={styles.emptySub}>
                {kisiList.length === 0
                  ? 'Kisi-kisi akan langsung tampil di sini setelah guru mata pelajaran menyelesaikan soal dan menerbitkannya.'
                  : 'Coba ubah kata kunci pencarian atau pilih filter "Semua".'}
              </Text>
            </View>
          ) : (
            filteredList.map((entry) => {
              const isOpen = Boolean(expandedIds[String(entry.bankId)]);
              const komp = entry.kisiKisi?.komposisi || {
                pg: 0,
                isian: 0,
                esai: 0,
                total: entry.totalSoal,
              };
              const items = entry.kisiKisi?.items || [];
              const tips = entry.kisiKisi?.tips_belajar || [];

              return (
                <View key={entry.bankId} style={styles.kisiCard}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => toggleExpand(entry.bankId)}
                    style={styles.kisiCardHeader}
                  >
                    <View style={{ flex: 1, gap: 5 }}>
                      <View style={styles.badgesRow}>
                        <View style={styles.badgePrimary}>
                          <Text style={styles.badgePrimaryText}>{entry.jenisUjian}</Text>
                        </View>
                        <View style={styles.badgeAccent}>
                          <Text style={styles.badgeAccentText}>Kelas {entry.tingkatKelas}</Text>
                        </View>
                        <View style={styles.badgeSoft}>
                          <Text style={styles.badgeSoftText}>{komp.total} Soal</Text>
                        </View>
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <BookOpen size={16} color="#1E257F" />
                        <Text style={styles.mapelTitle}>{entry.namaMapel}</Text>
                      </View>

                      <View style={styles.metaRow}>
                        {entry.namaGuru && entry.namaGuru !== '-' ? (
                          <View style={styles.metaItem}>
                            <UserCheck size={12} color="#64748b" />
                            <Text style={styles.metaText}>{entry.namaGuru}</Text>
                          </View>
                        ) : null}
                        {entry.jadwal?.tanggal_ujian ? (
                          <View style={styles.metaItem}>
                            <Calendar size={12} color="#4338ca" />
                            <Text style={[styles.metaText, { color: '#4338ca', fontWeight: '700' }]}>
                              {formatDateIndo(entry.jadwal.tanggal_ujian)}
                              {entry.jadwal.jam_mulai ? ` • ${String(entry.jadwal.jam_mulai).slice(0, 5)}` : ''}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <Text style={styles.komposisiSub}>
                        {[
                          komp.pg ? `${komp.pg} PG` : '',
                          komp.isian ? `${komp.isian} Isian` : '',
                          komp.esai ? `${komp.esai} Esai` : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')}{' '}
                        • {items.length} Pokok Bahasan
                      </Text>
                    </View>

                    <View style={styles.expandIconBox}>
                      {isOpen ? (
                        <ChevronUp size={18} color="#1E257F" />
                      ) : (
                        <ChevronDown size={18} color="#1E257F" />
                      )}
                    </View>
                  </TouchableOpacity>

                  {isOpen && (
                    <View style={styles.kisiCardBody}>
                      {entry.kisiKisi?.ringkasan ? (
                        <View style={styles.ringkasanBox}>
                          <Text style={styles.ringkasanTitle}>Ringkasan Materi</Text>
                          <Text style={styles.ringkasanText}>{entry.kisiKisi.ringkasan}</Text>
                        </View>
                      ) : null}

                      <View style={{ gap: 8 }}>
                        {items.map((p, idx) => (
                          <View key={p.id || idx} style={styles.poinCard}>
                            <View style={styles.poinTopRow}>
                              <View style={styles.poinNo}>
                                <Text style={styles.poinNoText}>{idx + 1}</Text>
                              </View>
                              <Text style={styles.poinMateri}>{p.materi}</Text>
                            </View>
                            <Text style={styles.poinIndikator}>{p.indikator}</Text>
                            <View style={styles.poinTagsRow}>
                              <View style={styles.poinTagBentuk}>
                                <Text style={styles.poinTagBentukText}>{p.bentuk_soal}</Text>
                              </View>
                              {(() => {
                                const diff = normalizeDifficultyLevel(p.level_kognitif);
                                return (
                                  <View
                                    style={[
                                      styles.poinTagLevel,
                                      diff === 'Susah'
                                        ? { backgroundColor: '#ffe4e6' }
                                        : diff === 'Mudah'
                                        ? { backgroundColor: '#dcfce7' }
                                        : { backgroundColor: '#fef3c7' },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.poinTagLevelText,
                                        diff === 'Susah'
                                          ? { color: '#be123c' }
                                          : diff === 'Mudah'
                                          ? { color: '#15803d' }
                                          : { color: '#b45309' },
                                      ]}
                                    >
                                      {diff}
                                    </Text>
                                  </View>
                                );
                              })()}
                              {p.jumlah_soal > 0 && (
                                <Text style={styles.poinJumlah}>± {p.jumlah_soal} soal</Text>
                              )}
                            </View>
                          </View>
                        ))}
                      </View>

                      {tips.length > 0 && (
                        <View style={styles.tipsBox}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Lightbulb size={15} color="#d97706" />
                            <Text style={styles.tipsTitle}>Tips Belajar</Text>
                          </View>
                          {tips.map((t, i) => (
                            <Text key={i} style={styles.tipsItem}>
                              • {t}
                            </Text>
                          ))}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#ffffff',
  },
  headerSub: {
    fontSize: 12,
    color: '#c7d2fe',
    marginTop: 1,
  },
  cbtShortcutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#84D43F',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 11,
  },
  cbtShortcutText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1E257F',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  centerCard: {
    margin: 16,
    backgroundColor: '#fef2f2',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100,
    gap: 12,
  },
  filterCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  searchInput: {
    flex: 1,
    fontSize: 12,
    color: '#0f172a',
    padding: 0,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  filterChipActive: {
    backgroundColor: '#1E257F',
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#ffffff',
  },
  emptyBox: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 28,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#1e293b',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
  kisiCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 1,
  },
  kisiCardHeader: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  badgePrimary: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  badgePrimaryText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
  },
  badgeAccent: {
    backgroundColor: '#F2FBEB',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  badgeAccentText: {
    color: '#166534',
    fontSize: 10,
    fontWeight: '800',
  },
  badgeSoft: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  badgeSoftText: {
    color: '#1E257F',
    fontSize: 10,
    fontWeight: '800',
  },
  mapelTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    flexShrink: 1,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 11,
    color: '#64748b',
  },
  komposisiSub: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '600',
  },
  expandIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kisiCardBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
    gap: 10,
  },
  ringkasanBox: {
    backgroundColor: '#ECEEFF',
    borderRadius: 12,
    padding: 11,
    gap: 3,
  },
  ringkasanTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1E257F',
  },
  ringkasanText: {
    fontSize: 12,
    color: '#1e293b',
    lineHeight: 17,
  },
  poinCard: {
    backgroundColor: '#ffffff',
    borderRadius: 13,
    padding: 11,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  poinTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  poinNo: {
    width: 22,
    height: 22,
    borderRadius: 7,
    backgroundColor: '#1E257F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  poinNoText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
  poinMateri: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  poinIndikator: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 18,
  },
  poinTagsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 2,
  },
  poinTagBentuk: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  poinTagBentukText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#1E257F',
  },
  poinTagLevel: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  poinTagLevelText: {
    fontSize: 10,
    fontWeight: '800',
  },
  poinJumlah: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    marginLeft: 'auto',
  },
  tipsBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 11,
    gap: 4,
  },
  tipsTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#92400e',
  },
  tipsItem: {
    fontSize: 12,
    color: '#78350f',
    lineHeight: 17,
  },
});
