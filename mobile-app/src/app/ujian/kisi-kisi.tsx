import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ClipboardList,
  FileEdit,
  Search,
  Sparkles,
} from 'lucide-react-native';
import { supabase } from '../../../services/supabaseClient';
import CbtKisiKisiModal from '../../components/CbtKisiKisiModal';
import {
  getDefaultSemester,
  getDefaultTahunPelajaran,
  getDaftarTahunPelajaran,
} from '../../utils/nilaiHelper';
import {
  parseBankDeskripsiMeta,
  isKisiKisiOutdated,
} from '../../utils/cbtKisiKisiHelper';

const JENIS_OPTIONS = ['Semua', 'PSTS', 'PSAS', 'PSAT', 'PSAJ', 'Tugas'];
const TINGKAT_OPTIONS = ['Semua', '7', '8', '9'];

export default function KisiKisiScreen() {
  const insets = useSafeAreaInsets();
  const defaultTahun = useMemo(() => getDefaultTahunPelajaran(), []);
  const defaultSemester = useMemo(() => getDefaultSemester(), []);
  const daftarTahun = useMemo(() => getDaftarTahunPelajaran(), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<'Ganjil' | 'Genap'>(defaultSemester);
  const [filterJenis, setFilterJenis] = useState('Semua');
  const [filterTingkat, setFilterTingkat] = useState('Semua');
  const [filterStatus, setFilterStatus] = useState<'semua' | 'published' | 'draft' | 'belum'>('semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [bankList, setBankList] = useState<any[]>([]);
  const [mapelList, setMapelList] = useState<any[]>([]);
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [pembelajaranList, setPembelajaranList] = useState<any[]>([]);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [canViewAll, setCanViewAll] = useState(false);

  const [selectedBank, setSelectedBank] = useState<any>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const fetchData = async (isSoft = false) => {
    if (isSoft) setRefreshing(true);
    else setLoading(true);
    try {
      const userStr = await AsyncStorage.getItem('user_guru');
      const userObj = userStr ? JSON.parse(userStr) : null;
      setCurrentUser(userObj);

      let viewAll = userObj?.role === 'admin';
      if (userObj?.id) {
        const { data: jg } = await supabase
          .from('jabatan_guru')
          .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
          .eq('guru_id', userObj.id)
          .maybeSingle();
        if (jg) {
          const roles = [jg.jabatan_utama, jg.jabatan_lain_1, jg.jabatan_lain_2, jg.jabatan_lain_3].filter(Boolean);
          if (
            roles.some((r: string) => {
              const l = r.toLowerCase();
              return (
                l.includes('operator') ||
                l.includes('admin') ||
                l.includes('kepala sekolah') ||
                l.includes('kepsek') ||
                l.includes('waka') ||
                l.includes('kurikulum') ||
                l.includes('ketua panitia') ||
                l.includes('sekretaris')
              );
            })
          ) {
            viewAll = true;
          }
        }
      }

      const [bankRes, mapelRes, kelasRes, pembRes, skRes, sopRes] = await Promise.all([
        supabase
          .from('cbt_bank_soal')
          .select('*, data_mapel(id, nama_mapel, urutan)')
          .order('created_at', { ascending: false }),
        supabase
          .from('data_mapel')
          .select('id, nama_mapel, urutan')
          .order('urutan', { ascending: true, nullsFirst: false })
          .order('nama_mapel', { ascending: true }),
        supabase.from('data_kelas').select('id, nama_kelas, tingkat'),
        supabase.from('pembelajaran').select('kelas_id, mapel_id, guru_id'),
        supabase
          .from('cbt_sk_panitia')
          .select('ketua_guru_id, sekretaris_guru_id, status')
          .neq('status', 'diberhentikan')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('cbt_sop_persetujuan')
          .select('jenis_ujian')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (skRes.data && userObj?.id) {
        if (
          Number(skRes.data.ketua_guru_id) === Number(userObj.id) ||
          Number(skRes.data.sekretaris_guru_id) === Number(userObj.id)
        ) {
          viewAll = true;
        }
      }
      setCanViewAll(viewAll);

      if (bankRes.error) throw bankRes.error;
      setBankList(bankRes.data || []);
      setMapelList(mapelRes.data || []);
      setKelasList(kelasRes.data || []);
      setPembelajaranList(pembRes.data || []);

      if (!isSoft && sopRes.data?.jenis_ujian) {
        setFilterJenis(String(sopRes.data.jenis_ujian).trim());
      }
    } catch (err: any) {
      Alert.alert('Gagal Memuat', err?.message || 'Tidak dapat memuat daftar kisi-kisi.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, []);

  const mapelMap = useMemo(() => {
    const m = new Map<number, any>();
    mapelList.forEach((item) => m.set(Number(item.id), item));
    return m;
  }, [mapelList]);

  const kelasTingkatMap = useMemo(() => {
    const m = new Map<number, string>();
    kelasList.forEach((k) => {
      if (k.tingkat !== undefined && k.tingkat !== null && String(k.tingkat).trim() !== '') {
        m.set(Number(k.id), String(k.tingkat));
      } else {
        const up = String(k.nama_kelas || '').toUpperCase();
        if (up.includes('IX') || /\b9\b/.test(up)) m.set(Number(k.id), '9');
        else if (up.includes('VIII') || /\b8\b/.test(up)) m.set(Number(k.id), '8');
        else if (up.includes('VII') || /\b7\b/.test(up)) m.set(Number(k.id), '7');
      }
    });
    return m;
  }, [kelasList]);

  const myTeachingKeys = useMemo(() => {
    const set = new Set<string>();
    if (!currentUser?.id) return set;
    const myId = Number(currentUser.id);
    pembelajaranList.forEach((p) => {
      if (Number(p.guru_id) === myId) {
        const tk = kelasTingkatMap.get(Number(p.kelas_id)) || '';
        set.add(`${Number(p.mapel_id)}|${tk}`);
        set.add(`${Number(p.mapel_id)}|*`);
      }
    });
    return set;
  }, [pembelajaranList, kelasTingkatMap, currentUser]);

  const scopedBanks = useMemo(() => {
    return (bankList || [])
      .filter((b) => {
        if (!canViewAll) {
          const isOwner = currentUser?.id && Number(b.guru_id) === Number(currentUser.id);
          const tk = String(b.tingkat_kelas || '');
          const isAssigned =
            myTeachingKeys.has(`${Number(b.mapel_id)}|${tk}`) ||
            (tk === '' && myTeachingKeys.has(`${Number(b.mapel_id)}|*`));
          if (!isOwner && !isAssigned) return false;
        }
        if (filterTahun && b.tahun_pelajaran && String(b.tahun_pelajaran).trim() !== filterTahun) {
          return false;
        }
        if (
          filterSemester &&
          b.semester &&
          String(b.semester).trim().toLowerCase() !== filterSemester.toLowerCase()
        ) {
          return false;
        }
        if (
          filterJenis !== 'Semua' &&
          String(b.jenis_ujian || '').trim().toLowerCase() !== filterJenis.toLowerCase()
        ) {
          return false;
        }
        if (filterTingkat !== 'Semua' && String(b.tingkat_kelas || '') !== String(filterTingkat)) {
          return false;
        }
        return true;
      })
      .map((b) => {
        const mapelInfo = mapelMap.get(Number(b.mapel_id)) || b.data_mapel;
        const { kisiKisi } = parseBankDeskripsiMeta(b.deskripsi);
        const kisiStatus = !kisiKisi
          ? 'belum'
          : kisiKisi.status === 'published'
          ? 'published'
          : 'draft';
        const totalSoal = Number(b.total_soal || 0);
        return {
          bank: b,
          mapelInfo,
          mapelNama: mapelInfo?.nama_mapel || b.judul || '-',
          totalSoal,
          kisiKisi,
          kisiStatus,
          isOutdated: Boolean(kisiKisi && isKisiKisiOutdated(kisiKisi, totalSoal)),
        };
      })
      .sort((a, b) => {
        const uA = a.mapelInfo?.urutan ?? 9999;
        const uB = b.mapelInfo?.urutan ?? 9999;
        if (uA !== uB) return Number(uA) - Number(uB);
        return Number(a.bank.tingkat_kelas || 0) - Number(b.bank.tingkat_kelas || 0);
      });
  }, [
    bankList,
    canViewAll,
    currentUser,
    myTeachingKeys,
    filterTahun,
    filterSemester,
    filterJenis,
    filterTingkat,
    mapelMap,
  ]);

  const kpiStats = useMemo(() => {
    const total = scopedBanks.length;
    const terbit = scopedBanks.filter((i) => i.kisiStatus === 'published').length;
    const draft = scopedBanks.filter((i) => i.kisiStatus === 'draft').length;
    const belum = scopedBanks.filter((i) => i.kisiStatus === 'belum').length;
    return { total, terbit, draft, belum };
  }, [scopedBanks]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedBanks.filter((item) => {
      if (filterStatus !== 'semua' && item.kisiStatus !== filterStatus) return false;
      if (q) {
        const hay = `${item.bank.kode_bank || ''} ${item.bank.judul || ''} ${item.mapelNama}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedBanks, filterStatus, searchQuery]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={8}
          activeOpacity={0.75}
        >
          <ChevronLeft size={24} color="#FFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Kisi-Kisi Soal Ujian
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            Susun AI, edit manual, &amp; terbitkan ke siswa
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {loading ? (
          <View style={{ padding: 16, gap: 12 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={[styles.skel, { flex: 1, height: 74 }]} />
              <View style={[styles.skel, { flex: 1, height: 74 }]} />
            </View>
            <View style={[styles.skel, { height: 112 }]} />
            <View style={[styles.skel, { height: 112 }]} />
          </View>
        ) : (
          <FlatList
            data={filteredItems}
            keyExtractor={(item) => String(item.bank.id)}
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
                <View style={styles.kpiGrid}>
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>TOTAL PAKET</Text>
                      <Text style={[styles.kpiVal, { color: '#1E257F' }]}>{kpiStats.total}</Text>
                    </View>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>TERBIT</Text>
                      <Text style={[styles.kpiVal, { color: '#047857' }]}>{kpiStats.terbit}</Text>
                    </View>
                  </View>
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>DRAF</Text>
                      <Text style={[styles.kpiVal, { color: '#92400E' }]}>{kpiStats.draft}</Text>
                    </View>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>BELUM DIBUAT</Text>
                      <Text style={[styles.kpiVal, { color: kpiStats.belum > 0 ? '#B91C1C' : '#047857' }]}>
                        {kpiStats.belum}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.filterCard}>
                  <View style={styles.filterRow}>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>TAHUN PELAJARAN</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterTahun}
                          onValueChange={(val) => setFilterTahun(String(val))}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          {daftarTahun.map((tp) => (
                            <Picker.Item key={tp} label={tp} value={tp} />
                          ))}
                        </Picker>
                      </View>
                    </View>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>SEMESTER</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterSemester}
                          onValueChange={(val) => setFilterSemester(val as 'Ganjil' | 'Genap')}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          <Picker.Item label="Ganjil" value="Ganjil" />
                          <Picker.Item label="Genap" value="Genap" />
                        </Picker>
                      </View>
                    </View>
                  </View>

                  <View style={styles.filterRow}>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>JENIS UJIAN</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterJenis}
                          onValueChange={(val) => setFilterJenis(String(val))}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          {JENIS_OPTIONS.map((j) => (
                            <Picker.Item key={j} label={j === 'Semua' ? 'Semua Jenis' : j} value={j} />
                          ))}
                        </Picker>
                      </View>
                    </View>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>TINGKAT KELAS</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterTingkat}
                          onValueChange={(val) => setFilterTingkat(String(val))}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          {TINGKAT_OPTIONS.map((tk) => (
                            <Picker.Item key={tk} label={tk === 'Semua' ? 'Semua Kelas' : `Kelas ${tk}`} value={tk} />
                          ))}
                        </Picker>
                      </View>
                    </View>
                  </View>

                  <View>
                    <Text style={styles.filterLabel}>STATUS KISI-KISI</Text>
                    <View style={styles.pickerBox}>
                      <Picker
                        selectedValue={filterStatus}
                        onValueChange={(val) => setFilterStatus(val as 'semua' | 'published' | 'draft' | 'belum')}
                        style={styles.picker}
                        dropdownIconColor="#1E257F"
                      >
                        <Picker.Item label={`Semua Status (${kpiStats.total})`} value="semua" />
                        <Picker.Item label={`Terbit ke Siswa (${kpiStats.terbit})`} value="published" />
                        <Picker.Item label={`Masih Draf (${kpiStats.draft})`} value="draft" />
                        <Picker.Item label={`Belum Dibuat (${kpiStats.belum})`} value="belum" />
                      </Picker>
                    </View>
                  </View>

                  <View style={styles.searchWrap}>
                    <Search size={15} color="#6C757D" />
                    <TextInput
                      style={styles.searchInput}
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      placeholder="Cari kode paket atau mata pelajaran..."
                      placeholderTextColor="#94A3B8"
                    />
                  </View>
                </View>
              </View>
            }
            ListEmptyComponent={
              <View style={styles.emptyCard}>
                <ClipboardList size={40} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Tidak Ada Paket Soal</Text>
                <Text style={styles.emptySub}>
                  {scopedBanks.length === 0
                    ? 'Buat paket di menu Paket Soal dan isi soal di menu Butir Soal terlebih dahulu.'
                    : 'Tidak ada kisi-kisi yang cocok dengan filter.'}
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <View style={styles.card}>
                <View style={styles.pillRow}>
                  <Text style={styles.kodePill}>{item.bank.kode_bank}</Text>
                  <Text style={styles.brandPill}>Kls {item.bank.tingkat_kelas || '-'}</Text>
                  <Text style={item.totalSoal > 0 ? styles.okPill : styles.warnPill}>
                    {item.totalSoal} Soal
                  </Text>
                </View>
                <Text style={styles.cardTitle}>{item.bank.judul}</Text>
                <Text style={styles.cardSub}>{item.mapelNama}</Text>

                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                  {item.kisiStatus === 'published' ? (
                    <View style={[styles.statusBadge, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                      <CheckCircle2 size={12} color="#047857" />
                      <Text style={[styles.statusBadgeText, { color: '#047857' }]}>Terbit ke Siswa</Text>
                    </View>
                  ) : item.kisiStatus === 'draft' ? (
                    <View style={[styles.statusBadge, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                      <FileEdit size={12} color="#92400E" />
                      <Text style={[styles.statusBadgeText, { color: '#92400E' }]}>Draf (Privat)</Text>
                    </View>
                  ) : (
                    <View style={[styles.statusBadge, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
                      <AlertTriangle size={12} color="#B91C1C" />
                      <Text style={[styles.statusBadgeText, { color: '#B91C1C' }]}>Belum Dibuat</Text>
                    </View>
                  )}
                  {item.isOutdated && (
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#92400E' }}>
                      Perlu diperbarui
                    </Text>
                  )}
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() =>
                      router.push({
                        pathname: '/ujian/soal',
                        params: {
                          bankId: String(item.bank.id),
                          mapelId: String(item.bank.mapel_id || ''),
                          tingkat: String(item.bank.tingkat_kelas || ''),
                          jenisUjian: String(item.bank.jenis_ujian || ''),
                        },
                      } as any)
                    }
                    style={[styles.btnSm, { backgroundColor: '#F1F3F5' }]}
                  >
                    <BookOpen size={14} color="#334155" />
                    <Text style={[styles.btnSmText, { color: '#334155' }]}>Butir</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => {
                      if (item.totalSoal === 0) {
                        Alert.alert(
                          'Belum Ada Butir Soal',
                          'Isi minimal 1 butir soal terlebih dahulu di halaman Butir Soal sebelum menyusun kisi-kisi.'
                        );
                        return;
                      }
                      setSelectedBank(item.bank);
                      setModalOpen(true);
                    }}
                    style={[styles.btnSm, { flex: 1, justifyContent: 'center', backgroundColor: '#1E257F' }]}
                  >
                    {item.kisiStatus === 'belum' ? (
                      <>
                        <Sparkles size={14} color="#FFF" />
                        <Text style={[styles.btnSmText, { color: '#FFF' }]}>Susun Kisi-Kisi AI</Text>
                      </>
                    ) : (
                      <>
                        <ClipboardList size={14} color="#FFF" />
                        <Text style={[styles.btnSmText, { color: '#FFF' }]}>Kelola / Edit Kisi-Kisi</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}
          />
        )}
      </KeyboardAvoidingView>

      <CbtKisiKisiModal
        visible={modalOpen}
        onClose={() => setModalOpen(false)}
        bank={selectedBank}
        canEdit={true}
        onSaved={(updatedBank) => {
          setBankList((prev) =>
            prev.map((b) => (Number(b.id) === Number(updatedBank.id) ? { ...b, ...updatedBank } : b))
          );
          setSelectedBank((prev: any) =>
            prev && Number(prev.id) === Number(updatedBank.id) ? { ...prev, ...updatedBank } : prev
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
  skel: { backgroundColor: '#E2E8F0', borderRadius: 16 },
  kpiGrid: {
    gap: 10,
    marginBottom: 12,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  kpiLabel: { fontSize: 10, fontWeight: '700', color: '#6C757D', letterSpacing: 0.4 },
  kpiVal: { fontSize: 22, fontWeight: '800', color: '#1A1818', marginTop: 4 },
  filterCard: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 10,
  },
  filterCol: {
    flex: 1,
  },
  filterLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6C757D',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  pickerBox: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
    justifyContent: 'center',
    height: 44,
  },
  picker: {
    color: '#1A1818',
    height: 50,
    width: '100%',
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
  card: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 10,
  },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  kodePill: {
    backgroundColor: '#1E257F',
    color: '#FFF',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  brandPill: {
    backgroundColor: '#ECEEFF',
    color: '#1E257F',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  okPill: {
    backgroundColor: '#ECFDF5',
    color: '#047857',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  warnPill: {
    backgroundColor: '#FFFBEB',
    color: '#92400E',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#1A1818' },
  cardSub: { fontSize: 12, color: '#6C757D', marginTop: 2, marginBottom: 8 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  btnSm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 10,
  },
  btnSmText: { fontSize: 12, fontWeight: '700' },
});
