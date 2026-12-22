import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Switch,
  DeviceEventEmitter,
  ToastAndroid,
  RefreshControl,
  StatusBar,
  Animated,
  useWindowDimensions,
  Keyboard,
} from 'react-native';
import { supabase } from '../../services/supabaseClient';
import {
  Target,
  Plus,
  Edit3,
  ChevronLeft,
  Trash2,
  X,
  Search,
  RotateCcw,
  BookOpen,
  Save,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { Picker } from '@react-native-picker/picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getOperationalDate } from '../utils/dateUtils';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

const TINGKAT_LIST = ['7', '8', '9'] as const;
const SEMESTER_LIST = ['Ganjil', 'Genap'] as const;

const normalizeTingkat = (val: any) => {
  const s = String(val || '').trim().toUpperCase();
  if (s === '7' || s === 'VII') return '7';
  if (s === '8' || s === 'VIII') return '8';
  if (s === '9' || s === 'IX') return '9';
  return s;
};

const normalizeSemester = (val: any) => {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'ganjil') return 'Ganjil';
  if (s === 'genap') return 'Genap';
  return val ? String(val).trim() : '';
};

function getCurrentAcademicPeriod() {
  const now = getOperationalDate();
  const year = now.getFullYear();
  const month = now.getMonth();
  const startYear = month >= 6 ? year : year - 1;
  return {
    startYear,
    tahunPelajaran: `${startYear}/${startYear + 1}`,
    semester: month >= 6 ? 'Ganjil' : 'Genap',
  };
}

function buildDynamicTahunOptions(activeStartYear: number, dbYears: string[] = []): string[] {
  const yearSet = new Set<string>();
  for (let y = activeStartYear + 1; y >= activeStartYear - 3; y -= 1) {
    yearSet.add(`${y}/${y + 1}`);
  }
  dbYears.forEach((raw) => {
    const clean = String(raw || '').trim();
    if (/^\d{4}\/\d{4}$/.test(clean)) yearSet.add(clean);
  });
  return Array.from(yearSet).sort((a, b) => b.localeCompare(a));
}

export default function TujuanPembelajaranScreen() {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { keyboardHeight, isKeyboardVisible } = useKeyboardInset();
  const sheetScrollRef = useRef<ScrollView>(null);
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;
  const fetchSeqRef = useRef(0);

  // Golden Ratio: ruang napas input di atas keyboard = space.md (16) s/d space.lg (26)
  const KEYBOARD_BREATHING = 16;
  const sheetMaxHeight = Math.max(
    260,
    windowHeight - keyboardHeight - (isKeyboardVisible ? insets.top : Math.round(windowHeight * 0.1))
  );
  const activePeriod = useMemo(() => getCurrentAcademicPeriod(), []);

  const [dataTP, setDataTP] = useState<any[]>([]);
  const [dataMapel, setDataMapel] = useState<any[]>([]);
  const [dbTahunList, setDbTahunList] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyRowId, setBusyRowId] = useState<number | null>(null);

  // Filter dinamis mengikuti waktu saat ini
  const [filterMapel, setFilterMapel] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterSemester, setFilterSemester] = useState(activePeriod.semester);
  const [filterTahun, setFilterTahun] = useState(activePeriod.tahunPelajaran);
  const [searchQuery, setSearchQuery] = useState('');

  // Bottom Sheet Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingData, setEditingData] = useState<any>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formValues, setFormValues] = useState({
    id_mapel: '',
    id_kelas: '',
    semester: activePeriod.semester,
    tahun_pelajaran: activePeriod.tahunPelajaran,
    tujuan_pembelajaran: '',
  });

  const tahunOptions = useMemo(
    () => buildDynamicTahunOptions(activePeriod.startYear, dbTahunList),
    [activePeriod.startYear, dbTahunList]
  );

  const isAllFilterReady = Boolean(filterMapel && filterKelas && filterSemester && filterTahun);

  const selectedMapelName = useMemo(
    () => dataMapel.find((m) => String(m.id) === String(filterMapel))?.nama_mapel || '',
    [dataMapel, filterMapel]
  );

  const filteredTP = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataTP;
    return dataTP.filter((item) =>
      String(item.tujuan_pembelajaran || '').toLowerCase().includes(q)
    );
  }, [dataTP, searchQuery]);

  const aktifCount = useMemo(
    () => dataTP.filter((item) => Boolean(item.status)).length,
    [dataTP]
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

  const fetchReferenceData = async () => {
    try {
      const [mapelRes, tahunRes] = await Promise.all([
        supabase.from('data_mapel').select('id, nama_mapel').order('urutan', { ascending: true }),
        supabase
          .from('tujuan_pembelajaran')
          .select('tahun_pelajaran')
          .order('tahun_pelajaran', { ascending: false }),
      ]);

      if (mapelRes.error) throw mapelRes.error;
      const list = mapelRes.data || [];
      setDataMapel(list);
      if (list.length > 0 && !filterMapel) {
        setFilterMapel(String(list[0].id));
      }

      if (!tahunRes.error && Array.isArray(tahunRes.data)) {
        const distinct = [
          ...new Set(tahunRes.data.map((r: any) => String(r.tahun_pelajaran || '')).filter(Boolean)),
        ];
        setDbTahunList(distinct);
      }
    } catch (e) {
      console.error('Gagal memuat referensi TP:', e);
      Alert.alert('Gagal', 'Gagal memuat referensi mata pelajaran.');
    }
  };

  useEffect(() => {
    fetchReferenceData();
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchReferenceData();
    });
    return () => listener.remove();
  }, []);

  const fetchTP = async (isPull = false) => {
    if (!isAllFilterReady) {
      fetchSeqRef.current += 1;
      setDataTP([]);
      return;
    }

    const seq = ++fetchSeqRef.current;
    if (isPull) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const kelasValues =
        filterKelas === '7'
          ? ['7', 'VII']
          : filterKelas === '8'
            ? ['8', 'VIII']
            : filterKelas === '9'
              ? ['9', 'IX']
              : [filterKelas];

      const { data, error } = await supabase
        .from('tujuan_pembelajaran')
        .select('*')
        .eq('id_mapel', Number(filterMapel))
        .in('id_kelas', kelasValues)
        .eq('semester', filterSemester)
        .eq('tahun_pelajaran', filterTahun)
        .order('created_at', { ascending: true });

      if (seq !== fetchSeqRef.current) return;
      if (error) throw error;
      setDataTP(data || []);
    } catch (e: any) {
      if (seq !== fetchSeqRef.current) return;
      Alert.alert('Gagal Memuat', e?.message || 'Gagal memuat data tujuan pembelajaran.');
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    if (!isAllFilterReady) {
      setDataTP([]);
      return;
    }
    fetchTP(false);
  }, [filterMapel, filterKelas, filterSemester, filterTahun]);

  const handleToggleStatus = async (item: any) => {
    setBusyRowId(item.id);
    try {
      const newStatus = !item.status;
      const { error } = await supabase
        .from('tujuan_pembelajaran')
        .update({ status: newStatus })
        .eq('id', item.id);
      if (error) throw error;
      setDataTP((prev) => prev.map((tp) => (tp.id === item.id ? { ...tp, status: newStatus } : tp)));
    } catch (e: any) {
      Alert.alert('Gagal', e?.message || 'Gagal mengubah status.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDelete = (item: any) => {
    Alert.alert('Hapus Tujuan Pembelajaran?', 'Data tujuan pembelajaran ini akan dihapus permanen.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          setBusyRowId(item.id);
          try {
            const { error } = await supabase
              .from('tujuan_pembelajaran')
              .delete()
              .eq('id', item.id);
            if (error) throw error;
            setDataTP((prev) => prev.filter((tp) => tp.id !== item.id));
          } catch (e: any) {
            Alert.alert('Gagal Menghapus', e?.message || 'Tidak dapat menghapus data.');
          } finally {
            setBusyRowId(null);
          }
        },
      },
    ]);
  };

  const openAddModal = () => {
    setEditingData(null);
    setFormValues({
      id_mapel: filterMapel || (dataMapel.length === 1 ? String(dataMapel[0].id) : ''),
      id_kelas: filterKelas || '',
      semester: filterSemester || activePeriod.semester,
      tahun_pelajaran: filterTahun || activePeriod.tahunPelajaran,
      tujuan_pembelajaran: '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (item: any) => {
    setEditingData(item);
    setFormValues({
      id_mapel: String(item.id_mapel || filterMapel || ''),
      id_kelas: normalizeTingkat(item.id_kelas) || filterKelas,
      semester: normalizeSemester(item.semester) || filterSemester,
      tahun_pelajaran: item.tahun_pelajaran || filterTahun,
      tujuan_pembelajaran: item.tujuan_pembelajaran || '',
    });
    setIsModalOpen(true);
  };

  const saveTP = async () => {
    if (!formValues.id_mapel) return Alert.alert('Peringatan', 'Mata pelajaran wajib dipilih.');
    if (!formValues.id_kelas) return Alert.alert('Peringatan', 'Tingkat kelas wajib dipilih.');
    if (!formValues.semester) return Alert.alert('Peringatan', 'Semester wajib dipilih.');
    if (!formValues.tahun_pelajaran)
      return Alert.alert('Peringatan', 'Tahun pelajaran wajib dipilih.');
    if (!formValues.tujuan_pembelajaran.trim())
      return Alert.alert('Peringatan', 'Deskripsi tujuan pembelajaran tidak boleh kosong.');

    setIsSaving(true);
    try {
      const payload: any = {
        id_mapel: Number(formValues.id_mapel),
        id_kelas: formValues.id_kelas,
        semester: formValues.semester,
        tahun_pelajaran: formValues.tahun_pelajaran,
        tujuan_pembelajaran: formValues.tujuan_pembelajaran.trim(),
      };

      if (editingData) {
        const { error } = await supabase
          .from('tujuan_pembelajaran')
          .update(payload)
          .eq('id', editingData.id);
        if (error) throw error;
      } else {
        payload.status = true;
        const { error } = await supabase.from('tujuan_pembelajaran').insert([payload]);
        if (error) throw error;
      }

      const targetMatchesFilter =
        String(formValues.id_mapel) === String(filterMapel) &&
        String(formValues.id_kelas) === String(filterKelas) &&
        String(formValues.semester) === String(filterSemester) &&
        String(formValues.tahun_pelajaran) === String(filterTahun);

      const movedTarget = Boolean(editingData) && !targetMatchesFilter;
      const savedMapelName =
        dataMapel.find((m) => String(m.id) === String(formValues.id_mapel))?.nama_mapel || '';

      setIsModalOpen(false);
      if (!editingData && !targetMatchesFilter) {
        setFilterMapel(String(formValues.id_mapel));
        setFilterKelas(formValues.id_kelas);
        setFilterSemester(formValues.semester);
        setFilterTahun(formValues.tahun_pelajaran);
      } else if (isAllFilterReady) {
        await fetchTP(true);
      }
      Alert.alert(
        'Berhasil',
        movedTarget
          ? `TP diperbarui dan dipindahkan ke ${savedMapelName ? `${savedMapelName} • ` : ''}Tingkat ${formValues.id_kelas} • Semester ${formValues.semester} (${formValues.tahun_pelajaran}).`
          : 'Tujuan pembelajaran berhasil disimpan.'
      );
    } catch (e: any) {
      Alert.alert('Gagal Menyimpan', e?.message || 'Terjadi kesalahan saat menyimpan data.');
    } finally {
      setIsSaving(false);
    }
  };

  const isMovedInEdit =
    Boolean(editingData) &&
    (String(formValues.id_mapel) !== String(filterMapel) ||
      String(formValues.id_kelas) !== String(filterKelas) ||
      String(formValues.semester) !== String(filterSemester) ||
      String(formValues.tahun_pelajaran) !== String(filterTahun));

  const formMapelName = useMemo(
    () => dataMapel.find((m) => String(m.id) === String(formValues.id_mapel))?.nama_mapel || '',
    [dataMapel, formValues.id_mapel]
  );

  const renderHeaderSection = () => (
    <View style={styles.topStack}>
      {/* KPI Seragam Putih */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>TOTAL TP</Text>
          <Text style={styles.kpiValue}>{isAllFilterReady ? dataTP.length : '—'}</Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {filterKelas ? `Tingkat ${filterKelas}` : 'Pilih tingkat'}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>AKTIF E-RAPOR</Text>
          <Text style={[styles.kpiValue, { color: '#047857' }]}>
            {isAllFilterReady ? aktifCount : '—'}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {filterSemester} • {filterTahun}
          </Text>
        </View>
      </View>

      {/* Kartu Filter */}
      <View style={styles.filterCard}>
        <View style={styles.filterHeaderRow}>
          <Text style={styles.sectionTitle}>Filter Tujuan Pembelajaran</Text>
          {(filterSemester !== activePeriod.semester ||
            filterTahun !== activePeriod.tahunPelajaran) && (
            <TouchableOpacity
              style={styles.resetPeriodChip}
              onPress={() => {
                setFilterSemester(activePeriod.semester);
                setFilterTahun(activePeriod.tahunPelajaran);
              }}
              activeOpacity={0.8}
            >
              <RotateCcw size={12} color="#1E257F" />
              <Text style={styles.resetPeriodText}>Periode Berjalan</Text>
            </TouchableOpacity>
          )}
        </View>

        <Text style={styles.fieldLabel}>Mata Pelajaran</Text>
        <View style={styles.pickerWrap}>
          <Picker selectedValue={filterMapel} onValueChange={(v) => setFilterMapel(String(v))}>
            <Picker.Item label="-- Pilih Mata Pelajaran --" value="" />
            {dataMapel.map((m) => (
              <Picker.Item key={m.id} label={m.nama_mapel} value={String(m.id)} />
            ))}
          </Picker>
        </View>

        <Text style={styles.fieldLabel}>Tingkat Kelas</Text>
        <View style={styles.chipRow}>
          {TINGKAT_LIST.map((t) => {
            const active = filterKelas === t;
            return (
              <TouchableOpacity
                key={t}
                style={[styles.chipBtn, active && styles.chipBtnActive]}
                onPress={() => setFilterKelas(t)}
                activeOpacity={0.8}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>Tingkat {t}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.fieldLabel}>Semester</Text>
        <View style={styles.chipRow}>
          {SEMESTER_LIST.map((sem) => {
            const active = filterSemester === sem;
            return (
              <TouchableOpacity
                key={sem}
                style={[styles.chipBtn, active && styles.chipBtnActive]}
                onPress={() => setFilterSemester(sem)}
                activeOpacity={0.8}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {sem}
                  {sem === activePeriod.semester ? ' • Aktif' : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.fieldLabel}>Tahun Pelajaran (Dinamis)</Text>
        <View style={styles.pickerWrap}>
          <Picker selectedValue={filterTahun} onValueChange={(v) => setFilterTahun(String(v))}>
            {tahunOptions.map((tp) => (
              <Picker.Item
                key={tp}
                label={tp === activePeriod.tahunPelajaran ? `${tp} (Berjalan)` : tp}
                value={tp}
              />
            ))}
          </Picker>
        </View>

        {isAllFilterReady && dataTP.length > 0 && (
          <View style={styles.searchWrap}>
            <Search size={16} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="Cari deskripsi tujuan pembelajaran..."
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
        )}
      </View>

      {isLoading && (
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
          <ChevronLeft size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Tujuan Pembelajaran
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Berjalan: Semester {activePeriod.semester} • {activePeriod.tahunPelajaran}
          </Text>
        </View>

        <TouchableOpacity
          onPress={openAddModal}
          style={styles.headerBtn}
          activeOpacity={0.8}
          accessibilityLabel="Tambah tujuan pembelajaran"
        >
          <Plus size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <FlatList
        data={isLoading ? [] : filteredTP}
        keyExtractor={(item) => String(item.id)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 28 + keyboardHeight },
        ]}
        ListHeaderComponent={renderHeaderSection()}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => fetchTP(true)}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        ListEmptyComponent={
          !isLoading ? (
            <View style={styles.emptyCard}>
              {!isAllFilterReady ? (
                <>
                  <BookOpen size={36} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>Pilih Mata Pelajaran &amp; Tingkat</Text>
                  <Text style={styles.emptySub}>
                    Ketuk Tingkat 7, 8, atau 9 di atas untuk memuat daftar TP Semester{' '}
                    {filterSemester} ({filterTahun}).
                  </Text>
                </>
              ) : (
                <>
                  <Target size={36} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>
                    {dataTP.length === 0
                      ? 'Belum Ada Tujuan Pembelajaran'
                      : 'Tidak Ada TP yang Cocok'}
                  </Text>
                  <Text style={styles.emptySub}>
                    {dataTP.length === 0
                      ? `Belum ada TP untuk ${selectedMapelName || 'mapel ini'} Tingkat ${filterKelas} (${filterSemester} ${filterTahun}).`
                      : 'Coba ubah kata kunci pencarian Anda.'}
                  </Text>
                  {dataTP.length === 0 && (
                    <TouchableOpacity
                      style={styles.emptyCtaBtn}
                      onPress={openAddModal}
                      activeOpacity={0.85}
                    >
                      <Plus size={15} color="#FFFFFF" />
                      <Text style={styles.emptyCtaText}>Tambah TP Pertama</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            </View>
          ) : null
        }
        renderItem={({ item, index }) => {
          const isBusy = busyRowId === item.id;
          return (
            <View style={styles.tpCard}>
              <View style={styles.tpHeaderRow}>
                <View style={styles.tpIndexBadge}>
                  <Text style={styles.tpIndexText}>TP {index + 1}</Text>
                </View>

                <View style={styles.tpStatusGroup}>
                  <View
                    style={[
                      styles.statusPill,
                      item.status ? styles.statusPillActive : styles.statusPillInactive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        { color: item.status ? '#047857' : '#64748B' },
                      ]}
                    >
                      {item.status ? 'Aktif' : 'Nonaktif'}
                    </Text>
                  </View>
                  <Switch
                    value={Boolean(item.status)}
                    disabled={isBusy}
                    onValueChange={() => handleToggleStatus(item)}
                    trackColor={{ false: '#CBD5E1', true: '#1E257F' }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </View>

              <Text style={styles.tpBodyText}>{item.tujuan_pembelajaran}</Text>

              <View style={styles.tpFooterRow}>
                <TouchableOpacity
                  style={styles.btnEdit}
                  disabled={isBusy}
                  onPress={() => openEditModal(item)}
                  activeOpacity={0.8}
                >
                  <Edit3 size={15} color="#1E257F" />
                  <Text style={styles.btnEditText}>Edit</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.btnDelete}
                  disabled={isBusy}
                  onPress={() => handleDelete(item)}
                  activeOpacity={0.8}
                  accessibilityLabel={`Hapus TP ${index + 1}`}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color="#B91C1C" />
                  ) : (
                    <Trash2 size={16} color="#B91C1C" />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />

      {/* Bottom Sheet Modal Tambah / Edit TP (Standar 4H Mobile) */}
      <Modal
        visible={isModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !isSaving && setIsModalOpen(false)}
      >
        <View style={[styles.sheetBackdrop, { paddingBottom: keyboardHeight }]}>
          <View style={[styles.sheetCard, { maxHeight: sheetMaxHeight }]}>
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>
                  {editingData ? 'Edit Tujuan Pembelajaran' : 'Tambah Tujuan Pembelajaran'}
                </Text>
                <Text style={styles.sheetSubtitle} numberOfLines={1}>
                  {formMapelName || 'Pilih mata pelajaran & target TP'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => !isSaving && setIsModalOpen(false)}
                disabled={isSaving}
                style={styles.sheetCloseBtn}
                hitSlop={8}
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={sheetScrollRef}
              style={styles.sheetBody}
              contentContainerStyle={{ gap: 14, paddingBottom: KEYBOARD_BREATHING + 10 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <View>
                <Text style={styles.fieldLabel}>Mata Pelajaran *</Text>
                <View style={styles.pickerWrap}>
                  <Picker
                    enabled={!isSaving}
                    selectedValue={formValues.id_mapel}
                    onValueChange={(v) =>
                      setFormValues((prev) => ({ ...prev, id_mapel: String(v) }))
                    }
                  >
                    <Picker.Item label="-- Pilih Mata Pelajaran --" value="" />
                    {dataMapel.map((m) => (
                      <Picker.Item key={m.id} label={m.nama_mapel} value={String(m.id)} />
                    ))}
                  </Picker>
                </View>
              </View>

              <View>
                <Text style={styles.fieldLabel}>Tingkat Kelas *</Text>
                <View style={styles.chipRow}>
                  {TINGKAT_LIST.map((t) => {
                    const active = formValues.id_kelas === t;
                    return (
                      <TouchableOpacity
                        key={t}
                        disabled={isSaving}
                        style={[styles.chipBtn, active && styles.chipBtnActive]}
                        onPress={() => setFormValues((prev) => ({ ...prev, id_kelas: t }))}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          Tingkat {t}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View>
                <Text style={styles.fieldLabel}>Semester *</Text>
                <View style={styles.chipRow}>
                  {SEMESTER_LIST.map((sem) => {
                    const active = formValues.semester === sem;
                    return (
                      <TouchableOpacity
                        key={sem}
                        disabled={isSaving}
                        style={[styles.chipBtn, active && styles.chipBtnActive]}
                        onPress={() => setFormValues((prev) => ({ ...prev, semester: sem }))}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {sem}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View>
                <Text style={styles.fieldLabel}>Tahun Pelajaran *</Text>
                <View style={styles.pickerWrap}>
                  <Picker
                    enabled={!isSaving}
                    selectedValue={formValues.tahun_pelajaran}
                    onValueChange={(v) =>
                      setFormValues((prev) => ({ ...prev, tahun_pelajaran: String(v) }))
                    }
                  >
                    {tahunOptions.map((tp) => (
                      <Picker.Item key={tp} label={tp} value={tp} />
                    ))}
                  </Picker>
                </View>
              </View>

              {isMovedInEdit && (
                <View style={styles.moveNoticeBox}>
                  <Text style={styles.moveNoticeText}>
                    Data TP akan dipindahkan ke{' '}
                    {formMapelName ? `${formMapelName} • ` : ''}Tingkat {formValues.id_kelas} •
                    Semester {formValues.semester} ({formValues.tahun_pelajaran}) setelah disimpan.
                  </Text>
                </View>
              )}

              <View>
                <Text style={styles.fieldLabel}>Deskripsi Tujuan Pembelajaran *</Text>
                <TextInput
                  style={styles.textArea}
                  value={formValues.tujuan_pembelajaran}
                  editable={!isSaving}
                  onChangeText={(t) =>
                    setFormValues((prev) => ({ ...prev, tujuan_pembelajaran: t }))
                  }
                  placeholder="Contoh: Peserta didik mampu memahami dan menerapkan..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  numberOfLines={4}
                  onFocus={() => setTimeout(() => sheetScrollRef.current?.scrollToEnd({ animated: true }), 120)}
                />
              </View>
            </ScrollView>

            <View
              style={[
                styles.sheetFooter,
                { paddingBottom: isKeyboardVisible ? KEYBOARD_BREATHING : Math.max(insets.bottom, 16) },
              ]}
            >
              <TouchableOpacity
                style={styles.sheetCancelBtn}
                onPress={() => {
                  Keyboard.dismiss();
                  setIsModalOpen(false);
                }}
                disabled={isSaving}
              >
                <Text style={styles.sheetCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sheetPrimaryBtn, isSaving && { opacity: 0.65 }]}
                onPress={saveTP}
                disabled={isSaving}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Save size={16} color="#FFFFFF" />
                )}
                <Text style={styles.sheetPrimaryText}>
                  {isSaving ? 'Menyimpan...' : editingData ? 'Simpan Perubahan' : 'Simpan TP'}
                </Text>
              </TouchableOpacity>
            </View>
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
  topStack: { gap: 14, marginBottom: 4 },

  kpiRow: { flexDirection: 'row', gap: GOLDEN.space.sm },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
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
  },
  kpiSub: { fontSize: 12, color: '#64748B', marginTop: 2 },

  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 10,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#1A1818' },
  resetPeriodChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: GOLDEN.radius.pill,
    backgroundColor: '#ECEEFF',
  },
  resetPeriodText: { fontSize: 11, fontWeight: '700', color: '#1E257F' },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#475569', marginTop: 2 },
  pickerWrap: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    overflow: 'hidden',
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  chipBtn: {
    flex: 1,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  chipBtnActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  chipTextActive: { color: '#FFFFFF' },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 4,
  },
  searchInput: { flex: 1, fontSize: GOLDEN.text.sm, color: '#1A1818', paddingVertical: 8 },

  skeletonStack: { gap: 12 },
  skeletonCard: { height: 116, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },

  tpCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 12,
  },
  tpHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tpIndexBadge: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: GOLDEN.radius.pill,
  },
  tpIndexText: { fontSize: 11, fontWeight: '700', color: '#1E257F' },
  tpStatusGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: GOLDEN.radius.pill,
    borderWidth: 1,
  },
  statusPillActive: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  statusPillInactive: { backgroundColor: '#F1F5F9', borderColor: '#E2E8F0' },
  statusPillText: { fontSize: 11, fontWeight: '700' },

  tpBodyText: { fontSize: 15, color: '#1A1818', lineHeight: 23 },
  tpFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  btnEdit: {
    minHeight: GOLDEN.space.xl,
    paddingHorizontal: 14,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  btnEditText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#1E257F' },
  btnDelete: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },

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
  emptyCtaBtn: {
    marginTop: 8,
    minHeight: GOLDEN.space.xl,
    paddingHorizontal: 16,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  emptyCtaText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#FFFFFF' },

  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: GOLDEN.radius.xl,
    borderTopRightRadius: GOLDEN.radius.xl,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8F9FA',
  },
  sheetTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1E257F' },
  sheetSubtitle: { fontSize: 12, color: '#64748B', marginTop: 2 },
  sheetCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: { paddingHorizontal: 20, paddingTop: 14 },
  moveNoticeBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  moveNoticeText: { fontSize: 12, color: '#92400E', fontWeight: '600', lineHeight: 17 },
  textArea: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: GOLDEN.radius.md,
    padding: 14,
    fontSize: GOLDEN.text.sm,
    color: '#1A1818',
    minHeight: 112,
    textAlignVertical: 'top',
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  sheetCancelBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCancelText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#475569' },
  sheetPrimaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sheetPrimaryText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#FFFFFF' },
});
