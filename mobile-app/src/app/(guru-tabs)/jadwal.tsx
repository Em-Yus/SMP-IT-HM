import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
  DeviceEventEmitter,
  ToastAndroid,
  RefreshControl,
  StatusBar,
  Animated,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../../services/supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CalendarDays,
  Clock,
  MapPin,
  Plus,
  X,
  Edit,
  Trash2,
  Save,
  Settings,
  User,
  ArrowUpDown,
  Coffee,
  RotateCcw,
  Check,
  ChevronDown,
  BookOpen,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { getOperationalDayName } from '../../utils/dateUtils';
import { scheduleGuruReminders } from '../../services/scheduleNotificationHelper';
import { getSapaanPegawai } from '../../utils/sapaanHelper';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  leading: { xs: 16, sm: 21, base: 26, md: 26, lg: 34 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

type JadwalForm = {
  id?: number;
  hari: string;
  master_jam_id: string;
  kelas_id: number | null;
  mapel_id: number | null;
  guru_id: number | null;
  is_istirahat: boolean;
};

type PickerType =
  | 'kelas'
  | 'mapel'
  | 'guru'
  | 'filter'
  | 'filterGuru'
  | 'filterUrutan'
  | 'master_jam';

const DEFAULT_FORM: JadwalForm = {
  hari: 'Senin',
  master_jam_id: '',
  kelas_id: null,
  mapel_id: null,
  guru_id: null,
  is_istirahat: false,
};

const HARI_LIST = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const HARI_URUTAN: Record<string, number> = {
  Senin: 1,
  Selasa: 2,
  Rabu: 3,
  Kamis: 4,
  Jumat: 5,
  Sabtu: 6,
};

const SORT_LABELS: Record<'jam' | 'kelas' | 'mapel', string> = {
  jam: 'Urut: Jam',
  kelas: 'Urut: Kelas',
  mapel: 'Urut: Mapel',
};

const PICKER_TITLES: Record<PickerType, string> = {
  kelas: 'Pilih Kelas',
  mapel: 'Pilih Mata Pelajaran',
  guru: 'Pilih Guru Pengampu',
  filter: 'Filter Kelas',
  filterGuru: 'Filter Guru Pengampu',
  filterUrutan: 'Urutkan Jadwal',
  master_jam: 'Pilih Jam Pelajaran',
};

const parseMinutes = (str?: string) => {
  if (!str) return null;
  const [h, m] = str.split(':').map((n) => parseInt(n, 10));
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};

const getTimeRange = (item: any): [number | null, number | null] => {
  if (item?.master_jam?.waktu_mulai) {
    return [parseMinutes(item.master_jam.waktu_mulai), parseMinutes(item.master_jam.waktu_selesai)];
  }
  if (item?.waktu) {
    const [start, end] = item.waktu.split('-').map((s: string) => s.trim());
    return [parseMinutes(start), parseMinutes(end)];
  }
  return [null, null];
};

const getSortMinutes = (item: any) => {
  const [start] = getTimeRange(item);
  return start ?? (item?.master_jam?.urutan || parseInt(item?.jam_ke, 10) || 999) * 60;
};

const formatWaktuSlot = (item: any) => {
  if (item?.master_jam?.waktu_mulai) {
    return `${item.master_jam.waktu_mulai.substring(0, 5)} - ${
      item.master_jam.waktu_selesai?.substring(0, 5) || ''
    }`;
  }
  return item?.waktu || '-';
};

const isSlotOngoing = (item: any, todayName: string, nowMinutes: number) => {
  if (item.hari !== todayName) return false;
  const [start, end] = getTimeRange(item);
  return start !== null && end !== null && nowMinutes >= start && nowMinutes < end;
};

export default function JadwalGuru() {
  const insets = useSafeAreaInsets();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;

  const [jadwal, setJadwal] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const hariIniOperasional =
    getOperationalDayName() === 'Minggu' ? 'Senin' : getOperationalDayName();
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  const [activeHari, setActiveHari] = useState(hariIniOperasional);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isOperator, setIsOperator] = useState(false);
  const [selectedFilterGuru, setSelectedFilterGuru] = useState<number | null>(null);
  const [selectedFilterKelas, setSelectedFilterKelas] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<'jam' | 'kelas' | 'mapel'>('jam');

  const [refKelas, setRefKelas] = useState<any[]>([]);
  const [refMapel, setRefMapel] = useState<any[]>([]);
  const [refGuru, setRefGuru] = useState<any[]>([]);
  const [refMasterJam, setRefMasterJam] = useState<any[]>([]);
  const [refPembelajaran, setRefPembelajaran] = useState<any[]>([]);

  const [modalVisible, setModalVisible] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<JadwalForm>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [pickerModal, setPickerModal] = useState<{
    visible: boolean;
    type: PickerType;
    items: any[];
  }>({ visible: false, type: 'kelas', items: [] });

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonAnim, { toValue: 1, duration: 750, useNativeDriver: true }),
        Animated.timing(skeletonAnim, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    const clockTimer = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60000);
    return () => {
      loop.stop();
      clearInterval(clockTimer);
    };
  }, [skeletonAnim]);

  useEffect(() => {
    initApp();
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui jadwal...', ToastAndroid.SHORT);
      }
      initApp();
    });
    return () => listener.remove();
  }, []);

  const initApp = async () => {
    await Promise.all([checkRole(), fetchReferenceData()]);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetchReferenceData(),
        fetchJadwal(selectedFilterGuru, selectedFilterKelas, false),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const checkRole = async () => {
    try {
      const userStr = await AsyncStorage.getItem('user_guru');
      if (!userStr) {
        setLoading(false);
        return;
      }
      const user = JSON.parse(userStr);
      setCurrentUser(user);

      const { data } = await supabase
        .from('jabatan_guru')
        .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
        .eq('guru_id', user.id)
        .maybeSingle();

      const roles = data
        ? [data.jabatan_utama, data.jabatan_lain_1, data.jabatan_lain_2, data.jabatan_lain_3].filter(
            Boolean
          )
        : [];

      const canViewAll =
        user.role === 'admin' ||
        roles.some((r: string) => /operator|kepala sekolah|kepsek|admin|kurikulum/i.test(r));

      setIsOperator(canViewAll);
      const initialGuru = canViewAll ? null : user.id;
      setSelectedFilterGuru(initialGuru);
      await fetchJadwal(initialGuru, null);
      scheduleGuruReminders(user.id);
    } catch (err) {
      console.error(err);
      setLoading(false);
    }
  };

  const fetchReferenceData = async () => {
    try {
      const [resKelas, resMapel, resGuru, resMasterJam, resPembel] = await Promise.all([
        supabase.from('data_kelas').select('id, nama_kelas').order('nama_kelas'),
        supabase.from('data_mapel').select('id, nama_mapel').order('urutan', { ascending: true }),
        supabase.from('data_guru').select('id, nama').is('tanggal_keluar', null).order('nama'),
        supabase.from('master_jam').select('*').order('urutan', { ascending: true }),
        supabase.from('pembelajaran').select('kelas_id, mapel_id, guru_id'),
      ]);
      if (resKelas.data) setRefKelas(resKelas.data);
      if (resMapel.data) setRefMapel(resMapel.data);
      if (resGuru.data) setRefGuru(resGuru.data);
      if (resMasterJam.data) setRefMasterJam(resMasterJam.data);
      if (resPembel.data) setRefPembelajaran(resPembel.data);
    } catch (err) {
      console.error('Ref fetch error:', err);
    }
  };

  const fetchJadwal = async (
    guruIdFilter: number | null,
    kelasIdFilter: number | null = selectedFilterKelas,
    showLoading = true
  ) => {
    if (showLoading) setLoading(true);
    try {
      let query = supabase
        .from('jadwal_pelajaran')
        .select(
          '*, data_kelas(nama_kelas, data_ruang(nama_ruang)), data_mapel(nama_mapel), data_guru(nama), master_jam(urutan, waktu_mulai, waktu_selesai)'
        )
        .order('hari', { ascending: true });

      if (guruIdFilter) query = query.or(`guru_id.eq.${guruIdFilter},is_istirahat.eq.true`);
      if (kelasIdFilter) query = query.or(`kelas_id.eq.${kelasIdFilter},is_istirahat.eq.true`);

      const { data, error } = await query;
      if (error) throw error;

      const filtered = (data || [])
        .filter((item: any) => {
          if (item.is_istirahat) return true;
          if (guruIdFilter && Number(item.guru_id) !== Number(guruIdFilter)) return false;
          if (kelasIdFilter && Number(item.kelas_id) !== Number(kelasIdFilter)) return false;
          return true;
        })
        .sort((a: any, b: any) => {
          const hariDiff = (HARI_URUTAN[a.hari] || 99) - (HARI_URUTAN[b.hari] || 99);
          if (hariDiff !== 0) return hariDiff;
          const timeDiff = getSortMinutes(a) - getSortMinutes(b);
          if (timeDiff !== 0) return timeDiff;
          const jamA = a.master_jam?.urutan || parseInt(a.jam_ke, 10) || 999;
          const jamB = b.master_jam?.urutan || parseInt(b.jam_ke, 10) || 999;
          if (jamA !== jamB) return jamA - jamB;
          const ruangA = a.data_kelas?.data_ruang?.nama_ruang || a.data_kelas?.nama_kelas || 'Z';
          const ruangB = b.data_kelas?.data_ruang?.nama_ruang || b.data_kelas?.nama_kelas || 'Z';
          return ruangA.localeCompare(ruangB, undefined, { numeric: true, sensitivity: 'base' });
        });

      setJadwal(filtered);
    } catch (err) {
      console.error('Fetch jadwal error:', err);
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  const handleFilterGuruChange = (id: number | null) => {
    setSelectedFilterGuru(id);
    fetchJadwal(id, selectedFilterKelas);
  };

  const handleFilterKelasChange = (id: number | null) => {
    setSelectedFilterKelas(id);
    fetchJadwal(selectedFilterGuru, id);
  };

  const handleResetFilter = () => {
    const nextGuru = isOperator ? null : currentUser?.id ?? null;
    setSelectedFilterGuru(nextGuru);
    setSelectedFilterKelas(null);
    setSortBy('jam');
    fetchJadwal(nextGuru, null);
  };

  const openAddForm = () => {
    if (!isOperator) return;
    setFormData({
      ...DEFAULT_FORM,
      hari: activeHari !== 'Semua' ? activeHari : 'Senin',
    });
    setIsEditing(false);
    setModalVisible(true);
  };

  const openEditForm = (item: any) => {
    if (!isOperator) return;
    setFormData({
      id: item.id,
      hari: item.hari,
      master_jam_id: item.master_jam_id || '',
      kelas_id: item.kelas_id,
      mapel_id: item.mapel_id,
      guru_id: item.guru_id,
      is_istirahat: Boolean(item.is_istirahat),
    });
    setIsEditing(true);
    setModalVisible(true);
  };

  const handleDelete = (id: number) => {
    if (!isOperator) return;
    Alert.alert('Hapus Jadwal', `Apakah ${getSapaanPegawai()} yakin ingin menghapus jadwal ini?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          setLoading(true);
          try {
            const { error } = await supabase.from('jadwal_pelajaran').delete().eq('id', id);
            if (error) throw error;
            await fetchJadwal(selectedFilterGuru, selectedFilterKelas);
            if (currentUser?.id) scheduleGuruReminders(currentUser.id);
          } catch (err: any) {
            Alert.alert('Gagal', err.message || 'Gagal menghapus jadwal.');
            setLoading(false);
          }
        },
      },
    ]);
  };

  const handleSave = async () => {
    if (!isOperator || saving) return;
    const selectedJam = refMasterJam.find((j) => j.id === formData.master_jam_id);
    if (!selectedJam) {
      Alert.alert('Perhatian', 'Jam Pelajaran wajib dipilih.');
      return;
    }

    const isIstirahat = Boolean(selectedJam.is_istirahat);
    if (!isIstirahat && (!formData.kelas_id || !formData.mapel_id || !formData.guru_id)) {
      Alert.alert('Data Belum Lengkap', 'Kelas, Mata Pelajaran, dan Guru wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        hari: formData.hari,
        master_jam_id: formData.master_jam_id,
        jam_ke: selectedJam.nama_jam || '',
        waktu: `${(selectedJam.waktu_mulai || '').substring(0, 5)} - ${(
          selectedJam.waktu_selesai || ''
        ).substring(0, 5)}`,
        kelas_id: isIstirahat ? null : formData.kelas_id,
        mapel_id: isIstirahat ? null : formData.mapel_id,
        guru_id: isIstirahat ? null : formData.guru_id,
        is_istirahat: isIstirahat,
      };

      const { error } = formData.id
        ? await supabase.from('jadwal_pelajaran').update(payload).eq('id', formData.id)
        : await supabase.from('jadwal_pelajaran').insert([payload]);
      if (error) throw error;

      setModalVisible(false);
      await fetchJadwal(selectedFilterGuru, selectedFilterKelas);
      if (currentUser?.id) scheduleGuruReminders(currentUser.id);
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err.message || 'Terjadi kesalahan saat menyimpan jadwal.');
    } finally {
      setSaving(false);
    }
  };

  const getLabel = (type: string, id: any) => {
    if (!id) return 'Pilih...';
    if (type === 'kelas') return refKelas.find((k) => k.id === id)?.nama_kelas || 'Pilih...';
    if (type === 'mapel') return refMapel.find((m) => m.id === id)?.nama_mapel || 'Pilih...';
    if (type === 'guru') return refGuru.find((g) => g.id === id)?.nama || 'Pilih...';
    if (type === 'master_jam') {
      const jam = refMasterJam.find((m) => m.id === id);
      if (!jam) return 'Pilih...';
      return `${jam.nama_jam} (${jam.waktu_mulai.substring(0, 5)} - ${jam.waktu_selesai.substring(
        0,
        5
      )})${jam.is_istirahat ? ' - Istirahat' : ''}`;
    }
    return 'Pilih...';
  };

  const dayCounts: Record<string, number> = {};
  HARI_LIST.forEach((h) => {
    dayCounts[h] = jadwal.filter((j) => j.hari === h && !j.is_istirahat).length;
  });
  const totalAllDaysKbm = jadwal.filter((j) => !j.is_istirahat).length;

  const jadwalTampil = useMemo(() => {
    const list =
      activeHari === 'Semua' ? [...jadwal] : jadwal.filter((j) => j.hari === activeHari);

    list.sort((a, b) => {
      if (activeHari === 'Semua') {
        const hDiff = (HARI_URUTAN[a.hari] || 99) - (HARI_URUTAN[b.hari] || 99);
        if (hDiff !== 0) return hDiff;
      }
      if (sortBy === 'kelas' || sortBy === 'mapel') {
        if (a.is_istirahat !== b.is_istirahat) return a.is_istirahat ? 1 : -1;
        const valA = sortBy === 'kelas' ? a.data_kelas?.nama_kelas || '' : a.data_mapel?.nama_mapel || '';
        const valB = sortBy === 'kelas' ? b.data_kelas?.nama_kelas || '' : b.data_mapel?.nama_mapel || '';
        const cmp = valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return cmp;
      }
      const timeDiff = getSortMinutes(a) - getSortMinutes(b);
      if (timeDiff !== 0) return timeDiff;
      const jamA = a.master_jam?.urutan || parseInt(a.jam_ke, 10) || 999;
      const jamB = b.master_jam?.urutan || parseInt(b.jam_ke, 10) || 999;
      if (jamA !== jamB) return jamA - jamB;
      return (a.data_kelas?.nama_kelas || '').localeCompare(
        b.data_kelas?.nama_kelas || '',
        undefined,
        { numeric: true, sensitivity: 'base' }
      );
    });

    return list;
  }, [jadwal, activeHari, sortBy]);

  const groupedVisibleDays = useMemo(() => {
    if (activeHari !== 'Semua') {
      return jadwalTampil.length > 0 ? [{ hari: activeHari, items: jadwalTampil }] : [];
    }
    return HARI_LIST.map((h) => ({
      hari: h,
      items: jadwalTampil.filter((item) => item.hari === h),
    })).filter((g) => g.items.length > 0);
  }, [jadwalTampil, activeHari]);

  const kbmVisible = jadwalTampil.filter((j) => !j.is_istirahat);
  const stats = {
    sesi: kbmVisible.length,
    kelas: new Set(kbmVisible.map((j) => j.kelas_id).filter(Boolean)).size,
    mapel: new Set(kbmVisible.map((j) => j.mapel_id).filter(Boolean)).size,
  };

  const hasActiveFilter = Boolean(
    (isOperator && selectedFilterGuru !== null) || selectedFilterKelas !== null || sortBy !== 'jam'
  );
  const selectedGuruName = selectedFilterGuru
    ? refGuru.find((g) => g.id === selectedFilterGuru)?.nama || currentUser?.nama
    : null;
  const selectedKelasName = selectedFilterKelas
    ? refKelas.find((k) => k.id === selectedFilterKelas)?.nama_kelas
    : null;

  const isSelectedPickerValue = (item: any) => {
    const map: Record<PickerType, any> = {
      filter: selectedFilterKelas,
      filterGuru: selectedFilterGuru,
      filterUrutan: sortBy,
      kelas: formData.kelas_id,
      mapel: formData.mapel_id,
      guru: formData.guru_id,
      master_jam: formData.master_jam_id,
    };
    return item.id === map[pickerModal.type];
  };

  const selectedMasterJam = refMasterJam.find((j) => j.id === formData.master_jam_id);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED HEADER SOLID #1E257F (Standar SKILL.md 4B — Bottom Tab tanpa Back Button) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Jadwal Mengajar
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {selectedGuruName
              ? `${selectedGuruName} • ${stats.sesi} sesi`
              : `Semua Guru • ${stats.sesi} sesi (${activeHari})`}
          </Text>
        </View>

        {isOperator && (
          <TouchableOpacity
            style={styles.headerActionBtn}
            onPress={openAddForm}
            activeOpacity={0.75}
            accessibilityLabel="Tambah jadwal mengajar"
          >
            <Plus size={16} color="#FFFFFF" />
            <Text style={styles.headerActionText}>Tambah</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 92 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* RINGKASAN KPI PUTIH BERSIH (Token Golden Ratio: 10 / 26 / 13) */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>SESI KBM</Text>
            <Text style={styles.kpiValuePrimary}>{stats.sesi}</Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {activeHari === 'Semua' ? 'Seluruh minggu' : `Hari ${activeHari}`}
            </Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>KELAS &amp; MAPEL</Text>
            <Text style={styles.kpiValueDark}>
              {stats.kelas} / {stats.mapel}
            </Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {stats.kelas} kelas • {stats.mapel} mapel
            </Text>
          </View>
        </View>

        {/* KARTU FILTER & TAB HARI (Touch target ≥ 42px Golden Ratio) */}
        <View style={styles.filterCard}>
          <View style={styles.filterControlsRow}>
            <TouchableOpacity
              style={[
                styles.filterSelectBtn,
                selectedFilterKelas !== null && styles.filterSelectBtnActive,
              ]}
              onPress={() =>
                setPickerModal({
                  visible: true,
                  type: 'filter',
                  items: [{ id: null, nama_kelas: 'Semua Kelas' }, ...refKelas],
                })
              }
              activeOpacity={0.75}
            >
              <BookOpen
                size={15}
                color={selectedFilterKelas !== null ? '#FFFFFF' : '#1E257F'}
              />
              <Text
                style={[
                  styles.filterSelectText,
                  selectedFilterKelas !== null && styles.filterSelectTextActive,
                ]}
                numberOfLines={1}
              >
                {selectedKelasName || 'Semua Kelas'}
              </Text>
              <ChevronDown
                size={15}
                color={selectedFilterKelas !== null ? '#FFFFFF' : '#64748B'}
              />
            </TouchableOpacity>

            {isOperator && (
              <TouchableOpacity
                style={[
                  styles.filterSelectBtn,
                  selectedFilterGuru !== null && styles.filterSelectBtnActive,
                ]}
                onPress={() =>
                  setPickerModal({
                    visible: true,
                    type: 'filterGuru',
                    items: [{ id: null, nama: 'Semua Guru' }, ...refGuru],
                  })
                }
                activeOpacity={0.75}
              >
                <User size={15} color={selectedFilterGuru !== null ? '#FFFFFF' : '#1E257F'} />
                <Text
                  style={[
                    styles.filterSelectText,
                    selectedFilterGuru !== null && styles.filterSelectTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {selectedGuruName || 'Semua Guru'}
                </Text>
                <ChevronDown
                  size={15}
                  color={selectedFilterGuru !== null ? '#FFFFFF' : '#64748B'}
                />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.filterSelectBtn}
              onPress={() =>
                setPickerModal({
                  visible: true,
                  type: 'filterUrutan',
                  items: [
                    { id: 'jam', label: 'Berdasarkan Jam' },
                    { id: 'kelas', label: 'Berdasarkan Kelas' },
                    { id: 'mapel', label: 'Berdasarkan Mata Pelajaran' },
                  ],
                })
              }
              activeOpacity={0.75}
            >
              <ArrowUpDown size={15} color="#1E257F" />
              <Text style={styles.filterSelectText} numberOfLines={1}>
                {SORT_LABELS[sortBy]}
              </Text>
            </TouchableOpacity>

            {hasActiveFilter && (
              <TouchableOpacity
                style={styles.resetChip}
                onPress={handleResetFilter}
                activeOpacity={0.75}
              >
                <RotateCcw size={14} color="#B91C1C" />
                <Text style={styles.resetChipText}>Reset</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.filterDivider} />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dayTabsRow}
          >
            {[...HARI_LIST, 'Semua'].map((hari) => {
              const active = activeHari === hari;
              const isToday = hari === hariIniOperasional;
              const count = hari === 'Semua' ? totalAllDaysKbm : dayCounts[hari] || 0;

              return (
                <TouchableOpacity
                  key={hari}
                  style={[styles.dayChip, active && styles.dayChipActive]}
                  onPress={() => setActiveHari(hari)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>
                    {hari}
                  </Text>
                  {isToday && (
                    <View style={styles.todayBadge}>
                      <Text style={styles.todayBadgeText}>Hari Ini</Text>
                    </View>
                  )}
                  <View style={[styles.dayCountBadge, active && styles.dayCountBadgeActive]}>
                    <Text style={[styles.dayCountText, active && styles.dayCountTextActive]}>
                      {count}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* ANIMATED SKELETON SHIMMER / EMPTY STATE / TIMELINE SECTION CARDS */}
        {loading && jadwal.length === 0 ? (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <Animated.View style={[styles.skeletonIcon, { opacity: skeletonAnim }]} />
              <Animated.View style={[styles.skeletonTitle, { opacity: skeletonAnim }]} />
            </View>
            {[1, 2, 3, 4].map((k) => (
              <Animated.View
                key={k}
                style={[styles.scheduleRow, k > 1 && styles.rowDivider, { opacity: skeletonAnim }]}
              >
                <View style={styles.skeletonSlot} />
                <View style={{ flex: 1, gap: GOLDEN.space.sm }}>
                  <View style={[styles.skeletonLine, { width: '72%' }]} />
                  <View style={[styles.skeletonLine, { width: '48%', height: 12 }]} />
                </View>
              </Animated.View>
            ))}
          </View>
        ) : groupedVisibleDays.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <CalendarDays size={26} color="#94A3B8" />
            </View>
            <Text style={styles.emptyTitle}>Tidak Ada Jadwal</Text>
            <Text style={styles.emptyDesc}>
              Belum ada jadwal mengajar{' '}
              {activeHari === 'Semua' ? 'sesuai filter saat ini' : `pada hari ${activeHari}`}.
            </Text>
            {hasActiveFilter && (
              <TouchableOpacity
                style={styles.emptyResetBtn}
                onPress={handleResetFilter}
                activeOpacity={0.8}
              >
                <RotateCcw size={15} color="#FFFFFF" />
                <Text style={styles.emptyResetText}>Reset Filter</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          groupedVisibleDays.map((group) => {
            const isToday = group.hari === hariIniOperasional;
            const kbmCount = group.items.filter((i) => !i.is_istirahat).length;

            return (
              <View key={group.hari} style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionHeaderLeft}>
                    <View style={styles.sectionIconBox}>
                      <CalendarDays size={18} color="#1E257F" />
                    </View>
                    <Text style={styles.sectionTitle} numberOfLines={1}>
                      Hari {group.hari}
                    </Text>
                    {isToday && (
                      <View style={styles.todayBadge}>
                        <Text style={styles.todayBadgeText}>Hari Ini</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.countPill}>
                    <Text style={styles.countPillText}>{kbmCount} Jam</Text>
                  </View>
                </View>

                <View>
                  {group.items.map((item, idx) => {
                    const isIstirahat = Boolean(item.is_istirahat);
                    const isOngoing =
                      !isIstirahat && isSlotOngoing(item, hariIniOperasional, nowMinutes);

                    return (
                      <View
                        key={item.id || idx}
                        style={[
                          styles.scheduleRow,
                          idx > 0 && styles.rowDivider,
                          isIstirahat && styles.scheduleRowIstirahat,
                          isOngoing && styles.scheduleRowOngoing,
                        ]}
                      >
                        <View
                          style={[
                            styles.slotBox,
                            isIstirahat && styles.slotBoxIstirahat,
                            isOngoing && styles.slotBoxOngoing,
                          ]}
                        >
                          {isIstirahat ? (
                            <Coffee size={18} color="#92400E" />
                          ) : (
                            <>
                              <Text
                                style={[
                                  styles.slotLabel,
                                  isOngoing && styles.slotTextOngoing,
                                ]}
                              >
                                JAM
                              </Text>
                              <Text
                                style={[styles.slotNum, isOngoing && styles.slotTextOngoing]}
                              >
                                {item.jam_ke}
                              </Text>
                            </>
                          )}
                        </View>

                        <View style={styles.rowContent}>
                          {isIstirahat ? (
                            <>
                              <Text style={styles.istirahatTitle}>Istirahat</Text>
                              <View style={styles.metaRow}>
                                <Clock size={13} color="#92400E" />
                                <Text style={styles.istirahatTime}>{formatWaktuSlot(item)}</Text>
                              </View>
                            </>
                          ) : (
                            <>
                              <View style={styles.titleBadgeRow}>
                                <Text style={styles.mapelTitle} numberOfLines={2}>
                                  {item.data_mapel?.nama_mapel || 'Mapel tidak diketahui'}
                                </Text>
                                {isOngoing && (
                                  <View style={styles.todayBadge}>
                                    <Text style={styles.todayBadgeText}>Berlangsung</Text>
                                  </View>
                                )}
                              </View>

                              <View style={styles.metaRow}>
                                <Clock size={13} color="#64748B" />
                                <Text style={styles.metaText}>{formatWaktuSlot(item)}</Text>
                              </View>

                              {isOperator && selectedFilterGuru === null && item.data_guru?.nama ? (
                                <View style={styles.metaRow}>
                                  <User size={13} color="#64748B" />
                                  <Text style={styles.metaText} numberOfLines={1}>
                                    {item.data_guru.nama}
                                  </Text>
                                </View>
                              ) : null}

                              <View style={styles.badgeRow}>
                                <View style={styles.kelasBadge}>
                                  <Text style={styles.kelasBadgeText}>
                                    Kelas {item.data_kelas?.nama_kelas || '-'}
                                  </Text>
                                </View>
                                <View style={styles.ruangRow}>
                                  <MapPin size={13} color="#64748B" />
                                  <Text style={styles.ruangText} numberOfLines={1}>
                                    {item.data_kelas?.data_ruang?.nama_ruang || '-'}
                                  </Text>
                                </View>
                              </View>
                            </>
                          )}
                        </View>

                        {isOperator && (
                          <View style={styles.actionCol}>
                            <TouchableOpacity
                              style={styles.actionEditBtn}
                              onPress={() => openEditForm(item)}
                              activeOpacity={0.75}
                              accessibilityLabel="Edit jadwal"
                            >
                              <Edit size={16} color="#1E257F" />
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.actionDelBtn}
                              onPress={() => handleDelete(item.id)}
                              activeOpacity={0.75}
                              accessibilityLabel="Hapus jadwal"
                            >
                              <Trash2 size={16} color="#B91C1C" />
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* BOTTOM SHEET FORM TAMBAH / EDIT JADWAL */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!saving) setModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetOverlay}
        >
          <View style={styles.sheetContainer}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {isEditing ? 'Edit Jadwal Mengajar' : 'Tambah Jadwal Mengajar'}
              </Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                disabled={saving}
                onPress={() => setModalVisible(false)}
                accessibilityLabel="Tutup"
              >
                <X color="#475569" size={20} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.sheetBody}
            >
              <Text style={styles.inputLabelFirst}>Hari</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {HARI_LIST.map((h) => {
                  const active = formData.hari === h;
                  return (
                    <TouchableOpacity
                      key={h}
                      disabled={saving}
                      style={[styles.formChip, active && styles.formChipActive]}
                      onPress={() => setFormData({ ...formData, hari: h })}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.formChipText, active && styles.formChipTextActive]}>
                        {h}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={styles.inputLabel}>Jam Pelajaran</Text>
              <View style={styles.jamRow}>
                <TouchableOpacity
                  style={[styles.pickerField, { flex: 1 }]}
                  disabled={saving}
                  onPress={() =>
                    setPickerModal({ visible: true, type: 'master_jam', items: refMasterJam })
                  }
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.pickerFieldText,
                      !formData.master_jam_id && styles.pickerPlaceholder,
                    ]}
                    numberOfLines={1}
                  >
                    {getLabel('master_jam', formData.master_jam_id)}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.jamSettingBtn}
                  disabled={saving}
                  onPress={() => {
                    setModalVisible(false);
                    router.push('/(guru-tabs)/master_jam' as any);
                  }}
                  activeOpacity={0.75}
                  accessibilityLabel="Kelola Master Jam Pelajaran"
                >
                  <Settings size={18} color="#1E257F" />
                </TouchableOpacity>
              </View>

              {selectedMasterJam?.is_istirahat ? (
                <View style={styles.istirahatNotice}>
                  <Coffee size={16} color="#92400E" />
                  <Text style={styles.istirahatNoticeText}>
                    Slot ini diatur sebagai Jam Istirahat. Kelas, Mapel, dan Guru tidak perlu
                    diisi.
                  </Text>
                </View>
              ) : selectedMasterJam ? (
                <>
                  <Text style={styles.inputLabel}>Kelas</Text>
                  <TouchableOpacity
                    style={styles.pickerField}
                    disabled={saving}
                    onPress={() => setPickerModal({ visible: true, type: 'kelas', items: refKelas })}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.pickerFieldText,
                        formData.kelas_id === null && styles.pickerPlaceholder,
                      ]}
                    >
                      {getLabel('kelas', formData.kelas_id)}
                    </Text>
                    <ChevronDown size={16} color="#64748B" />
                  </TouchableOpacity>

                  <Text style={styles.inputLabel}>Mata Pelajaran</Text>
                  <TouchableOpacity
                    style={styles.pickerField}
                    disabled={saving}
                    onPress={() => setPickerModal({ visible: true, type: 'mapel', items: refMapel })}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.pickerFieldText,
                        formData.mapel_id === null && styles.pickerPlaceholder,
                      ]}
                    >
                      {getLabel('mapel', formData.mapel_id)}
                    </Text>
                    <ChevronDown size={16} color="#64748B" />
                  </TouchableOpacity>

                  <Text style={styles.inputLabel}>Guru Pengampu</Text>
                  <TouchableOpacity
                    style={styles.pickerField}
                    disabled={saving || !isOperator}
                    onPress={() => {
                      if (isOperator) {
                        setPickerModal({ visible: true, type: 'guru', items: refGuru });
                      }
                    }}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.pickerFieldText,
                        formData.guru_id === null && styles.pickerPlaceholder,
                      ]}
                    >
                      {getLabel('guru', formData.guru_id)}
                    </Text>
                    <ChevronDown size={16} color="#64748B" />
                  </TouchableOpacity>
                </>
              ) : null}
            </ScrollView>

            <View style={[styles.sheetFooter, { paddingBottom: Math.max(insets.bottom, 16) }]}>
              <TouchableOpacity
                style={styles.cancelBtn}
                disabled={saving}
                onPress={() => setModalVisible(false)}
                activeOpacity={0.75}
              >
                <Text style={styles.cancelBtnText}>Batal</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.65 }]}
                disabled={saving}
                onPress={handleSave}
                activeOpacity={0.8}
              >
                {saving ? (
                  <>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text style={styles.saveBtnText}>Menyimpan...</Text>
                  </>
                ) : (
                  <>
                    <Save size={16} color="#FFFFFF" />
                    <Text style={styles.saveBtnText}>Simpan Jadwal</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* BOTTOM SHEET PICKER MODAL */}
      <Modal
        visible={pickerModal.visible}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerModal({ ...pickerModal, visible: false })}
      >
        <View style={styles.sheetOverlay}>
          <View style={[styles.sheetContainer, { maxHeight: '72%' }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{PICKER_TITLES[pickerModal.type]}</Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                onPress={() => setPickerModal({ ...pickerModal, visible: false })}
                accessibilityLabel="Tutup pilihan"
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: GOLDEN.space.md, paddingVertical: GOLDEN.space.sm }}
            >
              {pickerModal.items.map((item, idx) => {
                const selected = isSelectedPickerValue(item);
                const label =
                  item.label ||
                  item.nama_kelas ||
                  item.nama_mapel ||
                  item.nama ||
                  (item.nama_jam
                    ? `${item.nama_jam} (${item.waktu_mulai?.substring(0, 5)} - ${item.waktu_selesai?.substring(
                        0,
                        5
                      )})${item.is_istirahat ? ' • Istirahat' : ''}`
                    : '');

                return (
                  <TouchableOpacity
                    key={idx}
                    style={[
                      styles.pickerOptionRow,
                      idx > 0 && styles.rowDivider,
                      selected && styles.pickerOptionRowSelected,
                    ]}
                    activeOpacity={0.75}
                    onPress={() => {
                      if (pickerModal.type === 'filter') {
                        handleFilterKelasChange(item.id);
                      } else if (pickerModal.type === 'filterGuru') {
                        handleFilterGuruChange(item.id);
                      } else if (pickerModal.type === 'filterUrutan') {
                        setSortBy(item.id);
                      } else {
                        const newFormData: any = {
                          ...formData,
                          [`${pickerModal.type}_id`]: item.id,
                        };
                        if (pickerModal.type === 'kelas' || pickerModal.type === 'mapel') {
                          const kId = pickerModal.type === 'kelas' ? item.id : formData.kelas_id;
                          const mId = pickerModal.type === 'mapel' ? item.id : formData.mapel_id;
                          if (kId && mId) {
                            const pemb = refPembelajaran.find(
                              (p) => p.kelas_id == kId && p.mapel_id == mId
                            );
                            newFormData.guru_id = pemb?.guru_id ?? (isOperator ? null : formData.guru_id);
                          }
                        }
                        setFormData(newFormData);
                      }
                      setPickerModal({ ...pickerModal, visible: false });
                    }}
                  >
                    <Text
                      style={[styles.pickerOptionText, selected && styles.pickerOptionTextSelected]}
                    >
                      {label}
                    </Text>
                    {selected && <Check size={17} color="#1E257F" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={[styles.sheetFooter, { paddingBottom: Math.max(insets.bottom, 16) }]}>
              <TouchableOpacity
                style={[styles.cancelBtn, { flex: 1 }]}
                onPress={() => setPickerModal({ ...pickerModal, visible: false })}
                activeOpacity={0.75}
              >
                <Text style={styles.cancelBtnText}>Tutup</Text>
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
    paddingHorizontal: GOLDEN.space.md,
    paddingBottom: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: GOLDEN.space.sm,
  },
  headerTextWrap: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: GOLDEN.text.md, lineHeight: GOLDEN.leading.md, fontWeight: '700', color: '#FFFFFF' },
  headerSubtitle: { fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#E0E7FF', marginTop: 2 },
  headerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
  },
  headerActionText: { color: '#FFFFFF', fontSize: GOLDEN.text.sm, fontWeight: '700' },

  scrollView: { flex: 1 },
  scrollContent: { padding: GOLDEN.space.md, gap: GOLDEN.space.md },

  kpiRow: { flexDirection: 'row', gap: GOLDEN.space.sm },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  kpiLabel: {
    fontSize: GOLDEN.text.xs,
    lineHeight: GOLDEN.leading.xs,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.4,
  },
  kpiValuePrimary: {
    fontSize: GOLDEN.text.lg,
    lineHeight: GOLDEN.leading.lg,
    fontWeight: '800',
    color: '#1E257F',
    marginTop: GOLDEN.space.xs,
    fontVariant: ['tabular-nums'],
  },
  kpiValueDark: {
    fontSize: GOLDEN.text.lg,
    lineHeight: GOLDEN.leading.lg,
    fontWeight: '800',
    color: '#1A1818',
    marginTop: GOLDEN.space.xs,
    fontVariant: ['tabular-nums'],
  },
  kpiSub: { fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#64748B', marginTop: GOLDEN.space['2xs'] },

  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: GOLDEN.space.sm,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  filterControlsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: GOLDEN.space.sm },
  filterSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
    maxWidth: '100%',
  },
  filterSelectBtnActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  filterSelectText: { fontSize: GOLDEN.text.sm, fontWeight: '600', color: '#1A1818', flexShrink: 1 },
  filterSelectTextActive: { color: '#FFFFFF' },
  resetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
  },
  resetChipText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#B91C1C' },
  filterDivider: { height: 1, backgroundColor: '#F1F5F9' },
  dayTabsRow: { flexDirection: 'row', gap: GOLDEN.space.sm, paddingVertical: 2 },
  dayChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  dayChipActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  dayChipText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#475569' },
  dayChipTextActive: { color: '#FFFFFF' },
  todayBadge: {
    backgroundColor: '#84D43F',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: 2,
    borderRadius: GOLDEN.radius.pill,
  },
  todayBadgeText: { fontSize: GOLDEN.text.xs, fontWeight: '800', color: '#1E257F' },
  dayCountBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: GOLDEN.space.xs,
    paddingVertical: 2,
    borderRadius: GOLDEN.radius.pill,
  },
  dayCountBadgeActive: { backgroundColor: 'rgba(255,255,255,0.2)' },
  dayCountText: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#475569', fontVariant: ['tabular-nums'] },
  dayCountTextActive: { color: '#FFFFFF' },

  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.sm,
    gap: GOLDEN.space.sm,
  },
  sectionHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    minWidth: 0,
  },
  sectionIconBox: {
    width: 38,
    height: 38,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1E257F' },
  countPill: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space['2xs'],
    borderRadius: GOLDEN.radius.pill,
  },
  countPillText: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#1E257F' },

  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    gap: GOLDEN.space.md,
    backgroundColor: '#FFFFFF',
  },
  scheduleRowIstirahat: { backgroundColor: '#FFFBEB' },
  scheduleRowOngoing: { backgroundColor: '#F5F6FF' },
  rowDivider: { borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  slotBox: {
    width: 54,
    height: 54,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotBoxIstirahat: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A' },
  slotBoxOngoing: { backgroundColor: '#1E257F' },
  slotLabel: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#1E257F', opacity: 0.78 },
  slotNum: { fontSize: GOLDEN.text.base, fontWeight: '800', color: '#1E257F', fontVariant: ['tabular-nums'] },
  slotTextOngoing: { color: '#FFFFFF' },

  rowContent: { flex: 1, minWidth: 0, gap: GOLDEN.space.xs },
  titleBadgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: GOLDEN.space.xs },
  mapelTitle: { fontSize: GOLDEN.text.base, lineHeight: GOLDEN.leading.base, fontWeight: '700', color: '#1A1818' },
  istirahatTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#92400E' },
  istirahatTime: { fontSize: GOLDEN.text.sm, fontWeight: '600', color: '#92400E', fontVariant: ['tabular-nums'] },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: GOLDEN.space.xs },
  metaText: { fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#64748B', fontWeight: '500', flexShrink: 1 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: GOLDEN.space.sm, marginTop: 2 },
  kelasBadge: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: GOLDEN.space.sm,
    paddingVertical: GOLDEN.space['2xs'],
    borderRadius: GOLDEN.radius.pill,
  },
  kelasBadgeText: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#1E257F' },
  ruangRow: { flexDirection: 'row', alignItems: 'center', gap: GOLDEN.space['2xs'], flexShrink: 1 },
  ruangText: { fontSize: GOLDEN.text.sm, color: '#64748B', fontWeight: '500' },

  actionCol: { gap: GOLDEN.space.xs },
  actionEditBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionDelBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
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
    gap: GOLDEN.space.sm,
  },
  emptyIconWrap: {
    width: 54,
    height: 54,
    borderRadius: GOLDEN.radius.lg,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1A1818' },
  emptyDesc: { fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#64748B', textAlign: 'center' },
  emptyResetBtn: {
    marginTop: GOLDEN.space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.xs,
    backgroundColor: '#1E257F',
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
  },
  emptyResetText: { color: '#FFFFFF', fontSize: GOLDEN.text.sm, fontWeight: '700' },

  skeletonIcon: { width: 38, height: 38, borderRadius: GOLDEN.radius.md, backgroundColor: '#E2E8F0' },
  skeletonTitle: { width: 120, height: 16, borderRadius: GOLDEN.radius.sm, backgroundColor: '#E2E8F0' },
  skeletonSlot: { width: 54, height: 54, borderRadius: GOLDEN.radius.md, backgroundColor: '#E2E8F0' },
  skeletonLine: { height: 16, borderRadius: GOLDEN.radius.sm, backgroundColor: '#E2E8F0' },

  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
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
    paddingHorizontal: GOLDEN.space.md,
    paddingVertical: GOLDEN.space.md,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8F9FA',
  },
  sheetTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1E257F' },
  sheetCloseBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: { padding: GOLDEN.space.md, paddingBottom: GOLDEN.space.lg },
  sheetFooter: {
    flexDirection: 'row',
    gap: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.md,
    paddingTop: GOLDEN.space.sm,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  inputLabelFirst: {
    fontSize: GOLDEN.text.xs,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: GOLDEN.space.xs,
  },
  inputLabel: {
    fontSize: GOLDEN.text.xs,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: GOLDEN.space.xs,
    marginTop: GOLDEN.space.md,
  },
  chipRow: { flexDirection: 'row', gap: GOLDEN.space.sm, paddingBottom: 4 },
  formChip: {
    paddingHorizontal: GOLDEN.space.md,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    justifyContent: 'center',
  },
  formChipActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  formChipText: { fontSize: GOLDEN.text.sm, fontWeight: '600', color: '#475569' },
  formChipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  jamRow: { flexDirection: 'row', alignItems: 'center', gap: GOLDEN.space.sm },
  pickerField: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: GOLDEN.space.md,
    backgroundColor: '#F9FAFB',
    gap: GOLDEN.space.sm,
  },
  pickerFieldText: { fontSize: GOLDEN.text.sm, fontWeight: '600', color: '#1A1818', flex: 1 },
  pickerPlaceholder: { color: '#94A3B8', fontWeight: '500' },
  jamSettingBtn: {
    width: 46,
    height: 46,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  istirahatNotice: {
    marginTop: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: GOLDEN.radius.md,
    padding: GOLDEN.space.md,
  },
  istirahatNoticeText: { flex: 1, fontSize: GOLDEN.text.sm, lineHeight: GOLDEN.leading.sm, color: '#92400E' },
  cancelBtn: {
    flex: 0.9,
    minHeight: 46,
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#475569' },
  saveBtn: {
    flex: 1.5,
    minHeight: 46,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: GOLDEN.space.sm,
  },
  saveBtnText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#FFFFFF' },

  pickerOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingVertical: GOLDEN.space.sm,
    paddingHorizontal: GOLDEN.space.sm,
    borderRadius: GOLDEN.radius.md,
  },
  pickerOptionRowSelected: { backgroundColor: '#ECEEFF' },
  pickerOptionText: { fontSize: GOLDEN.text.sm, color: '#1A1818', fontWeight: '500', flex: 1 },
  pickerOptionTextSelected: { color: '#1E257F', fontWeight: '700' },
});
