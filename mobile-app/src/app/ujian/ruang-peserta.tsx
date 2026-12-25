import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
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
import { Picker } from '@react-native-picker/picker';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import {
  ChevronLeft,
  LayoutGrid,
  Printer,
  Save,
  Search,
  Shuffle,
  Users,
  X,
} from 'lucide-react-native';
import { supabase } from '../../../services/supabaseClient';
import {
  distributeStudentsEvenlyByClass,
  buildRoomSeatingOrder,
  buildRoomsForPrint,
  generateDenahTempatDudukHtml,
  generateKartuMejaHtml,
} from '../../utils/cbtRuangHelper';

function getRuangDefaultForSiswa(siswa: any, kList: any[], rList: any[]) {
  const sKelas = String(siswa?.kelas || '').trim().toLowerCase();
  const validRuang = (rList || []).filter((r) => !String(r.nama_ruang || '').toLowerCase().includes('kantor'));
  const matchedK = (kList || []).find((k) => String(k.nama_kelas || '').trim().toLowerCase() === sKelas);
  if (matchedK?.ruang_id) return String(matchedK.ruang_id);
  if (validRuang.length > 0) return String(validRuang[0].id);
  return rList?.[0] ? String(rList[0].id) : '1';
}

export default function RuangPesertaScreen() {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [siswaList, setSiswaList] = useState<any[]>([]);
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [ruangList, setRuangList] = useState<any[]>([]);
  const [jadwalList, setJadwalList] = useState<any[]>([]);
  const [activeSop, setActiveSop] = useState<any>(null);
  const [activePanitia, setActivePanitia] = useState<any>(null);

  const [modeRuang, setModeRuang] = useState<'default' | 'acak' | 'custom'>('default');
  const [alokasiRuangMap, setAlokasiRuangMap] = useState<Record<string, string>>({});
  const [alokasiSeatMap, setAlokasiSeatMap] = useState<Record<string, number>>({});

  const [filterRuangId, setFilterRuangId] = useState('Semua');
  const [filterKelas, setFilterKelas] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [printDocType, setPrintDocType] = useState<'denah' | 'kartu' | null>(null);
  const [printRooms, setPrintRooms] = useState<any[]>([]);
  const [printing, setPrinting] = useState(false);

  const fetchData = async (isSoft = false) => {
    if (isSoft) setRefreshing(true);
    else setLoading(true);
    try {
      const [sRes, kRes, rRes, jRes, sopRes, panRes, allocRes] = await Promise.all([
        supabase
          .from('data_siswa')
          .select('id, nama, nipd, nisn, kelas, foto_url, status_keaktifan')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa')
          .order('kelas', { ascending: true })
          .order('nama', { ascending: true }),
        supabase.from('data_kelas').select('id, nama_kelas, ruang_id').order('nama_kelas'),
        supabase.from('data_ruang').select('id, nama_ruang, kode_ruang').order('nama_ruang'),
        supabase.from('cbt_jadwal_ujian').select('id, jenis_ujian, mode_ruang').order('id', { ascending: false }),
        supabase.from('cbt_sop_persetujuan').select('jenis_ujian').order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('cbt_sk_panitia').select('tahun_pelajaran').neq('status', 'diberhentikan').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('cbt_peserta_ruang').select('siswa_id, ruang_id, jadwal_id, nomor_meja').order('id', { ascending: false }),
      ]);

      const allSiswa = sRes.data || [];
      const kList = kRes.data || [];
      const rList = rRes.data || [];
      const jList = jRes.data || [];
      setSiswaList(allSiswa);
      setKelasList(kList);
      setRuangList(rList);
      setJadwalList(jList);
      setActiveSop(sopRes.data || null);
      setActivePanitia(panRes.data || null);
      setModeRuang((jList[0]?.mode_ruang as any) || 'default');

      const anyAlloc = allocRes.data || [];
      let existingAlloc: any[] = [];
      if (anyAlloc.length > 0) {
        const refJadwalId = jList[0]?.id
          ? (anyAlloc.find((a) => String(a.jadwal_id) === String(jList[0].id))?.jadwal_id ?? anyAlloc[0].jadwal_id)
          : anyAlloc[0].jadwal_id;
        existingAlloc = anyAlloc.filter((a) => String(a.jadwal_id) === String(refJadwalId));
      }

      const newMap: Record<string, string> = {};
      const seatMap: Record<string, number> = {};
      if (existingAlloc.length > 0) {
        existingAlloc.forEach((a) => {
          newMap[String(a.siswa_id)] = String(a.ruang_id);
          if (a.nomor_meja) seatMap[String(a.siswa_id)] = Number(a.nomor_meja);
        });
      }
      allSiswa.forEach((s) => {
        if (!newMap[String(s.id)]) {
          newMap[String(s.id)] = getRuangDefaultForSiswa(s, kList, rList);
        }
      });
      setAlokasiRuangMap(newMap);
      setAlokasiSeatMap(seatMap);
    } catch (err: any) {
      Alert.alert('Gagal Memuat', err?.message || 'Tidak dapat memuat data ruang peserta.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, []);

  const kelasNames = useMemo(
    () =>
      Array.from(new Set(siswaList.map((s) => s.kelas).filter(Boolean))).sort((a, b) =>
        String(a).localeCompare(String(b), 'id', { numeric: true })
      ),
    [siswaList]
  );

  const usedRoomCount = useMemo(() => {
    return new Set(Object.values(alokasiRuangMap).filter(Boolean)).size;
  }, [alokasiRuangMap]);

  const filteredSiswa = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return siswaList.filter((s) => {
      const rId = String(alokasiRuangMap[String(s.id)] || '');
      if (filterRuangId !== 'Semua' && rId !== filterRuangId) return false;
      if (filterKelas !== 'Semua' && String(s.kelas || '') !== filterKelas) return false;
      if (q) {
        const hay = `${s.nama || ''} ${s.nipd || ''} ${s.kelas || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [siswaList, alokasiRuangMap, filterRuangId, filterKelas, searchQuery]);

  const handleModeChange = (nextMode: 'default' | 'acak' | 'custom') => {
    setModeRuang(nextMode);
    if (nextMode === 'default') {
      const defMap: Record<string, string> = {};
      siswaList.forEach((s) => {
        defMap[String(s.id)] = getRuangDefaultForSiswa(s, kelasList, ruangList);
      });
      setAlokasiRuangMap(defMap);
      setAlokasiSeatMap({});
    } else if (nextMode === 'acak') {
      const activeIds = ruangList.map((r) => String(r.id));
      if (activeIds.length === 0) return;
      const newMap = distributeStudentsEvenlyByClass(siswaList, activeIds);
      const seated = buildRoomSeatingOrder(siswaList, newMap, ruangList, 'acak');
      const seatMap: Record<string, number> = {};
      seated.forEach((rm: any) => rm.seats.forEach((st: any) => (seatMap[String(st.id)] = st.nomor_meja)));
      setAlokasiRuangMap(newMap);
      setAlokasiSeatMap(seatMap);
    }
  };

  const handleOpenPrintPicker = (docType: 'denah' | 'kartu') => {
    const rooms = buildRoomsForPrint(siswaList, alokasiRuangMap, ruangList, modeRuang, alokasiSeatMap);
    if (rooms.length === 0) {
      Alert.alert('Info', 'Belum ada peserta yang dialokasikan ke ruangan.');
      return;
    }
    setPrintRooms(rooms);
    setPrintDocType(docType);
  };

  const handlePrintRoom = async (docType: 'denah' | 'kartu', targetRuangId: any = null) => {
    if (printing) return;
    setPrinting(true);
    try {
      const allRooms = buildRoomsForPrint(siswaList, alokasiRuangMap, ruangList, modeRuang, alokasiSeatMap);
      const roomsWithSeats = targetRuangId
        ? allRooms.filter((r: any) => String(r.ruangId) === String(targetRuangId))
        : allRooms;

      const { data: lembagaData } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
      const jenisUjian = jadwalList[0]?.jenis_ujian || activeSop?.jenis_ujian || 'UJIAN CBT';
      const tahunAjaran = activePanitia?.tahun_pelajaran || '';

      const html =
        docType === 'denah'
          ? generateDenahTempatDudukHtml({ roomsWithSeats, lembaga: lembagaData, jenisUjian, tahunAjaran })
          : generateKartuMejaHtml({ roomsWithSeats, lembaga: lembagaData, jenisUjian, tahunAjaran });

      setPrintDocType(null);
      await Print.printAsync({ html });
    } catch (err: any) {
      Alert.alert('Gagal Mencetak', err?.message || 'Tidak dapat mencetak dokumen.');
    } finally {
      setPrinting(false);
    }
  };

  const handleSave = async () => {
    if (jadwalList.length === 0) {
      Alert.alert('Belum Ada Jadwal', 'Buat minimal 1 jadwal ujian terlebih dahulu di menu Jadwal Ujian.');
      return;
    }
    setSaving(true);
    try {
      const targetJadwalIds = jadwalList.map((j) => j.id);
      await supabase.from('cbt_jadwal_ujian').update({ mode_ruang: modeRuang }).in('id', targetJadwalIds);
      await supabase.from('cbt_peserta_ruang').delete().in('jadwal_id', targetJadwalIds);

      const seatedRooms =
        modeRuang === 'acak' && Object.keys(alokasiSeatMap).length > 0
          ? buildRoomsForPrint(siswaList, alokasiRuangMap, ruangList, modeRuang, alokasiSeatMap)
          : buildRoomSeatingOrder(siswaList, alokasiRuangMap, ruangList, modeRuang);

      const payload: any[] = [];
      targetJadwalIds.forEach((jId) => {
        seatedRooms.forEach((room: any) => {
          room.seats.forEach((seat: any, idx: number) => {
            payload.push({
              jadwal_id: jId,
              siswa_id: Number(seat.id),
              ruang_id: Number(room.ruangId),
              nomor_meja: idx + 1,
            });
          });
        });
      });

      for (let i = 0; i < payload.length; i += 500) {
        const { error } = await supabase.from('cbt_peserta_ruang').insert(payload.slice(i, i + 500));
        if (error) throw error;
      }

      Alert.alert('Tersimpan', `Pengaturan ruang disimpan untuk ${targetJadwalIds.length} jadwal ujian.`);
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Tidak dapat menyimpan pengaturan ruang.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <ChevronLeft size={24} color="#FFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Pengaturan Ruang
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            Alokasi ruang, denah duduk, &amp; kartu meja
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleSave}
          disabled={saving || loading}
          style={styles.headerActionPill}
          activeOpacity={0.8}
        >
          {saving ? <ActivityIndicator size="small" color="#FFF" /> : <Save size={15} color="#FFF" />}
          <Text style={styles.headerActionText}>Simpan</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? (
          <View style={{ padding: 16, gap: 12 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={[styles.skel, { flex: 1, height: 74 }]} />
              <View style={[styles.skel, { flex: 1, height: 74 }]} />
            </View>
            <View style={[styles.skel, { height: 140 }]} />
          </View>
        ) : (
          <FlatList
            data={filteredSiswa}
            keyExtractor={(item) => String(item.id)}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => fetchData(true)} colors={['#1E257F']} />
            }
            contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16) + 28 }}
            ListHeaderComponent={
              <View style={{ marginBottom: 14 }}>
                <View style={styles.kpiGrid}>
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>PESERTA AKTIF</Text>
                      <Text style={[styles.kpiVal, { color: '#1E257F' }]}>{siswaList.length}</Text>
                    </View>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>RUANG TERISI</Text>
                      <Text style={[styles.kpiVal, { color: '#047857' }]}>
                        {usedRoomCount}/{ruangList.length}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.filterCard}>
                  <View style={styles.filterRow}>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>MODE ALOKASI</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={modeRuang}
                          onValueChange={(v) => handleModeChange(v as any)}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          <Picker.Item label="Default (Per Kelas)" value="default" />
                          <Picker.Item label="Acak Merata" value="acak" />
                          <Picker.Item label="Custom Manual" value="custom" />
                        </Picker>
                      </View>
                    </View>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>FILTER KELAS</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterKelas}
                          onValueChange={(v) => setFilterKelas(String(v))}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          <Picker.Item label="Semua Kelas" value="Semua" />
                          {kelasNames.map((k) => (
                            <Picker.Item key={k} label={k} value={k} />
                          ))}
                        </Picker>
                      </View>
                    </View>
                  </View>

                  <View>
                    <Text style={styles.filterLabel}>FILTER RUANGAN</Text>
                    <View style={styles.pickerBox}>
                      <Picker
                        selectedValue={filterRuangId}
                        onValueChange={(v) => setFilterRuangId(String(v))}
                        style={styles.picker}
                        dropdownIconColor="#1E257F"
                      >
                        <Picker.Item label="Semua Ruangan" value="Semua" />
                        {ruangList.map((r) => (
                          <Picker.Item key={r.id} label={r.nama_ruang} value={String(r.id)} />
                        ))}
                      </Picker>
                    </View>
                  </View>

                  <View style={styles.searchWrap}>
                    <Search size={15} color="#6C757D" />
                    <TextInput
                      style={styles.searchInput}
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      placeholder="Cari nama atau NIPD peserta..."
                      placeholderTextColor="#94A3B8"
                    />
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => handleOpenPrintPicker('denah')}
                      style={[styles.btnSm, { flex: 1, justifyContent: 'center', backgroundColor: '#ECFDF5' }]}
                    >
                      <Printer size={14} color="#047857" />
                      <Text style={[styles.btnSmText, { color: '#047857' }]} numberOfLines={1}>
                        Cetak Denah
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleOpenPrintPicker('kartu')}
                      style={[styles.btnSm, { flex: 1, justifyContent: 'center', backgroundColor: '#FFFBEB' }]}
                    >
                      <LayoutGrid size={14} color="#92400E" />
                      <Text style={[styles.btnSmText, { color: '#92400E' }]} numberOfLines={1}>
                        Kartu Meja
                      </Text>
                    </TouchableOpacity>
                  </View>
                  {modeRuang === 'acak' && (
                    <TouchableOpacity
                      onPress={() => handleModeChange('acak')}
                      style={[styles.btnSm, { justifyContent: 'center', backgroundColor: '#ECEEFF' }]}
                    >
                      <Shuffle size={14} color="#1E257F" />
                      <Text style={[styles.btnSmText, { color: '#1E257F' }]}>Acak Ulang Merata</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            }
            ListEmptyComponent={
              <View style={styles.emptyCard}>
                <Users size={36} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Tidak Ada Peserta</Text>
              </View>
            }
            renderItem={({ item }) => (
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {item.nama}
                  </Text>
                  <Text style={styles.brandPill}>{item.kelas || '-'}</Text>
                </View>
                <View style={styles.pickerBox}>
                  <Picker
                    selectedValue={String(alokasiRuangMap[String(item.id)] || '')}
                    onValueChange={(val) => {
                      setModeRuang('custom');
                      setAlokasiRuangMap((prev) => ({ ...prev, [String(item.id)]: String(val) }));
                    }}
                    style={styles.picker}
                    dropdownIconColor="#1E257F"
                  >
                    {ruangList.map((r) => (
                      <Picker.Item key={r.id} label={r.nama_ruang} value={String(r.id)} />
                    ))}
                  </Picker>
                </View>
              </View>
            )}
          />
        )}
      </KeyboardAvoidingView>

      {/* Bottom Sheet Pilih Ruangan Cetak Denah / Kartu Meja */}
      <Modal visible={Boolean(printDocType)} transparent animationType="slide" onRequestClose={() => setPrintDocType(null)}>
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {printDocType === 'denah' ? 'Pilih Ruangan — Cetak Denah' : 'Pilih Ruangan — Kartu Meja'}
              </Text>
              <TouchableOpacity onPress={() => setPrintDocType(null)} hitSlop={8}>
                <X size={20} color="#334155" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 380 }}>
              <TouchableOpacity
                disabled={printing}
                onPress={() => printDocType && handlePrintRoom(printDocType, null)}
                style={[styles.primaryBtn, { marginBottom: 10 }]}
              >
                <Text style={styles.primaryBtnText}>Cetak Semua Ruangan ({printRooms.length} Ruang)</Text>
              </TouchableOpacity>
              {printRooms.map((rm) => (
                <TouchableOpacity
                  key={rm.ruangId}
                  disabled={printing}
                  onPress={() => printDocType && handlePrintRoom(printDocType, rm.ruangId)}
                  style={styles.roomPickRow}
                >
                  <View>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#1A1818' }}>{rm.namaRuang}</Text>
                    <Text style={{ fontSize: 11, color: '#64748B' }}>{rm.seats.length} peserta</Text>
                  </View>
                  <Printer size={16} color="#1E257F" />
                </TouchableOpacity>
              ))}
            </ScrollView>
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
  headerActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 12,
  },
  headerActionText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  skel: { backgroundColor: '#E2E8F0', borderRadius: 16 },
  kpiGrid: { gap: 10, marginBottom: 12 },
  kpiRow: { flexDirection: 'row', gap: 10 },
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
  filterRow: { flexDirection: 'row', gap: 10 },
  filterCol: { flex: 1 },
  filterLabel: { fontSize: 10, fontWeight: '700', color: '#6C757D', letterSpacing: 0.4, marginBottom: 4 },
  pickerBox: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
    justifyContent: 'center',
    height: 44,
  },
  picker: { color: '#1A1818', height: 50, width: '100%' },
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
  btnSm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 10,
  },
  btnSmText: { fontSize: 12, fontWeight: '700' },
  emptyCard: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1A1818', marginTop: 10 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 8,
  },
  cardTitle: { fontSize: 13.5, fontWeight: '700', color: '#1A1818', flex: 1, marginRight: 8 },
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
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  sheetCard: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 16,
    maxHeight: '85%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: '#1E257F' },
  primaryBtn: {
    backgroundColor: '#1E257F',
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFF', fontSize: 13, fontWeight: '700' },
  roomPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
    backgroundColor: '#F8F9FA',
  },
});
