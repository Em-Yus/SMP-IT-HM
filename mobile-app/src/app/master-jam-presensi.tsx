import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
  DeviceEventEmitter,
  Switch,
  RefreshControl,
  Animated,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../services/supabaseClient';
import {
  Clock,
  Plus,
  X,
  Edit,
  Trash2,
  Save,
  ChevronLeft,
  CheckCircle,
  AlertCircle,
  CalendarDays,
  CalendarOff,
  Search,
  RotateCcw,
} from 'lucide-react-native';
import { router } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { getLocalDate } from '../utils/dateUtils';
import {
  HARI_KERJA_ORDER,
  DEFAULT_PENGATURAN_HARI_PRESENSI,
  normalizePengaturanHari,
  fetchPengaturanHariPresensi,
  expandTanggalRange,
  formatTanggalIndoLabel,
  isTableMissingError,
  PengaturanHariPresensi,
} from '../utils/presensiHariHelper';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

type MasterOpsiForm = {
  id?: number;
  tipe_hari: string;
  jam_masuk: string;
  jam_pulang: string;
  keterangan: string;
  is_active: boolean;
};

const DEFAULT_FORM: MasterOpsiForm = {
  tipe_hari: '',
  jam_masuk: '07:00',
  jam_pulang: '13:00',
  keterangan: '',
  is_active: false,
};

function parseIsoToDate(iso: string): Date {
  const parts = String(iso || '').slice(0, 10).split('-').map(Number);
  if (parts.length === 3 && !parts.some(Number.isNaN)) {
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }
  return new Date();
}

function formatDateObjToIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseTimeToDate(hhmm: string): Date {
  const d = new Date();
  const [h, m] = (hhmm || '10:40').split(':').map((v) => parseInt(v, 10));
  d.setHours(Number.isFinite(h) ? h : 10, Number.isFinite(m) ? m : 0, 0, 0);
  return d;
}

export default function MasterJamPresensiScreen() {
  const insets = useSafeAreaInsets();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;

  const [activeTab, setActiveTab] = useState<'jam' | 'hari'>('jam');
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [busyRowId, setBusyRowId] = useState<number | null>(null);

  // Pengaturan Hari Berangkat & Hari Libur
  const [pengaturanHari, setPengaturanHari] = useState<PengaturanHariPresensi>(
    DEFAULT_PENGATURAN_HARI_PRESENSI
  );
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(DEFAULT_PENGATURAN_HARI_PRESENSI)
  );
  const [hariTableMissing, setHariTableMissing] = useState(false);
  const [savingHari, setSavingHari] = useState(false);
  const [liburSearch, setLiburSearch] = useState('');

  // Bottom Sheet 1: Tambah/Edit Aturan Jam
  const [jamModalVisible, setJamModalVisible] = useState(false);
  const [isEditingJam, setIsEditingJam] = useState(false);
  const [formData, setFormData] = useState<MasterOpsiForm>(DEFAULT_FORM);
  const [savingJam, setSavingJam] = useState(false);

  // Bottom Sheet 2: Tambah Hari Libur (Tunggal / Rentang)
  const [liburModalVisible, setLiburModalVisible] = useState(false);
  const [liburStart, setLiburStart] = useState(getLocalDate());
  const [liburUseRange, setLiburUseRange] = useState(false);
  const [liburEnd, setLiburEnd] = useState(getLocalDate());
  const [liburKet, setLiburKet] = useState('');

  // Unified Picker State (time untuk jam masuk/pulang/khusus, date untuk libur)
  const [pickerState, setPickerState] = useState<{
    visible: boolean;
    mode: 'time' | 'date';
    target: 'jam_masuk' | 'jam_pulang' | 'libur_start' | 'libur_end' | `hari_${string}` | null;
    value: Date;
  }>({ visible: false, mode: 'time', target: null, value: new Date() });

  const isHariDirty = JSON.stringify(pengaturanHari) !== savedSnapshot;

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

  const loadAllData = async (isPull = false) => {
    if (isPull) setRefreshing(true);
    else setLoading(true);

    setTableMissing(false);
    setHariTableMissing(false);

    try {
      const [jamRes, hariRes] = await Promise.all([
        supabase.from('master_jam_presensi').select('*').order('id', { ascending: true }),
        fetchPengaturanHariPresensi(supabase),
      ]);

      if (jamRes.error) {
        if (isTableMissingError(jamRes.error)) {
          setTableMissing(true);
          setData([]);
        } else {
          throw jamRes.error;
        }
      } else {
        setData(jamRes.data || []);
      }

      setPengaturanHari(hariRes.data);
      setSavedSnapshot(JSON.stringify(hariRes.data));
      setHariTableMissing(Boolean(hariRes.tableMissing));
    } catch (err: any) {
      Alert.alert('Gagal Memuat', err?.message || 'Gagal mengambil data master jam & hari presensi.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAllData(false);
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => loadAllData(true));
    return () => listener.remove();
  }, []);

  const activePreset = useMemo(
    () => data.find((d) => d.is_active) || data[0] || null,
    [data]
  );

  const aktifHariCount = useMemo(
    () => HARI_KERJA_ORDER.filter((h) => pengaturanHari.jadwal_hari_kerja[h.key]?.aktif).length,
    [pengaturanHari.jadwal_hari_kerja]
  );

  const filteredHariLibur = useMemo(() => {
    const q = liburSearch.trim().toLowerCase();
    if (!q) return pengaturanHari.hari_libur;
    return pengaturanHari.hari_libur.filter(
      (item) =>
        item.tanggal.toLowerCase().includes(q) ||
        item.keterangan.toLowerCase().includes(q) ||
        formatTanggalIndoLabel(item.tanggal).toLowerCase().includes(q)
    );
  }, [pengaturanHari.hari_libur, liburSearch]);

  const previewRangeCount = useMemo(() => {
    const end = liburUseRange ? liburEnd : liburStart;
    return expandTanggalRange(liburStart, end).length;
  }, [liburStart, liburEnd, liburUseRange]);

  const openPicker = (
    target: 'jam_masuk' | 'jam_pulang' | 'libur_start' | 'libur_end' | `hari_${string}`,
    mode: 'time' | 'date',
    initialDate: Date
  ) => {
    setPickerState({ visible: true, mode, target, value: initialDate });
  };

  const handlePickerChange = (event: any, selectedDate?: Date) => {
    const currentTarget = pickerState.target;
    if (Platform.OS !== 'ios') {
      setPickerState((prev) => ({ ...prev, visible: false }));
    }
    if (event?.type === 'dismissed' || !selectedDate || !currentTarget) return;

    if (Platform.OS === 'ios') {
      setPickerState((prev) => ({ ...prev, value: selectedDate }));
    }

    if (currentTarget === 'jam_masuk' || currentTarget === 'jam_pulang') {
      const hh = String(selectedDate.getHours()).padStart(2, '0');
      const mm = String(selectedDate.getMinutes()).padStart(2, '0');
      setFormData((prev) => ({ ...prev, [currentTarget]: `${hh}:${mm}` }));
    } else if (currentTarget === 'libur_start') {
      const iso = formatDateObjToIso(selectedDate);
      setLiburStart(iso);
      if (liburEnd < iso) setLiburEnd(iso);
    } else if (currentTarget === 'libur_end') {
      setLiburEnd(formatDateObjToIso(selectedDate));
    } else if (currentTarget.startsWith('hari_')) {
      const dayKey = currentTarget.replace('hari_', '');
      const hh = String(selectedDate.getHours()).padStart(2, '0');
      const mm = String(selectedDate.getMinutes()).padStart(2, '0');
      setPengaturanHari((prev) => ({
        ...prev,
        jadwal_hari_kerja: {
          ...prev.jadwal_hari_kerja,
          [dayKey]: {
            ...prev.jadwal_hari_kerja[dayKey],
            jam_pulang_khusus: `${hh}:${mm}`,
          },
        },
      }));
    }
  };

  // --- CRUD Master Jam ---
  const handleOpenAddJam = () => {
    setIsEditingJam(false);
    setFormData({ ...DEFAULT_FORM, is_active: data.length === 0 });
    setJamModalVisible(true);
  };

  const handleOpenEditJam = (item: any) => {
    setIsEditingJam(true);
    setFormData({
      id: item.id,
      tipe_hari: item.tipe_hari || '',
      jam_masuk: (item.jam_masuk || '07:00').substring(0, 5),
      jam_pulang: (item.jam_pulang || '13:00').substring(0, 5),
      keterangan: item.keterangan || '',
      is_active: Boolean(item.is_active),
    });
    setJamModalVisible(true);
  };

  const handleSaveJam = async () => {
    const tipeHari = formData.tipe_hari.trim();
    if (!tipeHari || !formData.jam_masuk || !formData.jam_pulang) {
      Alert.alert('Data Kurang Lengkap', 'Tipe hari, jam masuk, dan jam pulang wajib diisi.');
      return;
    }

    setSavingJam(true);
    try {
      if (formData.is_active) {
        const { error: resetErr } = await supabase
          .from('master_jam_presensi')
          .update({ is_active: false })
          .neq('id', 0);
        if (resetErr) throw resetErr;
      }

      const payload = {
        tipe_hari: tipeHari,
        jam_masuk: formData.jam_masuk.slice(0, 5),
        jam_pulang: formData.jam_pulang.slice(0, 5),
        keterangan: formData.keterangan.trim(),
        is_active: Boolean(formData.is_active),
      };

      if (isEditingJam && formData.id) {
        const { error } = await supabase
          .from('master_jam_presensi')
          .update(payload)
          .eq('id', formData.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('master_jam_presensi').insert([payload]);
        if (error) throw error;
      }

      setJamModalVisible(false);
      await loadAllData(true);
      DeviceEventEmitter.emit('presensiSettingsUpdated');
      Alert.alert('Berhasil', 'Aturan jam presensi berhasil disimpan.');
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Terjadi kesalahan saat menyimpan data.');
    } finally {
      setSavingJam(false);
    }
  };

  const handleSetActive = async (item: any) => {
    setBusyRowId(item.id);
    try {
      const { error: resetErr } = await supabase
        .from('master_jam_presensi')
        .update({ is_active: false })
        .neq('id', 0);
      if (resetErr) throw resetErr;

      const { error } = await supabase
        .from('master_jam_presensi')
        .update({ is_active: true })
        .eq('id', item.id);
      if (error) throw error;

      await loadAllData(true);
      DeviceEventEmitter.emit('presensiSettingsUpdated');
      Alert.alert('Jadwal Diaktifkan', `"${item.tipe_hari}" sekarang aktif digunakan.`);
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal mengaktifkan jadwal.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDeleteJam = (item: any) => {
    Alert.alert('Hapus Aturan Jam?', `Aturan "${item.tipe_hari}" akan dihapus secara permanen.`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          setBusyRowId(item.id);
          try {
            const { error } = await supabase
              .from('master_jam_presensi')
              .delete()
              .eq('id', item.id);
            if (error) throw error;
            await loadAllData(true);
            DeviceEventEmitter.emit('presensiSettingsUpdated');
          } catch (err: any) {
            Alert.alert('Gagal Menghapus', err?.message || 'Tidak dapat menghapus aturan jam.');
          } finally {
            setBusyRowId(null);
          }
        },
      },
    ]);
  };

  // --- Pengaturan Hari Berangkat & Hari Libur ---
  const toggleHariAktif = (dayKey: string, aktif: boolean) => {
    setPengaturanHari((prev) => ({
      ...prev,
      jadwal_hari_kerja: {
        ...prev.jadwal_hari_kerja,
        [dayKey]: { ...prev.jadwal_hari_kerja[dayKey], aktif },
      },
    }));
  };

  const clearJamPulangKhusus = (dayKey: string) => {
    setPengaturanHari((prev) => ({
      ...prev,
      jadwal_hari_kerja: {
        ...prev.jadwal_hari_kerja,
        [dayKey]: { ...prev.jadwal_hari_kerja[dayKey], jam_pulang_khusus: '' },
      },
    }));
  };

  const openAddLiburSheet = () => {
    const today = getLocalDate();
    setLiburStart(today);
    setLiburEnd(today);
    setLiburUseRange(false);
    setLiburKet('');
    setLiburModalVisible(true);
  };

  const handleConfirmAddLibur = () => {
    const endIso = liburUseRange ? liburEnd : liburStart;
    if (endIso < liburStart) {
      Alert.alert('Rentang Tidak Valid', 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
      return;
    }

    const dates = expandTanggalRange(liburStart, endIso);
    if (dates.length === 0) return;

    const ket = liburKet.trim() || 'Hari Libur Sekolah';
    setPengaturanHari((prev) => {
      const merged = new Map(prev.hari_libur.map((h) => [h.tanggal, h]));
      dates.forEach((tgl) => merged.set(tgl, { tanggal: tgl, keterangan: ket }));
      return normalizePengaturanHari({
        ...prev,
        hari_libur: Array.from(merged.values()),
      });
    });
    setLiburModalVisible(false);
  };

  const handleRemoveLibur = (tanggal: string) => {
    setPengaturanHari((prev) => ({
      ...prev,
      hari_libur: prev.hari_libur.filter((h) => h.tanggal !== tanggal),
    }));
  };

  const handleSavePengaturanHari = async () => {
    setSavingHari(true);
    try {
      const normalized = normalizePengaturanHari(pengaturanHari);
      const { error } = await supabase.from('pengaturan_hari_presensi').upsert(
        {
          id: 1,
          jadwal_hari_kerja: normalized.jadwal_hari_kerja,
          hari_libur: normalized.hari_libur,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

      if (error) {
        if (isTableMissingError(error)) {
          setHariTableMissing(true);
          Alert.alert(
            'Tabel Belum Tersedia',
            'Jalankan skrip Backend/setup_pengaturan_hari_presensi.sql di SQL Editor Supabase terlebih dahulu.'
          );
          return;
        }
        throw error;
      }

      setPengaturanHari(normalized);
      setSavedSnapshot(JSON.stringify(normalized));
      setHariTableMissing(false);
      DeviceEventEmitter.emit('presensiSettingsUpdated');
      Alert.alert(
        'Pengaturan Disimpan',
        'Jadwal hari berangkat & daftar hari libur presensi siswa berhasil diperbarui.'
      );
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Gagal menyimpan pengaturan hari libur.');
    } finally {
      setSavingHari(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* Fixed Solid #1E257F Header (Standar 4B Mobile) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={8}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Kembali"
        >
          <ChevronLeft size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Master Jam &amp; Hari Presensi
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Aturan jam, hari berangkat &amp; tanggal libur siswa
          </Text>
        </View>

        {activeTab === 'jam' ? (
          <TouchableOpacity
            onPress={handleOpenAddJam}
            disabled={tableMissing}
            style={[styles.headerActionBtn, tableMissing && { opacity: 0.45 }]}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Tambah aturan jam"
          >
            <Plus size={20} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={openAddLiburSheet}
            style={styles.headerActionBtn}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Tambah hari libur"
          >
            <Plus size={20} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </View>

      {/* Body Area */}
      <ScrollView
        style={styles.body}
        contentContainerStyle={[
          styles.bodyContent,
          { paddingBottom: Math.max(insets.bottom, 16) + (activeTab === 'hari' ? 96 : 32) },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadAllData(true)}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* KPI Ringkas (Seragam Putih, Anti Pastel Pelangi) */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>HARI BERANGKAT</Text>
            <Text style={[styles.kpiValue, { color: '#047857' }]}>{aktifHariCount} / 7</Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              Hari masuk aktif
            </Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>TANGGAL MERAH</Text>
            <Text style={[styles.kpiValue, { color: '#B91C1C' }]}>
              {pengaturanHari.hari_libur.length} Hari
            </Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              Libur khusus tercatat
            </Text>
          </View>
        </View>

        <View style={styles.kpiCardFull}>
          <Text style={styles.kpiLabel}>ATURAN JAM AKTIF</Text>
          <Text style={[styles.kpiValue, { fontSize: 16, color: '#1E257F' }]} numberOfLines={1}>
            {activePreset ? activePreset.tipe_hari : 'Belum ada jadwal aktif'}
          </Text>
          <Text style={styles.kpiSub}>
            {activePreset
              ? `Masuk ${(activePreset.jam_masuk || '07:00').slice(0, 5)} WIB • Pulang ${(activePreset.jam_pulang || '13:00').slice(0, 5)} WIB`
              : 'Tambahkan aturan jam presensi terlebih dahulu.'}
          </Text>
        </View>

        {/* 2-Tab Bar */}
        <View style={styles.tabBar}>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'jam' && styles.tabBtnActive]}
            onPress={() => setActiveTab('jam')}
            activeOpacity={0.8}
          >
            <Clock size={16} color={activeTab === 'jam' ? '#1E257F' : '#64748B'} />
            <Text style={[styles.tabText, activeTab === 'jam' && styles.tabTextActive]}>
              Aturan Jam ({data.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'hari' && styles.tabBtnActive]}
            onPress={() => setActiveTab('hari')}
            activeOpacity={0.8}
          >
            <CalendarDays size={16} color={activeTab === 'hari' ? '#1E257F' : '#64748B'} />
            <Text style={[styles.tabText, activeTab === 'hari' && styles.tabTextActive]}>
              Hari &amp; Libur
            </Text>
            {isHariDirty && <View style={styles.dirtyDot} />}
          </TouchableOpacity>
        </View>

        {/* Skeleton Loading */}
        {loading ? (
          <View style={styles.skeletonWrap}>
            {[1, 2, 3].map((idx) => (
              <Animated.View
                key={idx}
                style={[styles.skeletonCard, { opacity: skeletonAnim }]}
              />
            ))}
          </View>
        ) : activeTab === 'jam' ? (
          /* ================= TAB 1: ATURAN JAM MASUK & PULANG ================= */
          <View style={styles.sectionStack}>
            {tableMissing && (
              <View style={styles.warningCard}>
                <AlertCircle size={20} color="#B45309" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.warningTitle}>Tabel Master Jam Belum Tersedia</Text>
                  <Text style={styles.warningDesc}>
                    Jalankan Backend/setup_master_jam_presensi.sql di SQL Editor Supabase{' '}
                    {getSapaanPegawai()}.
                  </Text>
                </View>
              </View>
            )}

            {data.length === 0 ? (
              <View style={styles.emptyCard}>
                <Clock size={40} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Belum Ada Aturan Jam</Text>
                <Text style={styles.emptySub}>
                  Ketuk tombol + di pojok kanan atas untuk menambahkan aturan jam presensi siswa.
                </Text>
              </View>
            ) : (
              data.map((item) => {
                const isBusy = busyRowId === item.id;
                return (
                  <View
                    key={item.id}
                    style={[styles.card, item.is_active && styles.cardActiveHighlight]}
                  >
                    <View style={styles.cardHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{item.tipe_hari}</Text>
                        <Text style={styles.cardMeta}>
                          {item.keterangan || 'Tanpa keterangan tambahan'}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.statusBadge,
                          item.is_active ? styles.badgeSuccess : styles.badgeNeutral,
                        ]}
                      >
                        {item.is_active && <CheckCircle size={12} color="#166534" />}
                        <Text
                          style={[
                            styles.statusBadgeText,
                            { color: item.is_active ? '#166534' : '#475569' },
                          ]}
                        >
                          {item.is_active ? 'Aktif' : 'Nonaktif'}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.timeGrid}>
                      <View style={styles.timeBox}>
                        <Text style={styles.timeLabel}>JAM MASUK</Text>
                        <Text style={[styles.timeValue, { color: '#1E257F' }]}>
                          {(item.jam_masuk || '07:00').slice(0, 5)} WIB
                        </Text>
                      </View>
                      <View style={styles.timeBox}>
                        <Text style={styles.timeLabel}>JAM PULANG</Text>
                        <Text style={[styles.timeValue, { color: '#92400E' }]}>
                          {(item.jam_pulang || '13:00').slice(0, 5)} WIB
                        </Text>
                      </View>
                    </View>

                    <View style={styles.cardFooterRow}>
                      {!item.is_active ? (
                        <TouchableOpacity
                          style={styles.activateBtn}
                          onPress={() => handleSetActive(item)}
                          disabled={isBusy}
                          activeOpacity={0.8}
                        >
                          {isBusy ? (
                            <ActivityIndicator size="small" color="#047857" />
                          ) : (
                            <CheckCircle size={15} color="#047857" />
                          )}
                          <Text style={styles.activateBtnText}>Aktifkan</Text>
                        </TouchableOpacity>
                      ) : (
                        <View />
                      )}

                      <View style={styles.iconActions}>
                        <TouchableOpacity
                          style={styles.iconBtnPrimary}
                          onPress={() => handleOpenEditJam(item)}
                          disabled={isBusy}
                          activeOpacity={0.75}
                          accessibilityLabel={`Edit ${item.tipe_hari}`}
                        >
                          <Edit size={16} color="#1E257F" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.iconBtnDanger}
                          onPress={() => handleDeleteJam(item)}
                          disabled={isBusy}
                          activeOpacity={0.75}
                          accessibilityLabel={`Hapus ${item.tipe_hari}`}
                        >
                          <Trash2 size={16} color="#B91C1C" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : (
          /* ================= TAB 2: HARI BERANGKAT & HARI LIBUR ================= */
          <View style={styles.sectionStack}>
            {hariTableMissing && (
              <View style={styles.warningCard}>
                <AlertCircle size={20} color="#B45309" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.warningTitle}>Tabel Pengaturan Hari Libur Belum Dibuat</Text>
                  <Text style={styles.warningDesc}>
                    Jalankan Backend/setup_pengaturan_hari_presensi.sql di SQL Editor Supabase agar
                    perubahan dapat disimpan permanen.
                  </Text>
                </View>
              </View>
            )}

            {/* Kartu Hari Berangkat Mingguan */}
            <View style={styles.cardNoPad}>
              <View style={styles.sectionCardHeader}>
                <View style={styles.sectionIconBox}>
                  <CalendarDays size={18} color="#1E257F" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionTitle}>Hari Berangkat Mingguan</Text>
                  <Text style={styles.sectionSub}>
                    Hari nonaktif berwarna merah di Excel &amp; memblokir presensi
                  </Text>
                </View>
              </View>

              {HARI_KERJA_ORDER.map((hari, index) => {
                const cfg = pengaturanHari.jadwal_hari_kerja[hari.key];
                const aktif = Boolean(cfg?.aktif);
                return (
                  <View
                    key={hari.key}
                    style={[
                      styles.dayRow,
                      index > 0 && styles.rowDivider,
                      !aktif && styles.dayRowOff,
                    ]}
                  >
                    <View style={styles.dayRowTop}>
                      <View style={styles.dayNameGroup}>
                        <Text style={styles.dayName}>{hari.label}</Text>
                        <View
                          style={[
                            styles.miniPill,
                            aktif ? styles.badgeSuccess : styles.badgeDanger,
                          ]}
                        >
                          <Text
                            style={[
                              styles.miniPillText,
                              { color: aktif ? '#166534' : '#B91C1C' },
                            ]}
                          >
                            {aktif ? 'Berangkat' : 'Libur'}
                          </Text>
                        </View>
                      </View>

                      <Switch
                        value={aktif}
                        onValueChange={(val) => toggleHariAktif(hari.key, val)}
                        trackColor={{ false: '#FCA5A5', true: '#1E257F' }}
                        thumbColor="#FFFFFF"
                      />
                    </View>

                    {aktif && (
                      <View style={styles.dayCustomJamRow}>
                        <Text style={styles.dayCustomJamLabel}>Jam Pulang Khusus:</Text>
                        <View style={styles.dayCustomJamActions}>
                          <TouchableOpacity
                            style={styles.timeChipBtn}
                            activeOpacity={0.75}
                            onPress={() =>
                              openPicker(
                                `hari_${hari.key}`,
                                'time',
                                parseTimeToDate(
                                  cfg?.jam_pulang_khusus || activePreset?.jam_pulang || '13:00'
                                )
                              )
                            }
                          >
                            <Clock size={13} color="#1E257F" />
                            <Text style={styles.timeChipText}>
                              {cfg?.jam_pulang_khusus
                                ? `${cfg.jam_pulang_khusus} WIB`
                                : `Ikut Preset (${(activePreset?.jam_pulang || '13:00').slice(0, 5)})`}
                            </Text>
                          </TouchableOpacity>

                          {Boolean(cfg?.jam_pulang_khusus) && (
                            <TouchableOpacity
                              style={styles.resetChipBtn}
                              onPress={() => clearJamPulangKhusus(hari.key)}
                              hitSlop={6}
                              accessibilityLabel={`Reset jam pulang ${hari.label}`}
                            >
                              <X size={14} color="#64748B" />
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>

            {/* Kartu Daftar Hari Libur Khusus */}
            <View style={styles.cardNoPad}>
              <View style={styles.sectionCardHeader}>
                <View style={[styles.sectionIconBox, { backgroundColor: '#FEF2F2' }]}>
                  <CalendarOff size={18} color="#B91C1C" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionTitle}>Daftar Tanggal Libur Khusus</Text>
                  <Text style={styles.sectionSub}>
                    Mendukung 1 tanggal atau rentang tanggal sekaligus
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.smallPrimaryBtn}
                  onPress={openAddLiburSheet}
                  activeOpacity={0.8}
                >
                  <Plus size={15} color="#FFFFFF" />
                  <Text style={styles.smallPrimaryBtnText}>Tambah</Text>
                </TouchableOpacity>
              </View>

              {pengaturanHari.hari_libur.length > 0 && (
                <View style={styles.searchWrap}>
                  <Search size={16} color="#94A3B8" />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Cari tanggal atau keterangan libur..."
                    placeholderTextColor="#94A3B8"
                    value={liburSearch}
                    onChangeText={setLiburSearch}
                  />
                  {liburSearch.length > 0 && (
                    <TouchableOpacity onPress={() => setLiburSearch('')} hitSlop={8}>
                      <X size={16} color="#64748B" />
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {filteredHariLibur.length === 0 ? (
                <View style={styles.emptyInline}>
                  <CalendarOff size={32} color="#CBD5E1" />
                  <Text style={styles.emptyInlineTitle}>
                    {pengaturanHari.hari_libur.length === 0
                      ? 'Belum Ada Tanggal Libur Khusus'
                      : 'Tidak Ada Tanggal Libur Cocok'}
                  </Text>
                  <Text style={styles.emptyInlineSub}>
                    Ketuk tombol Tambah untuk mendaftarkan tanggal merah atau libur semester.
                  </Text>
                </View>
              ) : (
                filteredHariLibur.map((hl, idx) => (
                  <View key={hl.tanggal} style={[styles.liburRow, idx > 0 && styles.rowDivider]}>
                    <View style={{ flex: 1 }}>
                      <View style={styles.liburDatePill}>
                        <Text style={styles.liburDateText}>
                          {formatTanggalIndoLabel(hl.tanggal)}
                        </Text>
                      </View>
                      <Text style={styles.liburKetText}>{hl.keterangan}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.iconBtnDanger}
                      onPress={() => handleRemoveLibur(hl.tanggal)}
                      activeOpacity={0.75}
                      accessibilityLabel={`Hapus libur ${hl.tanggal}`}
                    >
                      <Trash2 size={16} color="#B91C1C" />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Fixed Bottom Action Bar Khusus Tab Hari & Libur (Safe-Area Aware) */}
      {activeTab === 'hari' && !loading && (
        <View
          style={[
            styles.stickyBottomBar,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          {isHariDirty && (
            <TouchableOpacity
              style={styles.resetDirtyBtn}
              disabled={savingHari}
              onPress={() =>
                setPengaturanHari(normalizePengaturanHari(JSON.parse(savedSnapshot)))
              }
              activeOpacity={0.8}
            >
              <RotateCcw size={16} color="#475569" />
              <Text style={styles.resetDirtyText}>Batal</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.saveFooterBtn, savingHari && { opacity: 0.65 }]}
            onPress={handleSavePengaturanHari}
            disabled={savingHari}
            activeOpacity={0.85}
          >
            {savingHari ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Save size={17} color="#FFFFFF" />
            )}
            <Text style={styles.saveFooterText}>
              {savingHari ? 'Menyimpan Pengaturan...' : 'Simpan Pengaturan Hari & Libur'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ================= BOTTOM SHEET 1: TAMBAH / EDIT ATURAN JAM ================= */}
      <Modal
        visible={jamModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => !savingJam && setJamModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetBackdrop}
        >
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {isEditingJam ? 'Edit Aturan Jam Presensi' : 'Tambah Aturan Jam Presensi'}
              </Text>
              <TouchableOpacity
                onPress={() => !savingJam && setJamModalVisible(false)}
                disabled={savingJam}
                style={styles.sheetCloseBtn}
                hitSlop={8}
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.sheetBody}
              contentContainerStyle={{ gap: GOLDEN.space.md, paddingBottom: GOLDEN.space.md }}
              keyboardShouldPersistTaps="handled"
            >
              <View>
                <Text style={styles.fieldLabel}>Nama Tipe Hari / Jadwal *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="Contoh: Hari Reguler, Bulan Ramadhan"
                  placeholderTextColor="#94A3B8"
                  editable={!savingJam}
                  value={formData.tipe_hari}
                  onChangeText={(t) => setFormData({ ...formData, tipe_hari: t })}
                />
              </View>

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Jam Masuk (WIB) *</Text>
                  <TouchableOpacity
                    style={styles.pickerFieldBtn}
                    disabled={savingJam}
                    onPress={() => openPicker('jam_masuk', 'time', parseTimeToDate(formData.jam_masuk))}
                  >
                    <Clock size={16} color="#1E257F" />
                    <Text style={styles.pickerFieldText}>{formData.jam_masuk}</Text>
                  </TouchableOpacity>
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Jam Pulang (WIB) *</Text>
                  <TouchableOpacity
                    style={styles.pickerFieldBtn}
                    disabled={savingJam}
                    onPress={() =>
                      openPicker('jam_pulang', 'time', parseTimeToDate(formData.jam_pulang))
                    }
                  >
                    <Clock size={16} color="#92400E" />
                    <Text style={styles.pickerFieldText}>{formData.jam_pulang}</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View>
                <Text style={styles.fieldLabel}>Keterangan Singkat</Text>
                <TextInput
                  style={[styles.textInput, { height: 76, textAlignVertical: 'top' }]}
                  placeholder="Catatan operasional jadwal ini..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  editable={!savingJam}
                  value={formData.keterangan}
                  onChangeText={(t) => setFormData({ ...formData, keterangan: t })}
                />
              </View>

              <View style={styles.switchCardRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchLabel}>Jadikan Jadwal Aktif Utama</Text>
                  <Text style={styles.switchHint}>
                    Otomatis menonaktifkan aturan jam lainnya
                  </Text>
                </View>
                <Switch
                  value={formData.is_active}
                  disabled={savingJam}
                  onValueChange={(v) => setFormData({ ...formData, is_active: v })}
                  trackColor={{ false: '#CBD5E1', true: '#1E257F' }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </ScrollView>

            <View
              style={[
                styles.sheetFooter,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              <TouchableOpacity
                style={styles.sheetCancelBtn}
                onPress={() => setJamModalVisible(false)}
                disabled={savingJam}
              >
                <Text style={styles.sheetCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sheetPrimaryBtn, savingJam && { opacity: 0.65 }]}
                onPress={handleSaveJam}
                disabled={savingJam}
              >
                {savingJam ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Save size={16} color="#FFFFFF" />
                )}
                <Text style={styles.sheetPrimaryText}>
                  {savingJam ? 'Menyimpan...' : 'Simpan Jadwal'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ================= BOTTOM SHEET 2: TAMBAH HARI LIBUR ================= */}
      <Modal
        visible={liburModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setLiburModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetBackdrop}
        >
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Tambah Tanggal Libur Khusus</Text>
              <TouchableOpacity
                onPress={() => setLiburModalVisible(false)}
                style={styles.sheetCloseBtn}
                hitSlop={8}
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.sheetBody}
              contentContainerStyle={{ gap: GOLDEN.space.md, paddingBottom: GOLDEN.space.md }}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.switchCardRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchLabel}>Gunakan Rentang Tanggal (Dari – Sampai)</Text>
                  <Text style={styles.switchHint}>
                    Cocok untuk libur semester atau cuti bersama beberapa hari
                  </Text>
                </View>
                <Switch
                  value={liburUseRange}
                  onValueChange={(v) => {
                    setLiburUseRange(v);
                    if (v && liburEnd < liburStart) setLiburEnd(liburStart);
                  }}
                  trackColor={{ false: '#CBD5E1', true: '#1E257F' }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>
                    {liburUseRange ? 'Tanggal Mulai *' : 'Tanggal Libur *'}
                  </Text>
                  <TouchableOpacity
                    style={styles.pickerFieldBtn}
                    onPress={() => openPicker('libur_start', 'date', parseIsoToDate(liburStart))}
                  >
                    <CalendarDays size={16} color="#1E257F" />
                    <Text style={styles.pickerFieldText}>{liburStart}</Text>
                  </TouchableOpacity>
                </View>

                {liburUseRange && (
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Sampai Tanggal *</Text>
                    <TouchableOpacity
                      style={styles.pickerFieldBtn}
                      onPress={() => openPicker('libur_end', 'date', parseIsoToDate(liburEnd))}
                    >
                      <CalendarDays size={16} color="#B91C1C" />
                      <Text style={styles.pickerFieldText}>{liburEnd}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {liburUseRange && previewRangeCount > 0 && (
                <View style={styles.rangeInfoBox}>
                  <Text style={styles.rangeInfoText}>
                    Total ditambahkan: {previewRangeCount} hari ({formatTanggalIndoLabel(liburStart)} s.d.{' '}
                    {formatTanggalIndoLabel(liburEnd)})
                  </Text>
                </View>
              )}

              <View>
                <Text style={styles.fieldLabel}>Keterangan Libur</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="Contoh: Libur Semester Ganjil / Hari Raya"
                  placeholderTextColor="#94A3B8"
                  value={liburKet}
                  onChangeText={setLiburKet}
                />
              </View>
            </ScrollView>

            <View
              style={[
                styles.sheetFooter,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              <TouchableOpacity
                style={styles.sheetCancelBtn}
                onPress={() => setLiburModalVisible(false)}
              >
                <Text style={styles.sheetCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.sheetPrimaryBtn} onPress={handleConfirmAddLibur}>
                <Plus size={16} color="#FFFFFF" />
                <Text style={styles.sheetPrimaryText}>Tambahkan ke Daftar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Native Date/Time Picker */}
      {pickerState.visible && (
        <DateTimePicker
          value={pickerState.value}
          mode={pickerState.mode}
          is24Hour
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handlePickerChange}
        />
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
  backBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: { flex: 1 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  headerSubtitle: { fontSize: 12, color: '#E0E7FF', marginTop: 2 },
  headerActionBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1 },
  bodyContent: { padding: GOLDEN.space.md, gap: 14 },

  kpiRow: { flexDirection: 'row', gap: GOLDEN.space.sm },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  kpiCardFull: {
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

  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    minHeight: GOLDEN.space.xl,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: GOLDEN.space.sm,
  },
  tabBtnActive: {
    backgroundColor: '#ECEEFF',
    borderBottomWidth: 2,
    borderBottomColor: '#1E257F',
  },
  tabText: { fontSize: GOLDEN.text.sm, fontWeight: '600', color: '#64748B' },
  tabTextActive: { color: '#1E257F', fontWeight: '700' },
  dirtyDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#D97706' },

  skeletonWrap: { gap: 12 },
  skeletonCard: { height: 124, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },
  sectionStack: { gap: 14 },

  warningCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: GOLDEN.space.sm,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: GOLDEN.radius.lg,
    padding: 14,
  },
  warningTitle: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#92400E' },
  warningDesc: { fontSize: 12, color: '#78350F', marginTop: 3, lineHeight: 18 },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 12,
  },
  cardActiveHighlight: {
    borderColor: '#86EFAC',
    backgroundColor: '#F8FFF9',
  },
  cardNoPad: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: GOLDEN.space.sm,
  },
  cardTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1A1818' },
  cardMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: GOLDEN.radius.pill,
  },
  badgeSuccess: { backgroundColor: '#F2FBEB', borderWidth: 1, borderColor: '#BBF7D0' },
  badgeDanger: { backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' },
  badgeNeutral: { backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#E2E8F0' },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },

  timeGrid: { flexDirection: 'row', gap: GOLDEN.space.sm },
  timeBox: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  timeLabel: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#64748B' },
  timeValue: { fontSize: GOLDEN.text.base, fontWeight: '800', marginTop: 2 },

  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: GOLDEN.space.sm,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  activateBtn: {
    minHeight: GOLDEN.space.xl,
    paddingHorizontal: 14,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activateBtnText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#047857' },
  iconActions: { flexDirection: 'row', gap: GOLDEN.space.xs },
  iconBtnPrimary: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDanger: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },

  sectionCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    padding: GOLDEN.space.md,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  sectionIconBox: {
    width: 38,
    height: 38,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#1A1818' },
  sectionSub: { fontSize: 12, color: '#64748B', marginTop: 1 },
  smallPrimaryBtn: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  smallPrimaryBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },

  rowDivider: { borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  dayRow: { paddingHorizontal: GOLDEN.space.md, paddingVertical: 12, gap: 8 },
  dayRowOff: { backgroundColor: '#FFF5F5' },
  dayRowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayNameGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dayName: { fontSize: 15, fontWeight: '700', color: '#1A1818' },
  miniPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: GOLDEN.radius.pill,
  },
  miniPillText: { fontSize: 11, fontWeight: '700' },
  dayCustomJamRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dayCustomJamLabel: { fontSize: 12, color: '#64748B', fontWeight: '500' },
  dayCustomJamActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  timeChipBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timeChipText: { fontSize: 12, fontWeight: '700', color: '#1E257F' },
  resetChipBtn: {
    width: 32,
    height: 32,
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    margin: 12,
    paddingHorizontal: 12,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  searchInput: { flex: 1, fontSize: GOLDEN.text.sm, color: '#1A1818', paddingVertical: 8 },

  liburRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: 12,
  },
  liburDatePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: GOLDEN.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: 4,
  },
  liburDateText: { fontSize: 11, fontWeight: '700', color: '#B91C1C' },
  liburKetText: { fontSize: GOLDEN.text.sm, fontWeight: '600', color: '#1A1818' },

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
  emptyInline: { padding: GOLDEN.space.lg, alignItems: 'center', gap: 6 },
  emptyInlineTitle: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#334155' },
  emptyInlineSub: { fontSize: 12, color: '#64748B', textAlign: 'center' },

  stickyBottomBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 12,
    paddingHorizontal: GOLDEN.space.md,
    flexDirection: 'row',
    gap: GOLDEN.space.sm,
  },
  resetDirtyBtn: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  resetDirtyText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#475569' },
  saveFooterBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  saveFooterText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#FFFFFF' },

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
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8F9FA',
  },
  sheetTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1E257F' },
  sheetCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: { paddingHorizontal: 20, paddingTop: 16 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  textInput: {
    minHeight: 44,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: GOLDEN.text.sm,
    color: '#1A1818',
  },
  twoCol: { flexDirection: 'row', gap: 12 },
  pickerFieldBtn: {
    minHeight: 44,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pickerFieldText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#1A1818' },
  switchCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    padding: 12,
  },
  switchLabel: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#1A1818' },
  switchHint: { fontSize: 11, color: '#64748B', marginTop: 2 },
  rangeInfoBox: {
    backgroundColor: '#ECEEFF',
    borderRadius: GOLDEN.radius.md,
    padding: 10,
  },
  rangeInfoText: { fontSize: 12, fontWeight: '600', color: '#1E257F' },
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
