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
  DeviceEventEmitter,
  ToastAndroid,
  RefreshControl,
} from 'react-native';
import { supabase } from '../../services/supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { ChevronLeft, Save, Sparkles } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../utils/nilaiHelper';
import { generateCatatanWaliWithAI } from '../services/raporAiCatatanService';

export default function CatatanWali() {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20);

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);

  const [dataKelas, setDataKelas] = useState<any[]>([]);
  const [selectedKelasJson, setSelectedKelasJson] = useState('');

  const [dataSiswa, setDataSiswa] = useState<any[]>([]);
  const [catatanData, setCatatanData] = useState<Record<string, any>>({});
  const [aiDraftNipds, setAiDraftNipds] = useState<Record<string, boolean>>({});

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [aiGeneratingNipd, setAiGeneratingNipd] = useState<string | null>(null);
  const [aiProgressText, setAiProgressText] = useState('');

  useEffect(() => {
    fetchKelas();

    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchKelas();
    });

    return () => listener.remove();
  }, []);

  const fetchKelas = async () => {
    try {
      let { data } = await supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true });

      const userSession = await AsyncStorage.getItem('user_guru');
      const userPerms = await AsyncStorage.getItem('user_permissions');
      let permissions: string[] = [];
      if (userPerms) permissions = JSON.parse(userPerms);

      if (userSession) {
        const userObj = JSON.parse(userSession);
        if (userObj?.id) {
          const isAdmin = permissions.includes('*');
          if (!isAdmin && data) {
            data = data.filter(k => String(k.wali_kelas_id) === String(userObj.id));
          }
        }
      }
      setDataKelas(data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const handleFetchSiswa = async () => {
    if (!selectedKelasJson) return Alert.alert('Perhatian', 'Pilih Kelas terlebih dahulu!');

    const kelasObj = JSON.parse(selectedKelasJson);
    setIsLoading(true);
    try {
      const { data: siswaData, error } = await supabase
        .from('data_siswa')
        .select('*')
        .eq('kelas', kelasObj.nama_kelas)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (error) throw error;

      const nipdList = (siswaData || []).map(s => String(s.nipd || '').trim()).filter(Boolean);

      const { data: catatanDb } = nipdList.length > 0
        ? await supabase
            .from('catatan_wali')
            .select('*')
            .in('nipd', nipdList)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : { data: [] };

      const initialCatatan: Record<string, any> = {};
      (siswaData || []).forEach(s => {
        const cleanNipd = String(s.nipd || '').trim();
        const existing = catatanDb?.find(c => String(c.nipd || '').trim() === cleanNipd);
        initialCatatan[s.nipd] = {
          id: existing?.id || null,
          catatan: existing?.catatan || '',
          kenaikan_kelas: existing?.kenaikan_kelas || ''
        };
      });

      setCatatanData(initialCatatan);
      setAiDraftNipds({});
      setDataSiswa(siswaData || []);
    } catch (err: any) {
      Alert.alert('Error', `Gagal memuat data siswa: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCatatanChange = (nipd: string, field: string, value: string) => {
    setCatatanData((prev) => ({
      ...prev,
      [nipd]: { ...prev[nipd], [field]: value }
    }));
  };

  const applyAiResultsToState = (resultsMap: Map<string, string>, targetSiswaList: any[]) => {
    setCatatanData((prev) => {
      const next = { ...prev };
      targetSiswaList.forEach((s) => {
        const cleanNipd = String(s.nipd || '').trim();
        const aiText = resultsMap.get(cleanNipd);
        if (aiText) {
          next[s.nipd] = {
            ...(next[s.nipd] || { id: null, catatan: '', kenaikan_kelas: '' }),
            catatan: aiText,
          };
        }
      });
      return next;
    });

    setAiDraftNipds((prev) => {
      const next = { ...prev };
      targetSiswaList.forEach((s) => {
        const cleanNipd = String(s.nipd || '').trim();
        if (resultsMap.has(cleanNipd)) {
          next[s.nipd] = true;
        }
      });
      return next;
    });
  };

  const runGenerateSingle = async (siswa: any) => {
    const kelasObj = selectedKelasJson ? JSON.parse(selectedKelasJson) : null;
    setAiGeneratingNipd(siswa.nipd);
    setAiProgressText(`Membaca rapor ${siswa.nama}...`);
    try {
      const { resultsMap, generatedCount } = await generateCatatanWaliWithAI({
        siswaList: [siswa],
        kelasNama: kelasObj?.nama_kelas || siswa.kelas || '-',
        tahunAjaran: filterTahun,
        semester: filterSemester,
        onProgress: (info) => setAiProgressText(info.message),
        onStatusNotice: (notice) => setAiProgressText(notice),
      });

      if (generatedCount > 0) {
        applyAiResultsToState(resultsMap, [siswa]);
        Alert.alert(
          'Catatan AI Siap Ditinjau',
          `Catatan untuk ${siswa.nama} berhasil disusun. Silakan periksa/edit lalu tekan "Simpan Semua Catatan".`
        );
      } else {
        Alert.alert('Perhatian', 'AI tidak mengembalikan catatan yang valid. Silakan coba lagi.');
      }
    } catch (err: any) {
      Alert.alert('Gagal Generate AI', err?.message || 'Terjadi kendala saat memanggil layanan AI.');
    } finally {
      setAiGeneratingNipd(null);
      setAiProgressText('');
    }
  };

  const handleGenerateSingleAI = (siswa: any) => {
    if (isGeneratingAll || aiGeneratingNipd) return;
    const currentText = String(catatanData[siswa.nipd]?.catatan || '').trim();
    if (currentText) {
      Alert.alert(
        'Buat Ulang Catatan dengan AI?',
        `Catatan untuk ${siswa.nama} sudah terisi. Apakah ingin menimpanya dengan hasil baru dari AI?`,
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Ya, Generate Ulang', onPress: () => runGenerateSingle(siswa) },
        ]
      );
      return;
    }
    runGenerateSingle(siswa);
  };

  const runGenerateBatch = async (targetList: any[]) => {
    const kelasObj = selectedKelasJson ? JSON.parse(selectedKelasJson) : null;
    setIsGeneratingAll(true);
    setAiProgressText(`Menyiapkan data rapor untuk ${targetList.length} siswa...`);
    try {
      const { resultsMap, generatedCount, failedNipds } = await generateCatatanWaliWithAI({
        siswaList: targetList,
        kelasNama: kelasObj?.nama_kelas || '-',
        tahunAjaran: filterTahun,
        semester: filterSemester,
        onProgress: (info) => setAiProgressText(info.message),
        onStatusNotice: (notice) => setAiProgressText(notice),
      });

      if (generatedCount > 0) {
        applyAiResultsToState(resultsMap, targetList);
      }

      if (failedNipds.length === 0) {
        Alert.alert(
          'Generate AI Selesai',
          `${generatedCount} catatan wali kelas berhasil disusun dari keseluruhan rapor siswa. Silakan tinjau/edit lalu tekan "Simpan Semua Catatan".`
        );
      } else {
        Alert.alert(
          'Generate AI Sebagian Selesai',
          `${generatedCount} dari ${targetList.length} catatan berhasil disusun. ${failedNipds.length} siswa belum terisi dan dapat dicoba ulang secara satuan.`
        );
      }
    } catch (err: any) {
      Alert.alert('Gagal Generate AI', err?.message || 'Terjadi kendala saat memanggil layanan AI.');
    } finally {
      setIsGeneratingAll(false);
      setAiProgressText('');
    }
  };

  const handleGenerateAllAI = () => {
    if (dataSiswa.length === 0 || isGeneratingAll || aiGeneratingNipd) return;

    const emptySiswa = dataSiswa.filter(s => !String(catatanData[s.nipd]?.catatan || '').trim());
    const filledCount = dataSiswa.length - emptySiswa.length;

    if (filledCount === 0) {
      runGenerateBatch(dataSiswa);
      return;
    }

    if (filledCount === dataSiswa.length) {
      Alert.alert(
        'Timpa Semua Catatan?',
        `Seluruh ${dataSiswa.length} siswa di kelas ini sudah memiliki catatan. Ingin menimpa ulang semuanya dengan hasil Generate AI?`,
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Timpa Semua', onPress: () => runGenerateBatch(dataSiswa) },
        ]
      );
      return;
    }

    Alert.alert(
      'Pilih Target Generate AI',
      `Sudah ada ${filledCount} siswa yang memiliki catatan dan ${emptySiswa.length} siswa masih kosong.`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: `Timpa Semua (${dataSiswa.length})`, onPress: () => runGenerateBatch(dataSiswa) },
        { text: `Isi yang Kosong (${emptySiswa.length})`, onPress: () => runGenerateBatch(emptySiswa) },
      ]
    );
  };

  const handleSaveAll = async () => {
    if (dataSiswa.length === 0) return;
    setIsSaving(true);
    try {
      const promises = dataSiswa.map(async (siswa) => {
        const cData = catatanData[siswa.nipd];
        const payload = {
          nipd: siswa.nipd,
          tahun_ajaran: filterTahun,
          semester: filterSemester,
          catatan: cData?.catatan || '',
          kenaikan_kelas: filterSemester === 'Genap' ? (cData?.kenaikan_kelas || '') : null
        };

        if (cData?.id) {
          return supabase.from('catatan_wali').update(payload).eq('id', cData.id);
        } else {
          if (payload.catatan || payload.kenaikan_kelas) {
            return supabase.from('catatan_wali').insert([payload]);
          }
        }
      });

      await Promise.all(promises);
      setAiDraftNipds({});
      Alert.alert('Berhasil', 'Semua catatan wali berhasil disimpan!');
      handleFetchSiswa();
    } catch (err) {
      Alert.alert('Error', 'Gagal menyimpan catatan wali');
    } finally {
      setIsSaving(false);
    }
  };

  const isAnyAiBusy = isGeneratingAll || Boolean(aiGeneratingNipd);
  const draftCount = Object.keys(aiDraftNipds).length;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 20) + 12 }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Catatan Wali Kelas</Text>
        </View>
        <Text style={styles.headerSubtitle}>Kelola catatan akademik atau susun otomatis dengan AI dari keseluruhan rapor.</Text>
      </View>

      <ScrollView
        refreshControl={
          <RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} colors={['#1E257F']} tintColor="#1E257F" />
        }
        style={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* SECTION 1: FILTER */}
        <View style={styles.filterCard}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Tahun Ajaran</Text>
              <View style={styles.pickerWrapper}>
                <Picker
                  selectedValue={filterTahun}
                  onValueChange={(v) => {
                    setFilterTahun(v);
                    setDataSiswa([]);
                    setAiDraftNipds({});
                  }}
                >
                  {tahunOptions.map((tp) => (
                    <Picker.Item key={tp} label={tp} value={tp} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Semester</Text>
              <View style={styles.pickerWrapper}>
                <Picker
                  selectedValue={filterSemester}
                  onValueChange={(v) => {
                    setFilterSemester(v);
                    setDataSiswa([]);
                    setAiDraftNipds({});
                  }}
                >
                  <Picker.Item label="Ganjil" value="Ganjil" />
                  <Picker.Item label="Genap" value="Genap" />
                </Picker>
              </View>
            </View>
          </View>

          <Text style={styles.filterLabel}>Kelas Wali</Text>
          <View style={styles.pickerWrapper}>
            <Picker
              selectedValue={selectedKelasJson}
              onValueChange={(v) => {
                setSelectedKelasJson(v);
                setDataSiswa([]);
                setAiDraftNipds({});
              }}
            >
              <Picker.Item label="-- Pilih Kelas --" value="" />
              {dataKelas.map((k) => <Picker.Item key={k.id} label={k.nama_kelas} value={JSON.stringify(k)} />)}
            </Picker>
          </View>

          <TouchableOpacity style={styles.btnFetch} onPress={handleFetchSiswa} disabled={isLoading || isAnyAiBusy}>
            {isLoading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnFetchText}>Tampilkan Siswa</Text>}
          </TouchableOpacity>
        </View>

        {/* SECTION AI BATCH ACTION & STATUS */}
        {dataSiswa.length > 0 && (
          <View style={styles.aiActionBox}>
            <View style={{ flex: 1 }}>
              <Text style={styles.aiActionTitle}>Generate Otomatis dari Rapor</Text>
              <Text style={styles.aiActionSub}>
                AI membaca nilai, capaian TP, kokurikuler, ekskul, &amp; kehadiran ({dataSiswa.length} siswa).
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.btnGenerateAll, (isAnyAiBusy || isSaving) && styles.btnDisabled]}
              onPress={handleGenerateAllAI}
              disabled={isAnyAiBusy || isSaving}
            >
              {isGeneratingAll ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Sparkles color="#fff" size={16} />
              )}
              <Text style={styles.btnGenerateAllText}>
                {isGeneratingAll ? 'Proses...' : 'AI Semua'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {isAnyAiBusy && aiProgressText ? (
          <View style={styles.progressBanner}>
            <ActivityIndicator size="small" color="#4338ca" />
            <Text style={styles.progressText}>{aiProgressText}</Text>
          </View>
        ) : null}

        {!isAnyAiBusy && draftCount > 0 ? (
          <View style={styles.draftBanner}>
            <Text style={styles.draftBannerText}>
              {draftCount} draft catatan AI belum disimpan. Tinjau/edit bila perlu lalu tekan &ldquo;Simpan Semua Catatan&rdquo;.
            </Text>
          </View>
        ) : null}

        {/* SECTION 2: LIST CATATAN */}
        <View style={[styles.listContainer, { paddingBottom: 120 + bottomPadding }]}>
          {dataSiswa.map((siswa, idx) => {
            const cData = catatanData[siswa.nipd] || {};
            const isRowGenerating = aiGeneratingNipd === siswa.nipd;
            const isDraftAi = Boolean(aiDraftNipds[siswa.nipd]);
            return (
              <View key={siswa.id} style={styles.studentCard}>
                <View style={styles.studentHeader}>
                  <View style={styles.numberBadge}><Text style={styles.numberText}>{idx + 1}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.studentName}>{siswa.nama}</Text>
                    <Text style={styles.studentSub}>{siswa.nisn} / {siswa.nipd}</Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.btnGenerateSingle, (isAnyAiBusy || isSaving) && styles.btnDisabled]}
                    onPress={() => handleGenerateSingleAI(siswa)}
                    disabled={isAnyAiBusy || isSaving}
                  >
                    {isRowGenerating ? (
                      <ActivityIndicator size="small" color="#4338ca" />
                    ) : (
                      <Sparkles size={14} color="#4338ca" />
                    )}
                    <Text style={styles.btnGenerateSingleText}>
                      {isRowGenerating ? 'Menyusun...' : 'Generate AI'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.inputSection}>
                  <View style={styles.inputHeaderRow}>
                    <Text style={styles.inputLabel}>Catatan Wali Kelas</Text>
                    {isDraftAi && (
                      <View style={styles.draftPill}>
                        <Sparkles size={10} color="#4338ca" />
                        <Text style={styles.draftPillText}>Draft AI</Text>
                      </View>
                    )}
                  </View>
                  <TextInput
                    style={[styles.textArea, isDraftAi && styles.textAreaDraft]}
                    multiline
                    numberOfLines={4}
                    placeholder="Tulis pesan motivasi, pencapaian akademik, atau tekan Generate AI..."
                    placeholderTextColor="#9ca3af"
                    value={cData.catatan}
                    onChangeText={(t) => handleCatatanChange(siswa.nipd, 'catatan', t)}
                    textAlignVertical="top"
                  />

                  {filterSemester === 'Genap' && (
                    <View style={{ marginTop: 16 }}>
                      <Text style={styles.inputLabel}>Status Kenaikan Kelas</Text>
                      <View style={styles.pickerWrapper}>
                        <Picker
                          selectedValue={cData.kenaikan_kelas}
                          onValueChange={(v) => handleCatatanChange(siswa.nipd, 'kenaikan_kelas', v)}
                        >
                          <Picker.Item label="-- Pilih Status --" value="" />
                          <Picker.Item label="Naik Kelas" value="Naik Kelas" />
                          <Picker.Item label="Naik Bersyarat" value="Naik Bersyarat" />
                          <Picker.Item label="Tidak Naik" value="Tidak Naik" />
                        </Picker>
                      </View>
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>

      {/* Floating Save Button */}
      {dataSiswa.length > 0 && (
        <View style={[styles.floatingAction, { bottom: bottomPadding + 14 }]}>
          <TouchableOpacity
            style={[styles.btnSaveFull, (isSaving || isAnyAiBusy) && styles.btnDisabled]}
            onPress={handleSaveAll}
            disabled={isSaving || isAnyAiBusy}
          >
            {isSaving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Save color="#fff" size={20} />
                <Text style={styles.btnSaveFullText}>Simpan Semua Catatan</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: { backgroundColor: '#1E257F', paddingBottom: 20, paddingHorizontal: 20 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  backBtn: { marginRight: 16 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#fff' },
  headerSubtitle: { color: '#e0e7ff', fontSize: 13 },

  content: { flex: 1, padding: 16 },
  filterCard: { backgroundColor: '#fff', padding: 16, borderRadius: 16, marginBottom: 14, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
  filterLabel: { fontSize: 12, fontWeight: 'bold', color: '#6b7280', marginBottom: 4 },
  pickerWrapper: { backgroundColor: '#f9fafb', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, marginBottom: 12, overflow: 'hidden' },
  btnFetch: { backgroundColor: '#1E257F', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  btnFetchText: { color: '#fff', fontSize: 15, fontWeight: 'bold' },

  aiActionBox: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  aiActionTitle: { fontSize: 13, fontWeight: 'bold', color: '#1E257F' },
  aiActionSub: { fontSize: 11, color: '#4338CA', marginTop: 2 },
  btnGenerateAll: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  btnGenerateAllText: { color: '#fff', fontSize: 12, fontWeight: 'bold' },

  progressBanner: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressText: { flex: 1, fontSize: 12, color: '#3730A3', fontWeight: '600' },

  draftBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  draftBannerText: { fontSize: 12, color: '#92400E', lineHeight: 17 },

  listContainer: { paddingBottom: 120 },
  studentCard: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 },
  studentHeader: { flexDirection: 'row', alignItems: 'center', padding: 14, borderBottomWidth: 1, borderBottomColor: '#f3f4f6', gap: 10 },
  numberBadge: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#ECEEFF', justifyContent: 'center', alignItems: 'center' },
  numberText: { fontSize: 13, fontWeight: 'bold', color: '#1E257F' },
  studentName: { fontSize: 15, fontWeight: 'bold', color: '#1f2937' },
  studentSub: { fontSize: 12, color: '#6b7280' },

  btnGenerateSingle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  btnGenerateSingleText: { fontSize: 11, fontWeight: 'bold', color: '#4338CA' },

  inputSection: { padding: 14 },
  inputHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  inputLabel: { fontSize: 12, fontWeight: 'bold', color: '#6b7280', textTransform: 'uppercase' },
  draftPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  draftPillText: { fontSize: 10, fontWeight: '700', color: '#4338CA' },
  textArea: { backgroundColor: '#f9fafb', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, fontSize: 14, color: '#1f2937', minHeight: 100 },
  textAreaDraft: { borderColor: '#A5B4FC', backgroundColor: '#F5F7FF' },

  floatingAction: { position: 'absolute', left: 20, right: 20 },
  btnSaveFull: { backgroundColor: '#1E257F', paddingVertical: 15, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, shadowColor: '#1E257F', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 5 },
  btnSaveFullText: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  btnDisabled: { opacity: 0.55 },
});
