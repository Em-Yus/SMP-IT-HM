import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../services/supabaseClient';
import { Picker } from '@react-native-picker/picker';
import { ChevronLeft, Save, Plus, Trash2 } from 'lucide-react-native';
import { router } from 'expo-router';
import { isBosItem, BOS_PINDAHAN_NOMINAL, BOS_PINDAHAN_MIN_YEAR } from '../utils/biayaMutuHelper';
import { usePullToRefresh } from '../hooks/usePullToRefresh';

const defaultItems = [
  { id: 1, uraian: 'PPDB', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 2, uraian: 'Daftar Ulang', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 3, uraian: 'SDP', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 4, uraian: 'MPLS', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 5, uraian: 'Attribut', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 6, uraian: 'Meeting Class', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 7, uraian: 'Jas', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 8, uraian: 'Kaos', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 9, uraian: 'Semester', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 10, uraian: 'Kitab', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 11, uraian: 'PHBI', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 20, uraian: 'PHBN', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 12, uraian: 'Sampul Raport', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 13, uraian: 'OSIS', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 21, uraian: 'Pramuka', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 14, uraian: 'UKS', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 15, uraian: 'Akhirussanah', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 16, uraian: 'Ijazah', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 17, uraian: 'Ujian Kelulusan', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 18, uraian: 'Zarkasi', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 19, uraian: 'TKA', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 22, uraian: 'Dana BOS', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
];

export default function BiayaMutu() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(() => fetchData());
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 20);
  const currentYear = new Date().getFullYear();
  const defaultTahun =
    new Date().getMonth() >= 6 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const tahunOptions = useMemo(() => {
    const list: string[] = [];
    for (let y = 2023; y <= currentYear + 1; y++) {
      list.push(`${y}/${y + 1}`);
    }
    return list;
  }, [currentYear]);

  const [tahunPelajaran, setTahunPelajaran] = useState(defaultTahun);
  const [semester] = useState('Tahunan');
  const [tipeSiswa, setTipeSiswa] = useState('Siswa Baru');

  const [anggaran, setAnggaran] = useState<any[]>(defaultItems);
  const [recordId, setRecordId] = useState<number | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    fetchData();
  }, [tahunPelajaran, tipeSiswa]);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('biaya_pengembangan_mutu')
        .select('*')
        .eq('tahun_pelajaran', tahunPelajaran)
        .eq('semester', semester)
        .eq('tipe_siswa', tipeSiswa)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        setRecordId(data.id);
        if (data.data_anggaran && data.data_anggaran.length > 0) {
          setAnggaran(data.data_anggaran);
        } else {
          setAnggaran(defaultItems);
        }
      } else {
        setRecordId(null);
        const { data: latestData } = await supabase
          .from('biaya_pengembangan_mutu')
          .select('data_anggaran')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestData && latestData.data_anggaran && latestData.data_anggaran.length > 0) {
          const templateItems = latestData.data_anggaran.map((item: any) => ({
            ...item,
            tingkat7: 0,
            tingkat8: 0,
            tingkat9: 0,
          }));
          setAnggaran(templateItems);
        } else {
          setAnggaran(defaultItems);
        }
      }
    } catch (err: any) {
      Alert.alert('Error', `Gagal memuat data: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (id: number, field: string, value: string) => {
    const numericValue = value.replace(/[^0-9]/g, '');
    const num = numericValue ? parseInt(numericValue, 10) : 0;
    setAnggaran((prev) => prev.map((item) => (item.id === id ? { ...item, [field]: num } : item)));
  };

  const handleUraianChange = (id: number, value: string) => {
    setAnggaran((prev) => prev.map((item) => (item.id === id ? { ...item, uraian: value } : item)));
  };

  const handleAddItem = () => {
    const newItem = { id: Date.now(), uraian: '', tingkat7: 0, tingkat8: 0, tingkat9: 0 };
    setAnggaran([...anggaran, newItem]);
  };

  const handleDeleteItem = (id: number) => {
    Alert.alert('Hapus?', 'Uraian ini akan dihapus dari daftar.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: () => setAnggaran((prev) => prev.filter((item) => item.id !== id)),
      },
    ]);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const payload = {
        tahun_pelajaran: tahunPelajaran,
        semester: semester,
        tipe_siswa: tipeSiswa,
        data_anggaran: anggaran,
      };
      if (recordId) {
        const { error } = await supabase.from('biaya_pengembangan_mutu').update(payload).eq('id', recordId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('biaya_pengembangan_mutu')
          .insert([payload])
          .select()
          .single();
        if (error) throw error;
        if (data) setRecordId(data.id);
      }
      Alert.alert('Berhasil', 'Data biaya pengembangan mutu tersimpan!');
    } catch (err: any) {
      Alert.alert('Error', `Gagal menyimpan: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const selectedStartYear = parseInt(String(tahunPelajaran || '').split('/')[0], 10) || 0;
  const isBosRuleYear = selectedStartYear >= BOS_PINDAHAN_MIN_YEAR;
  const entryGradeForTipe =
    tipeSiswa === 'Pindahan Kelas 8' ? 8 : tipeSiswa === 'Pindahan Kelas 9' ? 9 : 7;

  const nonBosItems = anggaran.filter((item) => !isBosItem(item));
  const bosItems = anggaran.filter((item) => isBosItem(item));

  const totalTingkat7 = nonBosItems.reduce((sum, item) => sum + (item.tingkat7 || item.kelas7 || 0), 0);
  const totalTingkat8 = nonBosItems.reduce((sum, item) => sum + (item.tingkat8 || item.kelas8 || 0), 0);
  const totalTingkat9 = nonBosItems.reduce((sum, item) => sum + (item.tingkat9 || item.kelas9 || 0), 0);
  const grandTotal = totalTingkat7 + totalTingkat8 + totalTingkat9;

  const rawBos7 = bosItems.reduce((sum, item) => sum + (item.tingkat7 || item.kelas7 || 0), 0);
  const rawBos8 = bosItems.reduce((sum, item) => sum + (item.tingkat8 || item.kelas8 || 0), 0);
  const rawBos9 = bosItems.reduce((sum, item) => sum + (item.tingkat9 || item.kelas9 || 0), 0);
  const effBos = !isBosRuleYear
    ? 0
    : entryGradeForTipe === 7
    ? rawBos7 > 0
      ? rawBos7
      : BOS_PINDAHAN_NOMINAL
    : entryGradeForTipe === 8
    ? rawBos8 > 0
      ? rawBos8
      : BOS_PINDAHAN_NOMINAL
    : rawBos9 > 0
    ? rawBos9
    : BOS_PINDAHAN_NOMINAL;
  const entryNormalTotal =
    entryGradeForTipe === 7 ? totalTingkat7 : entryGradeForTipe === 8 ? totalTingkat8 : totalTingkat9;

  const formatInputVal = (val: any) => {
    const n = Number(val) || 0;
    return n > 0 ? n.toLocaleString('id-ID') : '';
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
      {/* HEADER FIXED */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Biaya Pengembangan Mutu</Text>
            <Text style={styles.headerSubtitle}>Atur paket tarif 3 jenjang per angkatan masuk</Text>
          </View>
        </View>
      </View>

      <ScrollView refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} colors={['#1E257F']} tintColor="#1E257F" />}
        style={styles.content}
        contentContainerStyle={{ paddingBottom: bottomPadding + 92 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* SECTION 1: FILTER CARD (Gaya Input Nilai) */}
        <View style={styles.filterCard}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>TP (Angkatan Masuk)</Text>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={tahunPelajaran} onValueChange={(v) => setTahunPelajaran(String(v))}>
                  {tahunOptions.map((tp) => (
                    <Picker.Item key={tp} label={tp} value={tp} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Tipe Siswa</Text>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={tipeSiswa} onValueChange={(v) => setTipeSiswa(String(v))}>
                  <Picker.Item label="Siswa Baru" value="Siswa Baru" />
                  <Picker.Item label="Pindahan Kls 8" value="Pindahan Kelas 8" />
                  <Picker.Item label="Pindahan Kls 9" value="Pindahan Kelas 9" />
                </Picker>
              </View>
            </View>
          </View>

          {/* Ringkasan Tarif Normal 3 Jenjang */}
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
            <View style={styles.summaryPill}>
              <Text style={styles.summaryPillLabel}>Normal Kls 7</Text>
              <Text style={styles.summaryPillVal} numberOfLines={1} adjustsFontSizeToFit>
                Rp {totalTingkat7.toLocaleString('id-ID')}
              </Text>
            </View>
            <View style={styles.summaryPill}>
              <Text style={styles.summaryPillLabel}>Normal Kls 8</Text>
              <Text style={styles.summaryPillVal} numberOfLines={1} adjustsFontSizeToFit>
                Rp {totalTingkat8.toLocaleString('id-ID')}
              </Text>
            </View>
            <View style={styles.summaryPill}>
              <Text style={styles.summaryPillLabel}>Normal Kls 9</Text>
              <Text style={styles.summaryPillVal} numberOfLines={1} adjustsFontSizeToFit>
                Rp {totalTingkat9.toLocaleString('id-ID')}
              </Text>
            </View>
          </View>

          {isBosRuleYear && effBos > 0 && (
            <View style={styles.bosSummaryBanner}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.bosSummaryTitle}>
                  Masuk &gt; 31 Agu (Kls {entryGradeForTipe}) + Dana BOS
                </Text>
                <Text style={styles.bosSummarySub}>
                  Tarif normal + Rp {effBos.toLocaleString('id-ID')} BOS
                </Text>
              </View>
              <Text style={styles.bosSummaryVal}>
                Rp {(entryNormalTotal + effBos).toLocaleString('id-ID')}
              </Text>
            </View>
          )}

          <View style={styles.infoBanner}>
            <Text style={styles.infoBannerTitle}>Ketentuan Otomatis Siswa Baru, Pindahan &amp; Dana BOS</Text>
            <Text style={styles.infoBannerText}>
              • Pindahan Kelas 7 otomatis mengikuti tarif Siswa Baru sesuai angkatannya.{'\n'}
              • Mulai TP 2026/2027 dst., cukup isi nominal Pengganti Dana BOS di kartu "Dana BOS" (kuning) pada kolom tingkat masuknya. Masuk &gt; 31 Agu otomatis ditagih (default Rp 1.160.000 jika 0); masuk s/d 31 Agu otomatis Rp 0.
            </Text>
          </View>
        </View>

        {/* SECTION 2: DAFTAR KARTU ITEM (LAYOUT VERTIKAL ALA INPUT NILAI — TANPA GESER HORIZONTAL) */}
        {isLoading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color="#1E257F" />
            <Text style={styles.loadingText}>Memuat rincian biaya...</Text>
          </View>
        ) : (
          <View style={styles.cardListContainer}>
            {anggaran.map((item, idx) => {
              const itemIsBos = isBosItem(item);
              const val7 = Number(item.tingkat7 ?? item.kelas7 ?? 0) || 0;
              const val8 = Number(item.tingkat8 ?? item.kelas8 ?? 0) || 0;
              const val9 = Number(item.tingkat9 ?? item.kelas9 ?? 0) || 0;
              const rowTotal = val7 + val8 + val9;

              return (
                <View
                  key={item.id}
                  style={[styles.itemCard, itemIsBos && styles.itemCardBos]}
                >
                  {/* Baris Atas: Nomor + Input Nama Uraian + Total Baris + Tombol Hapus */}
                  <View style={styles.cardHeaderRow}>
                    <View style={[styles.numBadge, itemIsBos && styles.numBadgeBos]}>
                      <Text style={[styles.numBadgeText, itemIsBos && styles.numBadgeTextBos]}>
                        {idx + 1}
                      </Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <TextInput
                        style={[styles.uraianInput, itemIsBos && styles.uraianInputBos]}
                        value={item.uraian}
                        onChangeText={(t) => handleUraianChange(item.id, t)}
                        placeholder="Nama Uraian Pembayaran..."
                        placeholderTextColor="#94a3b8"
                      />
                    </View>

                    <TouchableOpacity onPress={() => handleDeleteItem(item.id)} style={styles.btnDel}>
                      <Trash2 size={16} color="#ef4444" />
                    </TouchableOpacity>
                  </View>

                  {itemIsBos ? (
                    <View style={styles.bosHintPill}>
                      <Text style={styles.bosHintText}>
                        Kondisional: Khusus daftar/pindah &gt; 31 Agu (masuk ≤ 31 Agu otomatis Rp 0)
                      </Text>
                    </View>
                  ) : rowTotal > 0 ? (
                    <Text style={styles.rowTotalHint}>
                      Total 3 jenjang: Rp {rowTotal.toLocaleString('id-ID')}
                    </Text>
                  ) : null}

                  {/* Baris Nominal: 3 Kolom Sejajar (Kelas 7 | Kelas 8 | Kelas 9) */}
                  <View style={styles.gradesRow}>
                    <View style={styles.gradeCol}>
                      <Text style={styles.gradeLabel}>Kelas 7</Text>
                      <TextInput
                        style={[
                          styles.gradeInputField,
                          val7 > 0 && styles.gradeInputFilled,
                          itemIsBos && val7 > 0 && styles.gradeInputBosFilled,
                        ]}
                        keyboardType="numeric"
                        placeholder="0"
                        placeholderTextColor="#9ca3af"
                        value={formatInputVal(val7)}
                        onChangeText={(t) => handleInputChange(item.id, 'tingkat7', t)}
                      />
                    </View>

                    <View style={styles.gradeCol}>
                      <Text style={styles.gradeLabel}>Kelas 8</Text>
                      <TextInput
                        style={[
                          styles.gradeInputField,
                          val8 > 0 && styles.gradeInputFilled,
                          itemIsBos && val8 > 0 && styles.gradeInputBosFilled,
                        ]}
                        keyboardType="numeric"
                        placeholder="0"
                        placeholderTextColor="#9ca3af"
                        value={formatInputVal(val8)}
                        onChangeText={(t) => handleInputChange(item.id, 'tingkat8', t)}
                      />
                    </View>

                    <View style={styles.gradeCol}>
                      <Text style={styles.gradeLabel}>Kelas 9</Text>
                      <TextInput
                        style={[
                          styles.gradeInputField,
                          val9 > 0 && styles.gradeInputFilled,
                          itemIsBos && val9 > 0 && styles.gradeInputBosFilled,
                        ]}
                        keyboardType="numeric"
                        placeholder="0"
                        placeholderTextColor="#9ca3af"
                        value={formatInputVal(val9)}
                        onChangeText={(t) => handleInputChange(item.id, 'tingkat9', t)}
                      />
                    </View>
                  </View>
                </View>
              );
            })}

            {/* Tombol Tambah Item */}
            <TouchableOpacity style={styles.btnAddRow} onPress={handleAddItem} activeOpacity={0.8}>
              <Plus size={18} color="#059669" />
              <Text style={styles.btnAddRowText}>Tambah Uraian Biaya Baru</Text>
            </TouchableOpacity>

            {/* Grand Total Card */}
            <View style={styles.grandTotalCard}>
              <View style={styles.grandTotalHeader}>
                <Text style={styles.grandTotalLabel}>Akumulasi Tarif Normal (3 Jenjang)</Text>
                <Text style={styles.grandTotalValue}>Rp {grandTotal.toLocaleString('id-ID')}</Text>
              </View>
              <View style={styles.gradesRow}>
                <View style={styles.totalGradeTile}>
                  <Text style={styles.totalGradeLabel}>Kelas 7</Text>
                  <Text style={styles.totalGradeVal} numberOfLines={1} adjustsFontSizeToFit>
                    Rp {totalTingkat7.toLocaleString('id-ID')}
                  </Text>
                </View>
                <View style={styles.totalGradeTile}>
                  <Text style={styles.totalGradeLabel}>Kelas 8</Text>
                  <Text style={styles.totalGradeVal} numberOfLines={1} adjustsFontSizeToFit>
                    Rp {totalTingkat8.toLocaleString('id-ID')}
                  </Text>
                </View>
                <View style={styles.totalGradeTile}>
                  <Text style={styles.totalGradeLabel}>Kelas 9</Text>
                  <Text style={styles.totalGradeVal} numberOfLines={1} adjustsFontSizeToFit>
                    Rp {totalTingkat9.toLocaleString('id-ID')}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        )}
      </ScrollView>

      {/* FLOATING SAVE BUTTON */}
      <View style={[styles.floatingAction, { bottom: bottomPadding }]}>
        <TouchableOpacity
          style={[styles.btnSaveFull, (isSaving || isLoading) && { opacity: 0.7 }]}
          onPress={handleSave}
          disabled={isSaving || isLoading}
        >
          {isSaving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Save color="#fff" size={19} />
              <Text style={styles.btnSaveFullText}>Simpan Konfigurasi</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingBottom: 16,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  backBtn: { padding: 6, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.18)' },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#fff' },
  headerSubtitle: { color: '#e0e7ff', fontSize: 11.5, marginTop: 1 },

  content: { flex: 1, padding: 14 },

  filterCard: {
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterLabel: { fontSize: 11, fontWeight: '700', color: '#64748b', marginBottom: 4 },
  pickerWrapper: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
  },
  summaryPill: {
    flex: 1,
    backgroundColor: '#eff6ff',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: '#dbeafe',
  },
  summaryPillLabel: { fontSize: 10, color: '#1E257F', fontWeight: '700' },
  summaryPillVal: { fontSize: 12, color: '#1E257F', fontWeight: '800', marginTop: 2 },

  bosSummaryBanner: {
    marginTop: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 9,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bosSummaryTitle: { fontSize: 10.5, fontWeight: '800', color: '#92400e' },
  bosSummarySub: { fontSize: 10, color: '#b45309', marginTop: 1 },
  bosSummaryVal: { fontSize: 13, fontWeight: '800', color: '#92400e' },

  infoBanner: {
    marginTop: 10,
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 10,
    padding: 10,
  },
  infoBannerTitle: { fontSize: 11, fontWeight: '800', color: '#1E257F', marginBottom: 4 },
  infoBannerText: { fontSize: 11, color: '#312e81', lineHeight: 16 },

  loadingBox: { paddingVertical: 48, alignItems: 'center', gap: 10 },
  loadingText: { fontSize: 13, color: '#64748b', fontWeight: '600' },

  cardListContainer: { gap: 12 },
  itemCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  itemCardBos: {
    backgroundColor: '#fffbeb',
    borderColor: '#fcd34d',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  numBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#EEF2FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  numBadgeBos: { backgroundColor: '#fef3c7' },
  numBadgeText: { fontSize: 12, fontWeight: '800', color: '#1E257F' },
  numBadgeTextBos: { color: '#92400e' },
  uraianInput: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13.5,
    fontWeight: '700',
    color: '#1e293b',
  },
  uraianInputBos: {
    backgroundColor: '#fff',
    borderColor: '#fde68a',
    color: '#92400e',
  },
  btnDel: {
    padding: 8,
    backgroundColor: '#fef2f2',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  bosHintPill: {
    marginTop: 6,
    backgroundColor: '#fef3c7',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  bosHintText: { fontSize: 10.5, fontWeight: '700', color: '#92400e' },
  rowTotalHint: {
    marginTop: 5,
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748b',
  },

  gradesRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  gradeCol: { flex: 1 },
  gradeLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
    textAlign: 'center',
    marginBottom: 4,
  },
  gradeInputField: {
    width: '100%',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    backgroundColor: '#ffffff',
    paddingVertical: 8,
    paddingHorizontal: 6,
    fontSize: 12.5,
    fontWeight: '800',
    color: '#1e293b',
    textAlign: 'center',
  },
  gradeInputFilled: {
    backgroundColor: '#EEF2FF',
    borderColor: '#A5B4FC',
    color: '#1E257F',
  },
  gradeInputBosFilled: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    color: '#92400e',
  },

  btnAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#10b981',
    backgroundColor: '#ecfdf5',
    gap: 8,
  },
  btnAddRowText: { color: '#059669', fontWeight: '800', fontSize: 13.5 },

  grandTotalCard: {
    backgroundColor: '#1E257F',
    borderRadius: 16,
    padding: 14,
  },
  grandTotalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.18)',
  },
  grandTotalLabel: { fontSize: 11.5, fontWeight: '700', color: '#c7d2fe' },
  grandTotalValue: { fontSize: 16, fontWeight: '900', color: '#84D43F' },
  totalGradeTile: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
  },
  totalGradeLabel: { fontSize: 10, color: '#c7d2fe', fontWeight: '700' },
  totalGradeVal: { fontSize: 11.5, color: '#fff', fontWeight: '800', marginTop: 2 },

  floatingAction: { position: 'absolute', left: 16, right: 16 },
  btnSaveFull: {
    backgroundColor: '#1E257F',
    paddingVertical: 15,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  btnSaveFullText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
});
