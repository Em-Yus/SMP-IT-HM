import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  DeviceEventEmitter,
  ToastAndroid,
  RefreshControl,
  StatusBar,
  Animated,
} from 'react-native';
import { supabase } from '../../services/supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { ChevronLeft, Save, Sparkles, Search, X, RefreshCw } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../utils/nilaiHelper';
import { generateCatatanWaliWithAI } from '../services/raporAiCatatanService';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

export default function CatatanWaliScreen() {
  const insets = useSafeAreaInsets();
  const { keyboardHeight, isKeyboardVisible } = useKeyboardInset();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;
  const fetchSeqRef = useRef(0);

  const bottomSafe = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 16);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);
  const [searchQuery, setSearchQuery] = useState('');

  const [dataKelas, setDataKelas] = useState<any[]>([]);
  const [selectedKelasId, setSelectedKelasId] = useState('');

  const [dataSiswa, setDataSiswa] = useState<any[]>([]);
  const [catatanData, setCatatanData] = useState<Record<string, any>>({});
  const [aiDraftNipds, setAiDraftNipds] = useState<Record<string, boolean>>({});

  const [isInitialKelasLoading, setIsInitialKelasLoading] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [aiGeneratingNipd, setAiGeneratingNipd] = useState<string | null>(null);
  const [aiProgressText, setAiProgressText] = useState('');

  const selectedKelasObj = useMemo(
    () => dataKelas.find((k) => String(k.id) === String(selectedKelasId)) || null,
    [dataKelas, selectedKelasId]
  );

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

  const fetchKelas = async () => {
    setIsInitialKelasLoading(true);
    try {
      let { data, error } = await supabase
        .from('data_kelas')
        .select('*')
        .order('nama_kelas', { ascending: true });
      if (error) throw error;

      const userSession = await AsyncStorage.getItem('user_guru');
      const userPerms = await AsyncStorage.getItem('user_permissions');
      let permissions: string[] = [];
      if (userPerms) permissions = JSON.parse(userPerms);

      if (userSession) {
        const userObj = JSON.parse(userSession);
        if (userObj?.id) {
          const isAdmin = permissions.includes('*');
          if (!isAdmin && data) {
            data = data.filter((k) => String(k.wali_kelas_id) === String(userObj.id));
          }
        }
      }
      const list = data || [];
      setDataKelas(list);
      if (list.length > 0) {
        setSelectedKelasId((prev) =>
          prev && list.some((k) => String(k.id) === prev) ? prev : String(list[0].id)
        );
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Gagal memuat daftar kelas wali.');
    } finally {
      setIsInitialKelasLoading(false);
    }
  };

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

  const fetchSiswaAndCatatan = async () => {
    if (!selectedKelasObj) {
      setDataSiswa([]);
      setCatatanData({});
      setAiDraftNipds({});
      return;
    }

    const seq = ++fetchSeqRef.current;
    setIsLoading(true);
    try {
      const { data: siswaData, error } = await supabase
        .from('data_siswa')
        .select('*')
        .eq('kelas', selectedKelasObj.nama_kelas)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (seq !== fetchSeqRef.current) return;
      if (error) throw error;

      const nipdList = (siswaData || []).map((s) => String(s.nipd || '').trim()).filter(Boolean);

      const { data: catatanDb, error: cErr } =
        nipdList.length > 0
          ? await supabase
              .from('catatan_wali')
              .select('*')
              .in('nipd', nipdList)
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
          : { data: [], error: null };

      if (seq !== fetchSeqRef.current) return;
      if (cErr) throw cErr;

      const initialCatatan: Record<string, any> = {};
      (siswaData || []).forEach((s) => {
        const cleanNipd = String(s.nipd || '').trim();
        const existing = catatanDb?.find((c) => String(c.nipd || '').trim() === cleanNipd);
        initialCatatan[s.nipd] = {
          id: existing?.id || null,
          catatan: existing?.catatan || '',
          kenaikan_kelas: existing?.kenaikan_kelas || '',
        };
      });

      setCatatanData(initialCatatan);
      setAiDraftNipds({});
      setDataSiswa(siswaData || []);
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      Alert.alert('Error', `Gagal memuat data siswa: ${err?.message || ''}`);
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } =
    usePullToRefresh(fetchSiswaAndCatatan);

  useEffect(() => {
    if (!isInitialKelasLoading && selectedKelasObj) {
      fetchSiswaAndCatatan();
    }
  }, [isInitialKelasLoading, selectedKelasId, filterTahun, filterSemester]);

  const handleCatatanChange = (nipd: string, field: string, value: string) => {
    setCatatanData((prev) => ({
      ...prev,
      [nipd]: { ...prev[nipd], [field]: value },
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
    setAiGeneratingNipd(siswa.nipd);
    setAiProgressText(`Membaca rapor ${siswa.nama}...`);
    try {
      const { resultsMap, generatedCount } = await generateCatatanWaliWithAI({
        siswaList: [siswa],
        kelasNama: selectedKelasObj?.nama_kelas || siswa.kelas || '-',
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
    setIsGeneratingAll(true);
    setAiProgressText(`Menyiapkan data rapor untuk ${targetList.length} siswa...`);
    try {
      const { resultsMap, generatedCount, failedNipds } = await generateCatatanWaliWithAI({
        siswaList: targetList,
        kelasNama: selectedKelasObj?.nama_kelas || '-',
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

    const emptySiswa = dataSiswa.filter((s) => !String(catatanData[s.nipd]?.catatan || '').trim());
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
        {
          text: `Isi yang Kosong (${emptySiswa.length})`,
          onPress: () => runGenerateBatch(emptySiswa),
        },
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
          kenaikan_kelas: filterSemester === 'Genap' ? cData?.kenaikan_kelas || '' : null,
        };

        if (cData?.id) {
          return supabase.from('catatan_wali').update(payload).eq('id', cData.id);
        }
        if (payload.catatan || payload.kenaikan_kelas) {
          return supabase.from('catatan_wali').insert([payload]);
        }
        return { error: null };
      });

      const results = await Promise.all(promises);
      const firstError = results.find((r) => r?.error)?.error;
      if (firstError) throw firstError;

      setAiDraftNipds({});
      await fetchSiswaAndCatatan();
      Alert.alert('Berhasil', 'Semua catatan wali kelas berhasil disimpan!');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Gagal menyimpan catatan wali kelas.');
    } finally {
      setIsSaving(false);
    }
  };

  const isAnyAiBusy = isGeneratingAll || Boolean(aiGeneratingNipd);
  const draftCount = Object.keys(aiDraftNipds).length;
  const showSkeleton = isInitialKelasLoading || isLoading;

  const summary = useMemo(() => {
    const total = dataSiswa.length;
    const terisi = dataSiswa.filter((s) =>
      Boolean(String(catatanData[s.nipd]?.catatan || '').trim())
    ).length;
    return { total, terisi, kosong: total - terisi };
  }, [dataSiswa, catatanData]);

  const filteredSiswa = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataSiswa;
    return dataSiswa.filter(
      (s) =>
        String(s.nama || '').toLowerCase().includes(q) ||
        String(s.nipd || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q)
    );
  }, [dataSiswa, searchQuery]);

  const renderListHeader = () => (
    <View style={styles.topStack}>
      {/* KPI Seragam Putih */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>CATATAN TERISI</Text>
          <Text style={[styles.kpiValue, { color: '#15803D' }]}>
            {showSkeleton ? '—' : `${summary.terisi}/${summary.total}`}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {selectedKelasObj ? `Kelas ${selectedKelasObj.nama_kelas}` : 'Pilih kelas wali'}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>
            {draftCount > 0 ? 'DRAFT AI' : 'BELUM TERISI'}
          </Text>
          <Text
            style={[
              styles.kpiValue,
              {
                color:
                  draftCount > 0
                    ? '#4338CA'
                    : summary.kosong > 0
                      ? '#B45309'
                      : '#15803D',
              },
            ]}
          >
            {showSkeleton ? '—' : draftCount > 0 ? draftCount : summary.kosong}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {draftCount > 0 ? 'Perlu disimpan' : `${filterSemester} ${filterTahun}`}
          </Text>
        </View>
      </View>

      {/* FILTER CARD */}
      <View style={styles.filterCard}>
        <View style={styles.twoColRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>TAHUN PELAJARAN</Text>
            <View style={styles.pickerWrapper}>
              <Picker
                enabled={!isAnyAiBusy && !isSaving}
                selectedValue={filterTahun}
                onValueChange={(v) => setFilterTahun(String(v))}
              >
                {tahunOptions.map((tp) => (
                  <Picker.Item key={tp} label={tp} value={tp} />
                ))}
              </Picker>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>SEMESTER</Text>
            <View style={styles.pickerWrapper}>
              <Picker
                enabled={!isAnyAiBusy && !isSaving}
                selectedValue={filterSemester}
                onValueChange={(v) => setFilterSemester(String(v))}
              >
                <Picker.Item label="Ganjil" value="Ganjil" />
                <Picker.Item label="Genap" value="Genap" />
              </Picker>
            </View>
          </View>
        </View>

        <View>
          <Text style={styles.fieldLabel}>KELAS WALI</Text>
          <View style={styles.pickerWrapper}>
            <Picker
              enabled={!isInitialKelasLoading && !isAnyAiBusy && !isSaving}
              selectedValue={selectedKelasId}
              onValueChange={(v) => setSelectedKelasId(String(v))}
            >
              <Picker.Item label="-- Pilih Kelas --" value="" />
              {dataKelas.map((k) => (
                <Picker.Item key={k.id} label={`Kelas ${k.nama_kelas}`} value={String(k.id)} />
              ))}
            </Picker>
          </View>
        </View>

        <View style={styles.searchWrap}>
          <Search size={16} color="#64748B" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama siswa atau NIPD..."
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
      </View>

      {/* AI BATCH ACTION */}
      {!showSkeleton && dataSiswa.length > 0 && (
        <View style={styles.aiActionBox}>
          <View style={{ flex: 1 }}>
            <Text style={styles.aiActionTitle}>Generate Otomatis dari Rapor</Text>
            <Text style={styles.aiActionSub}>
              AI membaca nilai, capaian TP, kokurikuler, ekskul, &amp; kehadiran ({dataSiswa.length}{' '}
              siswa).
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.btnGenerateAll, (isAnyAiBusy || isSaving) && styles.btnDisabled]}
            onPress={handleGenerateAllAI}
            disabled={isAnyAiBusy || isSaving}
            activeOpacity={0.85}
          >
            {isGeneratingAll ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Sparkles color="#FFFFFF" size={15} />
            )}
            <Text style={styles.btnGenerateAllText}>
              {isGeneratingAll ? 'Proses...' : 'AI Semua'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {isAnyAiBusy && aiProgressText ? (
        <View style={styles.progressBanner}>
          <ActivityIndicator size="small" color="#4338CA" />
          <Text style={styles.progressText}>{aiProgressText}</Text>
        </View>
      ) : null}

      {!isAnyAiBusy && draftCount > 0 ? (
        <View style={styles.draftBanner}>
          <Text style={styles.draftBannerText}>
            {draftCount} draft catatan AI belum disimpan. Tinjau/edit bila perlu lalu tekan
            &ldquo;Simpan Semua Catatan&rdquo;.
          </Text>
        </View>
      ) : null}

      {showSkeleton && (
        <View style={styles.skeletonStack}>
          {[1, 2, 3].map((idx) => (
            <Animated.View
              key={idx}
              style={[styles.skeletonCard, { opacity: skeletonAnim }]}
            />
          ))}
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* Fixed Solid #1E257F Header dengan Safe Area Dinamis (Standar 4B Mobile) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.headerBtn}
          hitSlop={8}
          activeOpacity={0.75}
          accessibilityLabel="Kembali"
        >
          <ChevronLeft color="#FFFFFF" size={24} />
        </TouchableOpacity>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Catatan Wali Kelas
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Kelola catatan rapor atau susun otomatis dengan AI
          </Text>
        </View>

        <TouchableOpacity
          onPress={fetchSiswaAndCatatan}
          disabled={!selectedKelasObj || showSkeleton || isAnyAiBusy}
          style={[
            styles.headerBtn,
            (!selectedKelasObj || showSkeleton || isAnyAiBusy) && { opacity: 0.5 },
          ]}
          activeOpacity={0.75}
          accessibilityLabel="Muat ulang catatan wali"
        >
          <RefreshCw color="#FFFFFF" size={18} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={showSkeleton ? [] : filteredSiswa}
        keyExtractor={(item) => String(item.id)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          {
            paddingBottom:
              (dataSiswa.length > 0 && !isKeyboardVisible ? 96 : 24) +
              bottomSafe +
              keyboardHeight,
          },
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
          !showSkeleton ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>
                {selectedKelasObj ? 'Tidak Ada Siswa' : 'Pilih Kelas Wali'}
              </Text>
              <Text style={styles.emptyText}>
                {selectedKelasObj
                  ? 'Belum ada data siswa yang cocok dengan filter atau pencarian.'
                  : 'Pilih kelas wali pada filter di atas untuk menampilkan daftar siswa.'}
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item: siswa, index: idx }) => {
          const cData = catatanData[siswa.nipd] || {};
          const isRowGenerating = aiGeneratingNipd === siswa.nipd;
          const isDraftAi = Boolean(aiDraftNipds[siswa.nipd]);
          return (
            <View style={styles.studentCard}>
              <View style={styles.studentHeader}>
                <View style={styles.numberBadge}>
                  <Text style={styles.numberText}>{idx + 1}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.studentName}>{siswa.nama}</Text>
                  <Text style={styles.studentSub}>
                    {siswa.nipd || '-'} / {siswa.nisn || '-'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[
                    styles.btnGenerateSingle,
                    (isAnyAiBusy || isSaving) && styles.btnDisabled,
                  ]}
                  onPress={() => handleGenerateSingleAI(siswa)}
                  disabled={isAnyAiBusy || isSaving}
                  activeOpacity={0.8}
                >
                  {isRowGenerating ? (
                    <ActivityIndicator size="small" color="#4338CA" />
                  ) : (
                    <Sparkles size={13} color="#4338CA" />
                  )}
                  <Text style={styles.btnGenerateSingleText}>
                    {isRowGenerating ? 'Menyusun...' : 'Generate AI'}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.inputSection}>
                <View style={styles.inputHeaderRow}>
                  <Text style={styles.inputLabel}>CATATAN WALI KELAS</Text>
                  {isDraftAi && (
                    <View style={styles.draftPill}>
                      <Sparkles size={10} color="#4338CA" />
                      <Text style={styles.draftPillText}>Draft AI</Text>
                    </View>
                  )}
                </View>
                <TextInput
                  style={[styles.textArea, isDraftAi && styles.textAreaDraft]}
                  multiline
                  numberOfLines={4}
                  placeholder="Tulis pesan motivasi, pencapaian akademik, atau tekan Generate AI..."
                  placeholderTextColor="#94A3B8"
                  value={cData.catatan || ''}
                  onChangeText={(t) => handleCatatanChange(siswa.nipd, 'catatan', t)}
                  textAlignVertical="top"
                />

                {filterSemester === 'Genap' && (
                  <View style={{ marginTop: 12 }}>
                    <Text style={styles.inputLabel}>STATUS KENAIKAN KELAS</Text>
                    <View style={[styles.pickerWrapper, { marginTop: 4 }]}>
                      <Picker
                        selectedValue={cData.kenaikan_kelas || ''}
                        onValueChange={(v) =>
                          handleCatatanChange(siswa.nipd, 'kenaikan_kelas', String(v))
                        }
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
        }}
      />

      {/* Floating Save Button (disembunyikan saat keyboard muncul agar tidak menutupi input) */}
      {dataSiswa.length > 0 && !isKeyboardVisible && (
        <View style={[styles.floatingAction, { bottom: bottomSafe + 12 }]}>
          <TouchableOpacity
            style={[styles.btnSaveFull, (isSaving || isAnyAiBusy) && styles.btnDisabled]}
            onPress={handleSaveAll}
            disabled={isSaving || isAnyAiBusy}
            activeOpacity={0.85}
          >
            {isSaving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Save color="#FFFFFF" size={18} />
                <Text style={styles.btnSaveFullText}>Simpan Semua Catatan</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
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

  listContent: { padding: GOLDEN.space.md, gap: 12 },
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
  kpiLabel: {
    fontSize: GOLDEN.text.xs,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  kpiValue: {
    fontSize: GOLDEN.text.md,
    fontWeight: '800',
    color: '#1A1818',
    marginTop: 4,
    fontVariant: ['tabular-nums'],
  },
  kpiSub: { fontSize: 11.5, color: '#64748B', marginTop: 2 },

  filterCard: {
    backgroundColor: '#FFFFFF',
    padding: GOLDEN.space.md,
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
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
  pickerWrapper: {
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

  aiActionBox: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: GOLDEN.radius.lg,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  aiActionTitle: { fontSize: 13, fontWeight: '700', color: '#1E257F' },
  aiActionSub: { fontSize: 11.5, color: '#4338CA', marginTop: 2, lineHeight: 16 },
  btnGenerateAll: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: GOLDEN.radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  btnGenerateAllText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },

  progressBanner: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: GOLDEN.radius.md,
    padding: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressText: { flex: 1, fontSize: 12, color: '#3730A3', fontWeight: '600' },

  draftBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: GOLDEN.radius.md,
    padding: 11,
  },
  draftBannerText: { fontSize: 12, color: '#92400E', lineHeight: 17 },

  skeletonStack: { gap: 10 },
  skeletonCard: {
    height: 150,
    borderRadius: GOLDEN.radius.lg,
    backgroundColor: '#E2E8F0',
  },

  emptyBox: {
    backgroundColor: '#FFFFFF',
    padding: 28,
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1E293B' },
  emptyText: { color: '#64748B', fontSize: 12.5, textAlign: 'center', marginTop: 4 },

  studentCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  studentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  numberBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#ECEEFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  numberText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E257F',
    fontVariant: ['tabular-nums'],
  },
  studentName: { fontSize: 14.5, fontWeight: '700', color: '#0F172A' },
  studentSub: { fontSize: 11.5, color: '#64748B', marginTop: 1 },

  btnGenerateSingle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: GOLDEN.radius.md,
  },
  btnGenerateSingleText: { fontSize: 11, fontWeight: '700', color: '#4338CA' },

  inputSection: { padding: 14 },
  inputHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  inputLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.4,
  },
  draftPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: GOLDEN.radius.pill,
  },
  draftPillText: { fontSize: 10, fontWeight: '700', color: '#4338CA' },
  textArea: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    padding: 12,
    fontSize: 13.5,
    color: '#0F172A',
    minHeight: 96,
    lineHeight: 20,
  },
  textAreaDraft: { borderColor: '#A5B4FC', backgroundColor: '#F5F7FF' },

  floatingAction: { position: 'absolute', left: GOLDEN.space.md, right: GOLDEN.space.md },
  btnSaveFull: {
    backgroundColor: '#1E257F',
    minHeight: 48,
    paddingVertical: 13,
    borderRadius: GOLDEN.radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  btnSaveFullText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
  btnDisabled: { opacity: 0.55 },
});
