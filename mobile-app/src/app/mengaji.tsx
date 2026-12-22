import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  Platform,
  DeviceEventEmitter,
  ToastAndroid,
  RefreshControl,
  StatusBar,
  Animated,
  useWindowDimensions,
  Keyboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../services/supabaseClient';
import {
  BookOpen,
  Plus,
  Edit3,
  Trash2,
  Users,
  ChevronLeft,
  X,
  Search,
  Check,
  Save,
  MapPin,
  UserCheck,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { Picker } from '@react-native-picker/picker';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

type FormState = {
  nama_kelas: string;
  tingkat: string;
  guru_pengajar: string;
  ruang_id: string;
};

const EMPTY_FORM: FormState = {
  nama_kelas: '',
  tingkat: '',
  guru_pengajar: '',
  ruang_id: '',
};

export default function KelasMengajiScreen() {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { keyboardHeight, isKeyboardVisible } = useKeyboardInset();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;
  const formScrollRef = useRef<ScrollView>(null);

  const [dataKelas, setDataKelas] = useState<any[]>([]);
  const [activeSiswaSummary, setActiveSiswaSummary] = useState<any[]>([]);
  const [ruangList, setRuangList] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<any>(null);

  // Filter & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTingkat, setFilterTingkat] = useState('semua');

  // Bottom Sheet Form Kelas
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingData, setEditingData] = useState<any>(null);
  const [formData, setFormData] = useState<FormState>(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);

  // Full Modal Anggota Kelas
  const [isAnggotaOpen, setIsAnggotaOpen] = useState(false);
  const [selectedKelas, setSelectedKelas] = useState<any>(null);
  const [dataSiswa, setDataSiswa] = useState<any[]>([]);
  const [loadingAnggota, setLoadingAnggota] = useState(false);
  const [searchSiswa, setSearchSiswa] = useState('');
  const [filterKelompok, setFilterKelompok] = useState<'semua' | 'belum' | 'ini'>('semua');
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [isSavingAnggota, setIsSavingAnggota] = useState(false);

  const KEYBOARD_BREATHING = GOLDEN.space.md;
  const sheetMaxHeight = Math.max(
    260,
    windowHeight - keyboardHeight - (isKeyboardVisible ? insets.top : Math.round(windowHeight * 0.1))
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

  const fetchAll = async (isPull = false) => {
    if (isPull) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const [kelasRes, siswaRes, ruangRes] = await Promise.all([
        supabase
          .from('data_kelas_mengaji')
          .select('*, data_ruang(nama_ruang)')
          .order('nama_kelas', { ascending: true }),
        supabase
          .from('data_siswa')
          .select('id, kelas_mengaji')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa'),
        supabase.from('data_ruang').select('id, nama_ruang').order('nama_ruang'),
      ]);

      if (kelasRes.error) throw kelasRes.error;
      setDataKelas(kelasRes.data || []);

      if (!siswaRes.error && Array.isArray(siswaRes.data)) {
        setActiveSiswaSummary(siswaRes.data);
      }
      if (!ruangRes.error && Array.isArray(ruangRes.data)) {
        setRuangList(ruangRes.data);
      }
    } catch (e: any) {
      Alert.alert('Gagal Memuat', e?.message || 'Gagal mengambil data kelas mengaji.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAll(false);
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchAll(true);
    });
    return () => listener.remove();
  }, []);

  const memberCountByKelas = useMemo(() => {
    const map = new Map<string, number>();
    activeSiswaSummary.forEach((s) => {
      const key = String(s.kelas_mengaji || '').trim();
      if (!key) return;
      map.set(key, (map.get(key) || 0) + 1);
    });
    return map;
  }, [activeSiswaSummary]);

  const kpiStats = useMemo(() => {
    const assigned = activeSiswaSummary.filter((s) =>
      Boolean(String(s.kelas_mengaji || '').trim())
    ).length;
    const unassigned = Math.max(0, activeSiswaSummary.length - assigned);
    return {
      totalKelas: dataKelas.length,
      assigned,
      unassigned,
      totalAktif: activeSiswaSummary.length,
    };
  }, [dataKelas.length, activeSiswaSummary]);

  const tingkatOptions = useMemo(() => {
    const vals = new Set<string>();
    dataKelas.forEach((k) => {
      if (k.tingkat !== null && k.tingkat !== undefined && String(k.tingkat) !== '') {
        vals.add(String(k.tingkat));
      }
    });
    return Array.from(vals).sort((a, b) => Number(a) - Number(b));
  }, [dataKelas]);

  const filteredKelas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataKelas.filter((item) => {
      if (filterTingkat !== 'semua' && String(item.tingkat ?? '') !== filterTingkat) {
        return false;
      }
      if (!q) return true;
      return (
        String(item.nama_kelas || '').toLowerCase().includes(q) ||
        String(item.guru_pengajar || '').toLowerCase().includes(q) ||
        String(item.data_ruang?.nama_ruang || '').toLowerCase().includes(q)
      );
    });
  }, [dataKelas, searchQuery, filterTingkat]);

  // --- CRUD KELAS ---
  const openAddForm = () => {
    setEditingData(null);
    setFormData(EMPTY_FORM);
    setIsFormOpen(true);
  };

  const openEditForm = (item: any) => {
    setEditingData(item);
    setFormData({
      nama_kelas: item.nama_kelas || '',
      tingkat:
        item.tingkat !== null && item.tingkat !== undefined ? String(item.tingkat) : '',
      guru_pengajar: item.guru_pengajar || '',
      ruang_id:
        item.ruang_id !== null && item.ruang_id !== undefined ? String(item.ruang_id) : '',
    });
    setIsFormOpen(true);
  };

  const handleDelete = (item: any) => {
    const count = memberCountByKelas.get(item.nama_kelas) || 0;
    const msg =
      count > 0
        ? `${getSapaanPegawai()} yakin ingin menghapus kelas ${item.nama_kelas}? Saat ini terdapat ${count} santri aktif pada kelompok ini.`
        : `${getSapaanPegawai()} yakin ingin menghapus kelas ${item.nama_kelas}?`;

    Alert.alert('Hapus Kelas Mengaji?', msg, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          setBusyDeleteId(item.id);
          try {
            const { data, error } = await supabase
              .from('data_kelas_mengaji')
              .delete()
              .eq('id', item.id)
              .select();
            if (error) throw error;
            if (!data || data.length === 0) {
              throw new Error('Data tidak terhapus (periksa izin akses RLS).');
            }
            Alert.alert('Terhapus', 'Kelas mengaji berhasil dihapus.');
            fetchAll(true);
          } catch (e: any) {
            Alert.alert('Gagal Menghapus', e?.message || 'Terjadi kesalahan saat menghapus kelas.');
          } finally {
            setBusyDeleteId(null);
          }
        },
      },
    ]);
  };

  const saveForm = async () => {
    const namaTrimmed = formData.nama_kelas.trim();
    if (!namaTrimmed) {
      Alert.alert('Data Belum Lengkap', 'Nama kelas mengaji wajib diisi.');
      return;
    }

    const parsedTingkat = formData.tingkat.trim() === '' ? null : parseInt(formData.tingkat, 10);
    const parsedRuangId = formData.ruang_id === '' ? null : Number(formData.ruang_id);

    const payload = {
      nama_kelas: namaTrimmed,
      tingkat: Number.isFinite(parsedTingkat) ? parsedTingkat : null,
      guru_pengajar: formData.guru_pengajar.trim() || null,
      ruang_id: Number.isFinite(parsedRuangId) ? parsedRuangId : null,
    };

    setIsSaving(true);
    try {
      if (editingData?.id) {
        const { error } = await supabase
          .from('data_kelas_mengaji')
          .update(payload)
          .eq('id', editingData.id);
        if (error) throw error;

        if (editingData.nama_kelas && editingData.nama_kelas !== namaTrimmed) {
          const { error: syncErr } = await supabase
            .from('data_siswa')
            .update({ kelas_mengaji: namaTrimmed })
            .eq('kelas_mengaji', editingData.nama_kelas);
          if (syncErr) throw syncErr;
        }
      } else {
        const { error } = await supabase.from('data_kelas_mengaji').insert([payload]);
        if (error) throw error;
      }

      Keyboard.dismiss();
      setIsFormOpen(false);
      await fetchAll(true);
      Alert.alert(
        'Berhasil',
        editingData ? 'Data kelas mengaji berhasil diperbarui.' : 'Kelas mengaji baru ditambahkan.'
      );
    } catch (e: any) {
      const isDuplicate = String(e?.code || '') === '23505';
      Alert.alert(
        'Gagal Menyimpan',
        isDuplicate
          ? `Nama kelas "${namaTrimmed}" sudah terdaftar. Gunakan nama lain.`
          : e?.message || 'Terjadi kesalahan saat menyimpan data.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  // --- ANGGOTA KELAS ---
  const openAnggota = async (kelas: any) => {
    setSelectedKelas(kelas);
    setSearchSiswa('');
    setFilterKelompok('semua');
    setIsAnggotaOpen(true);
    setLoadingAnggota(true);

    try {
      const { data, error } = await supabase
        .from('data_siswa')
        .select('id, nama, nipd, kelas, kelas_mengaji, status_keaktifan')
        .eq('status_keaktifan', 'Aktif')
        .neq('kelas', 'Calon Siswa')
        .order('nama', { ascending: true });

      if (error) throw error;
      const rows = data || [];
      setDataSiswa(rows);

      const initial = new Set<string>();
      rows.forEach((s) => {
        if (s.kelas_mengaji === kelas.nama_kelas) initial.add(String(s.id));
      });
      setCheckedKeys(initial);
    } catch (e: any) {
      Alert.alert('Gagal Memuat', e?.message || 'Gagal memuat data siswa aktif.');
    } finally {
      setLoadingAnggota(false);
    }
  };

  const toggleAnggota = (id: any) => {
    if (isSavingAnggota) return;
    const key = String(id);
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const saveAnggota = async () => {
    if (!selectedKelas) return;
    setIsSavingAnggota(true);
    try {
      const currentMembers = dataSiswa.filter(
        (s) => s.kelas_mengaji === selectedKelas.nama_kelas
      );
      const currentKeys = new Set(currentMembers.map((s) => String(s.id)));

      const toAddIds = dataSiswa
        .filter((s) => checkedKeys.has(String(s.id)) && !currentKeys.has(String(s.id)))
        .map((s) => s.id);
      const toRemoveIds = currentMembers
        .filter((s) => !checkedKeys.has(String(s.id)))
        .map((s) => s.id);

      const tasks = [];
      if (toAddIds.length > 0) {
        tasks.push(
          supabase
            .from('data_siswa')
            .update({ kelas_mengaji: selectedKelas.nama_kelas })
            .in('id', toAddIds)
        );
      }
      if (toRemoveIds.length > 0) {
        tasks.push(
          supabase.from('data_siswa').update({ kelas_mengaji: null }).in('id', toRemoveIds)
        );
      }

      if (tasks.length > 0) {
        const results = await Promise.all(tasks);
        for (const res of results) {
          if (res.error) throw res.error;
        }
      }

      Keyboard.dismiss();
      setIsAnggotaOpen(false);
      await fetchAll(true);
      Alert.alert('Berhasil', `Anggota kelas "${selectedKelas.nama_kelas}" berhasil diperbarui.`);
    } catch (e: any) {
      Alert.alert('Gagal Menyimpan', e?.message || 'Gagal memperbarui anggota kelas.');
    } finally {
      setIsSavingAnggota(false);
    }
  };

  const filteredSiswa = useMemo(() => {
    const q = searchSiswa.trim().toLowerCase();
    return dataSiswa
      .filter((s) => {
        if (filterKelompok === 'belum' && s.kelas_mengaji) return false;
        if (filterKelompok === 'ini' && !checkedKeys.has(String(s.id))) return false;
        if (!q) return true;
        return (
          String(s.nama || '').toLowerCase().includes(q) ||
          String(s.nipd || '').toLowerCase().includes(q) ||
          String(s.kelas || '').toLowerCase().includes(q) ||
          String(s.kelas_mengaji || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aChecked = checkedKeys.has(String(a.id)) ? -1 : 1;
        const bChecked = checkedKeys.has(String(b.id)) ? -1 : 1;
        if (aChecked !== bChecked) return aChecked - bChecked;
        return String(a.nama || '').localeCompare(String(b.nama || ''), 'id');
      });
  }, [dataSiswa, searchSiswa, filterKelompok, checkedKeys]);

  const renderListHeader = () => (
    <View style={styles.topStack}>
      {/* KPI Seragam Putih */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>KELOMPOK</Text>
          <Text style={[styles.kpiValue, { color: '#1E257F' }]}>{kpiStats.totalKelas}</Text>
          <Text style={styles.kpiSub}>Rombel mengaji</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>DITEMPATKAN</Text>
          <Text style={[styles.kpiValue, { color: '#047857' }]}>{kpiStats.assigned}</Text>
          <Text style={styles.kpiSub}>Dari {kpiStats.totalAktif} santri</Text>
        </View>
      </View>

      <View style={styles.kpiCardFull}>
        <Text style={styles.kpiLabel}>SANTRI BELUM DITEMPATKAN</Text>
        <Text
          style={[
            styles.kpiValue,
            { color: kpiStats.unassigned > 0 ? '#92400E' : '#1A1818' },
          ]}
        >
          {kpiStats.unassigned} Santri
        </Text>
        <Text style={styles.kpiSub}>
          {kpiStats.unassigned > 0
            ? 'Ketuk tombol Anggota pada kartu kelas untuk menambahkan'
            : 'Seluruh santri aktif sudah memiliki kelompok mengaji'}
        </Text>
      </View>

      {/* Kartu Pencarian & Filter */}
      <View style={styles.filterCard}>
        <View style={styles.searchBox}>
          <Search size={16} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama kelas, pengajar, atau ruang..."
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

        {tingkatOptions.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            <TouchableOpacity
              style={[styles.chipBtn, filterTingkat === 'semua' && styles.chipBtnActive]}
              onPress={() => setFilterTingkat('semua')}
              activeOpacity={0.8}
            >
              <Text
                style={[styles.chipText, filterTingkat === 'semua' && styles.chipTextActive]}
              >
                Semua Tingkat
              </Text>
            </TouchableOpacity>
            {tingkatOptions.map((t) => {
              const active = filterTingkat === t;
              return (
                <TouchableOpacity
                  key={t}
                  style={[styles.chipBtn, active && styles.chipBtnActive]}
                  onPress={() => setFilterTingkat(t)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    Tingkat {t}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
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

      {/* Fixed Solid #1E257F Header */}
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
            Kelas Mengaji
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Kelola kelompok, pengajar &amp; santri aktif
          </Text>
        </View>

        <TouchableOpacity
          onPress={openAddForm}
          style={styles.headerBtn}
          activeOpacity={0.8}
          accessibilityLabel="Tambah kelas mengaji"
        >
          <Plus size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <FlatList
        data={isLoading ? [] : filteredKelas}
        keyExtractor={(item) => String(item.id ?? item.nama_kelas)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 28 + keyboardHeight },
        ]}
        ListHeaderComponent={renderListHeader()}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => fetchAll(true)}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        ListEmptyComponent={
          !isLoading ? (
            <View style={styles.emptyCard}>
              <BookOpen size={38} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>
                {dataKelas.length === 0 ? 'Belum Ada Kelas Mengaji' : 'Tidak Ada Kelas Cocok'}
              </Text>
              <Text style={styles.emptySub}>
                {dataKelas.length === 0
                  ? 'Ketuk tombol + di kanan atas untuk membuat kelompok mengaji baru.'
                  : 'Coba ubah kata kunci pencarian atau filter tingkat.'}
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const count = memberCountByKelas.get(item.nama_kelas) || 0;
          const isDeleting = busyDeleteId === item.id;
          return (
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardIconBox}>
                  <BookOpen size={20} color="#1E257F" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{item.nama_kelas}</Text>
                  <View style={styles.metaInline}>
                    <UserCheck size={13} color="#64748B" />
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      {item.guru_pengajar || 'Pengajar belum diatur'}
                    </Text>
                  </View>
                </View>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>{count} Santri</Text>
                </View>
              </View>

              <View style={styles.detailStrip}>
                <View style={styles.detailCell}>
                  <Text style={styles.detailLabel}>TINGKAT</Text>
                  <Text style={styles.detailValue}>
                    {item.tingkat ? `Tingkat ${item.tingkat}` : '-'}
                  </Text>
                </View>
                <View style={styles.detailDivider} />
                <View style={styles.detailCell}>
                  <Text style={styles.detailLabel}>RUANGAN</Text>
                  <View style={styles.metaInline}>
                    <MapPin size={12} color="#64748B" />
                    <Text style={styles.detailValue} numberOfLines={1}>
                      {item.data_ruang?.nama_ruang || '-'}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.cardFooterRow}>
                <TouchableOpacity
                  style={styles.btnAnggota}
                  onPress={() => openAnggota(item)}
                  disabled={isDeleting}
                  activeOpacity={0.8}
                >
                  <Users size={16} color="#1E257F" />
                  <Text style={styles.btnAnggotaText}>Atur Anggota ({count})</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.iconBtnPrimary}
                  onPress={() => openEditForm(item)}
                  disabled={isDeleting}
                  activeOpacity={0.75}
                  accessibilityLabel={`Edit ${item.nama_kelas}`}
                >
                  <Edit3 size={16} color="#1E257F" />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.iconBtnDanger}
                  onPress={() => handleDelete(item)}
                  disabled={isDeleting}
                  activeOpacity={0.75}
                  accessibilityLabel={`Hapus ${item.nama_kelas}`}
                >
                  {isDeleting ? (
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

      {/* ================= BOTTOM SHEET FORM TAMBAH / EDIT KELAS ================= */}
      <Modal
        visible={isFormOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !isSaving && setIsFormOpen(false)}
      >
        <View style={[styles.sheetBackdrop, { paddingBottom: keyboardHeight }]}>
          <View style={[styles.sheetCard, { maxHeight: sheetMaxHeight }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {editingData ? 'Edit Kelas Mengaji' : 'Tambah Kelas Mengaji'}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  if (isSaving) return;
                  Keyboard.dismiss();
                  setIsFormOpen(false);
                }}
                disabled={isSaving}
                style={styles.sheetCloseBtn}
                hitSlop={8}
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={formScrollRef}
              style={styles.sheetBody}
              contentContainerStyle={{ gap: 14, paddingBottom: KEYBOARD_BREATHING + 10 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <View>
                <Text style={styles.fieldLabel}>Nama Kelas Mengaji *</Text>
                <TextInput
                  style={styles.textInput}
                  editable={!isSaving}
                  value={formData.nama_kelas}
                  onChangeText={(t) => setFormData((prev) => ({ ...prev, nama_kelas: t }))}
                  placeholder="Contoh: Tahsin A, Iqro 2"
                  placeholderTextColor="#94A3B8"
                />
                {editingData?.nama_kelas &&
                  formData.nama_kelas.trim() &&
                  formData.nama_kelas.trim() !== editingData.nama_kelas && (
                    <View style={styles.warnInline}>
                      <Text style={styles.warnInlineText}>
                        Santri pada {editingData.nama_kelas} akan otomatis ikut dipindahkan ke{' '}
                        {formData.nama_kelas.trim()}.
                      </Text>
                    </View>
                  )}
              </View>

              <View>
                <Text style={styles.fieldLabel}>Tingkat (Angka)</Text>
                <TextInput
                  style={styles.textInput}
                  editable={!isSaving}
                  value={formData.tingkat}
                  onChangeText={(t) => setFormData((prev) => ({ ...prev, tingkat: t }))}
                  placeholder="Contoh: 1"
                  placeholderTextColor="#94A3B8"
                  keyboardType="numeric"
                />
              </View>

              <View>
                <Text style={styles.fieldLabel}>Guru Pengajar (Ustadz/Ustadzah)</Text>
                <TextInput
                  style={styles.textInput}
                  editable={!isSaving}
                  value={formData.guru_pengajar}
                  onChangeText={(t) => setFormData((prev) => ({ ...prev, guru_pengajar: t }))}
                  placeholder="Contoh: Ustadz Ahmad"
                  placeholderTextColor="#94A3B8"
                  onFocus={() =>
                    setTimeout(() => formScrollRef.current?.scrollToEnd({ animated: true }), 120)
                  }
                />
              </View>

              <View>
                <Text style={styles.fieldLabel}>Ruang Kelas</Text>
                <View style={styles.pickerWrap}>
                  <Picker
                    enabled={!isSaving}
                    selectedValue={formData.ruang_id}
                    onValueChange={(v) => setFormData((prev) => ({ ...prev, ruang_id: String(v) }))}
                  >
                    <Picker.Item label="-- Pilih Ruang --" value="" />
                    {ruangList.map((r) => (
                      <Picker.Item key={r.id} label={r.nama_ruang} value={String(r.id)} />
                    ))}
                  </Picker>
                </View>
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
                disabled={isSaving}
                onPress={() => {
                  Keyboard.dismiss();
                  setIsFormOpen(false);
                }}
              >
                <Text style={styles.sheetCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sheetPrimaryBtn, isSaving && { opacity: 0.65 }]}
                onPress={saveForm}
                disabled={isSaving}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Save size={16} color="#FFFFFF" />
                )}
                <Text style={styles.sheetPrimaryText}>
                  {isSaving ? 'Menyimpan...' : 'Simpan Kelas'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ================= MODAL FULL SCREEN ANGGOTA KELAS ================= */}
      <Modal
        visible={isAnggotaOpen}
        animationType="slide"
        onRequestClose={() => !isSavingAnggota && setIsAnggotaOpen(false)}
      >
        <View style={styles.anggotaContainer}>
          <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
            <TouchableOpacity
              onPress={() => {
                if (isSavingAnggota) return;
                Keyboard.dismiss();
                setIsAnggotaOpen(false);
              }}
              style={styles.headerBtn}
              hitSlop={8}
              accessibilityLabel="Tutup"
            >
              <X size={22} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={styles.headerTextWrap}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                Anggota: {selectedKelas?.nama_kelas}
              </Text>
              <Text style={styles.headerSubtitle}>
                {checkedKeys.size} santri dipilih untuk kelompok ini
              </Text>
            </View>
          </View>

          <View style={styles.anggotaTools}>
            <View style={styles.searchBox}>
              <Search size={16} color="#94A3B8" />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari nama, NIPD, atau kelas..."
                placeholderTextColor="#94A3B8"
                value={searchSiswa}
                onChangeText={setSearchSiswa}
              />
              {searchSiswa.length > 0 && (
                <TouchableOpacity onPress={() => setSearchSiswa('')} hitSlop={8}>
                  <X size={16} color="#64748B" />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.anggotaFilterRow}>
              {[
                { id: 'semua', label: 'Semua' },
                { id: 'ini', label: `Dipilih (${checkedKeys.size})` },
                { id: 'belum', label: 'Belum Ada' },
              ].map((tab) => {
                const active = filterKelompok === tab.id;
                return (
                  <TouchableOpacity
                    key={tab.id}
                    style={[styles.chipBtn, { flex: 1 }, active && styles.chipBtnActive]}
                    onPress={() => setFilterKelompok(tab.id as any)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {loadingAnggota ? (
            <View style={[styles.skeletonStack, { padding: GOLDEN.space.md }]}>
              {[1, 2, 3, 4, 5].map((idx) => (
                <Animated.View
                  key={idx}
                  style={[styles.skeletonRow, { opacity: skeletonAnim }]}
                />
              ))}
            </View>
          ) : (
            <FlatList
              data={filteredSiswa}
              keyExtractor={(s) => String(s.id)}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={[
                styles.anggotaListContent,
                { paddingBottom: 16 + keyboardHeight },
              ]}
              ListEmptyComponent={
                <View style={styles.emptyCard}>
                  <Users size={34} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>Siswa Tidak Ditemukan</Text>
                  <Text style={styles.emptySub}>Coba ubah kata kunci atau filter kelompok.</Text>
                </View>
              }
              renderItem={({ item: s }) => {
                const isChecked = checkedKeys.has(String(s.id));
                const isCurrent = s.kelas_mengaji === selectedKelas?.nama_kelas;
                const isOther = Boolean(s.kelas_mengaji) && !isCurrent;
                return (
                  <TouchableOpacity
                    style={[styles.anggotaRow, isChecked && styles.anggotaRowChecked]}
                    onPress={() => toggleAnggota(s.id)}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.checkboxBox, isChecked && styles.checkboxBoxChecked]}>
                      {isChecked && <Check size={14} color="#FFFFFF" strokeWidth={3} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.anggotaName} numberOfLines={1}>
                        {s.nama}
                      </Text>
                      <Text style={styles.anggotaMeta} numberOfLines={1}>
                        {s.nipd || '-'} • Kelas {s.kelas || '-'}
                      </Text>
                    </View>
                    {isCurrent ? (
                      <View style={styles.pillCurrent}>
                        <Text style={styles.pillCurrentText}>Ini</Text>
                      </View>
                    ) : isOther ? (
                      <View style={styles.pillOther}>
                        <Text style={styles.pillOtherText} numberOfLines={1}>
                          {s.kelas_mengaji}
                        </Text>
                      </View>
                    ) : null}
                  </TouchableOpacity>
                );
              }}
            />
          )}

          <View
            style={[
              styles.anggotaFooter,
              {
                paddingBottom: isKeyboardVisible
                  ? KEYBOARD_BREATHING
                  : Math.max(insets.bottom, 16),
              },
            ]}
          >
            <View>
              <Text style={styles.footerCount}>{checkedKeys.size} Santri</Text>
              <Text style={styles.footerCountSub}>dipilih</Text>
            </View>
            <TouchableOpacity
              style={[styles.saveAnggotaBtn, (isSavingAnggota || loadingAnggota) && { opacity: 0.65 }]}
              onPress={saveAnggota}
              disabled={isSavingAnggota || loadingAnggota}
              activeOpacity={0.85}
            >
              {isSavingAnggota ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Save size={16} color="#FFFFFF" />
              )}
              <Text style={styles.saveAnggotaText}>
                {isSavingAnggota ? 'Menyimpan...' : 'Simpan Anggota'}
              </Text>
            </TouchableOpacity>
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
  topStack: { gap: 12, marginBottom: 4 },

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
  kpiValue: { fontSize: GOLDEN.text.md, fontWeight: '800', color: '#1A1818', marginTop: 4 },
  kpiSub: { fontSize: 12, color: '#64748B', marginTop: 2 },

  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: GOLDEN.space.xl,
    paddingHorizontal: 12,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  searchInput: { flex: 1, fontSize: GOLDEN.text.sm, color: '#1A1818', paddingVertical: 8 },
  chipRow: { gap: 8 },
  chipBtn: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBtnActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  chipTextActive: { color: '#FFFFFF' },

  skeletonStack: { gap: 12 },
  skeletonCard: { height: 148, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },
  skeletonRow: { height: 64, borderRadius: GOLDEN.radius.md, backgroundColor: '#E2E8F0' },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 12,
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardIconBox: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1A1818' },
  metaInline: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  cardMeta: { fontSize: 12, color: '#64748B', flexShrink: 1 },
  countBadge: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: GOLDEN.radius.pill,
  },
  countBadgeText: { fontSize: 11, fontWeight: '700', color: '#1E257F' },

  detailStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  detailCell: { flex: 1 },
  detailDivider: { width: 1, height: 28, backgroundColor: '#E2E8F0', marginHorizontal: 12 },
  detailLabel: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#64748B' },
  detailValue: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#1A1818', marginTop: 2 },

  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  btnAnggota: {
    flex: 1,
    minHeight: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  btnAnggotaText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#1E257F' },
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

  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: GOLDEN.radius.xl,
    borderTopRightRadius: GOLDEN.radius.xl,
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
  sheetBody: { paddingHorizontal: 20, paddingTop: 14 },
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
  warnInline: {
    marginTop: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: GOLDEN.radius.sm,
    padding: 8,
  },
  warnInlineText: { fontSize: 11, color: '#92400E', fontWeight: '600' },
  pickerWrap: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: GOLDEN.radius.md,
    overflow: 'hidden',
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

  anggotaContainer: { flex: 1, backgroundColor: '#F8F9FA' },
  anggotaTools: {
    padding: GOLDEN.space.md,
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  anggotaFilterRow: { flexDirection: 'row', gap: 8 },
  anggotaListContent: { padding: GOLDEN.space.md, gap: 8 },
  anggotaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    minHeight: 60,
  },
  anggotaRowChecked: {
    backgroundColor: '#ECEEFF',
    borderColor: '#1E257F',
  },
  checkboxBox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  anggotaName: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#1A1818' },
  anggotaMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
  pillCurrent: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: GOLDEN.radius.pill,
  },
  pillCurrentText: { fontSize: 11, fontWeight: '700', color: '#047857' },
  pillOther: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: GOLDEN.radius.pill,
    maxWidth: 100,
  },
  pillOtherText: { fontSize: 11, fontWeight: '700', color: '#92400E' },
  anggotaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: GOLDEN.space.md,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  footerCount: { fontSize: GOLDEN.text.base, fontWeight: '800', color: '#1E257F' },
  footerCountSub: { fontSize: 11, color: '#64748B' },
  saveAnggotaBtn: {
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  saveAnggotaText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#FFFFFF' },
});
