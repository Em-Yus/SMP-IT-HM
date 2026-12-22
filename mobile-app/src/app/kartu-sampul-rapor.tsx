import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import {
  ChevronLeft,
  Printer,
  Search,
  CheckSquare,
  Square,
  RefreshCw,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../../services/supabaseClient';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

const CARDS_PER_PAGE = 12; // 2 kolom x 6 baris (8,5 x 4 cm pada A4 Portrait)

const chunkArray = <T,>(arr: T[], size: number): T[][] => {
  const pages: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    pages.push(arr.slice(i, i + size));
  }
  return pages;
};

const escapeHtml = (val: any) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export default function KartuSampulRaporScreen() {
  const insets = useSafeAreaInsets();
  const { keyboardHeight, isKeyboardVisible } = useKeyboardInset();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;
  const bottomSafe = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 16);

  const [dataKelas, setDataKelas] = useState<any[]>([]);
  const [allSiswa, setAllSiswa] = useState<any[]>([]);
  const [selectedKelas, setSelectedKelas] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<any>>(new Set());
  const [frameStyle, setFrameStyle] = useState<'double' | 'single'>('double');
  const [isAdminOrAllKelas, setIsAdminOrAllKelas] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isPrinting, setIsPrinting] = useState(false);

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

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [kelasRes, siswaRes] = await Promise.all([
        supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true }),
        supabase
          .from('data_siswa')
          .select('id, nama, nisn, nipd, kelas, status_keaktifan')
          .eq('status_keaktifan', 'Aktif')
          .order('kelas', { ascending: true })
          .order('nama', { ascending: true }),
      ]);

      if (kelasRes.error) throw kelasRes.error;
      if (siswaRes.error) throw siswaRes.error;

      let kelasList = kelasRes.data || [];
      const userSession = await AsyncStorage.getItem('user_guru');
      const userPerms = await AsyncStorage.getItem('user_permissions');
      const permissions: string[] = userPerms ? JSON.parse(userPerms) : [];

      let canSeeAll = permissions.includes('*') || permissions.includes('/kartu-siswa');
      if (userSession) {
        const userObj = JSON.parse(userSession);
        if (userObj?.role === 'admin') canSeeAll = true;
        if (!canSeeAll && userObj?.id) {
          const waliKelas = kelasList.filter(
            (k: any) => String(k.wali_kelas_id) === String(userObj.id)
          );
          if (waliKelas.length > 0) kelasList = waliKelas;
        }
      }

      const allowedKelasNames = new Set(kelasList.map((k: any) => k.nama_kelas));
      const siswaList = (siswaRes.data || []).filter((s: any) =>
        canSeeAll ? true : allowedKelasNames.has(s.kelas)
      );

      setIsAdminOrAllKelas(canSeeAll);
      setDataKelas(kelasList);
      setAllSiswa(siswaList);

      const defaultKelas = kelasList.length > 0 ? kelasList[0].nama_kelas : '';
      setSelectedKelas(defaultKelas);

      const initialSiswa = defaultKelas
        ? siswaList.filter((s: any) => s.kelas === defaultKelas)
        : siswaList;
      setSelectedIds(new Set(initialSiswa.map((s: any) => s.id)));
    } catch (err: any) {
      Alert.alert('Error', `Gagal memuat data siswa: ${err?.message || ''}`);
    } finally {
      setIsLoading(false);
    }
  };

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(fetchData);

  useEffect(() => {
    fetchData();
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      fetchData();
    });
    return () => listener.remove();
  }, []);

  const kelasSiswaList = useMemo(() => {
    if (!selectedKelas || selectedKelas === 'SEMUA') return allSiswa;
    return allSiswa.filter((s) => s.kelas === selectedKelas);
  }, [allSiswa, selectedKelas]);

  const visibleSiswaList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return kelasSiswaList;
    return kelasSiswaList.filter(
      (s) =>
        String(s.nama || '').toLowerCase().includes(q) ||
        String(s.nipd || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q)
    );
  }, [kelasSiswaList, searchQuery]);

  const selectedSiswaList = useMemo(
    () => kelasSiswaList.filter((s) => selectedIds.has(s.id)),
    [kelasSiswaList, selectedIds]
  );

  const pageCount = Math.ceil(selectedSiswaList.length / CARDS_PER_PAGE);

  const handleKelasChange = (nextKelas: string) => {
    setSelectedKelas(nextKelas);
    setSearchQuery('');
    const nextList =
      !nextKelas || nextKelas === 'SEMUA'
        ? allSiswa
        : allSiswa.filter((s) => s.kelas === nextKelas);
    setSelectedIds(new Set(nextList.map((s) => s.id)));
  };

  const toggleStudent = (id: any) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleSiswaList.forEach((s) => next.add(s.id));
      return next;
    });
  };

  const handleClearAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleSiswaList.forEach((s) => next.delete(s.id));
      return next;
    });
  };

  const buildPrintHtml = (students: any[]) => {
    const pages = chunkArray(students, CARDS_PER_PAGE);
    const innerBorderCss =
      frameStyle === 'double'
        ? 'border: 1px solid #1f2937; padding: 2.2mm 3.5mm;'
        : 'border: none; padding: 2.5mm 3.5mm;';

    const pagesHtml = pages
      .map(
        (pageCards, pIdx) => `
      <div class="sheet ${pIdx < pages.length - 1 ? 'page-break' : ''}">
        <div class="grid">
          ${pageCards
            .map((s) => {
              const namaUpper = String(s?.nama || '-').toUpperCase();
              const compact = namaUpper.length > 26;
              return `
            <div class="card">
              <div class="card-inner">
                <div class="label-top">NAMA PESERTA DIDIK</div>
                <div class="nama ${compact ? 'nama-compact' : ''}">${escapeHtml(namaUpper)}</div>
                <div class="divider"></div>
                <table class="meta">
                  <tr><td class="k">NISN</td><td class="sep">:</td><td class="v">${escapeHtml(s?.nisn || '-')}</td></tr>
                  <tr><td class="k">NIPD</td><td class="sep">:</td><td class="v">${escapeHtml(s?.nipd || '-')}</td></tr>
                </table>
              </div>
            </div>`;
            })
            .join('')}
        </div>
      </div>`
      )
      .join('');

    return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4 portrait; margin: 0; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    font-family: Arial, Helvetica, sans-serif;
    color: #000000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet {
    width: 210mm;
    height: 297mm;
    padding: 13.5mm 16mm;
    box-sizing: border-box;
  }
  .page-break {
    break-after: page;
    page-break-after: always;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, 8.5cm);
    column-gap: 0.8cm;
    row-gap: 0.6cm;
    justify-content: center;
    align-content: start;
  }
  .card {
    width: 8.5cm;
    height: 4cm;
    box-sizing: border-box;
    border: 1.25px solid #000000;
    padding: 2mm;
    display: flex;
    align-items: stretch;
    justify-content: stretch;
    overflow: hidden;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .card-inner {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    ${innerBorderCss}
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
  }
  .label-top {
    font-size: 6.5pt;
    font-weight: 600;
    letter-spacing: 0.1em;
    color: #4b5563;
    margin-bottom: 1.2mm;
    line-height: 1;
  }
  .nama {
    font-size: 11pt;
    font-weight: 700;
    line-height: 1.2;
    color: #000000;
    word-break: break-word;
  }
  .nama-compact {
    font-size: 9.5pt;
    line-height: 1.15;
  }
  .divider {
    width: 85%;
    border-bottom: 1px solid #111827;
    margin: 2mm 0 1.8mm 0;
  }
  .meta {
    border-collapse: collapse;
    margin: 0 auto;
    font-size: 9.2pt;
    line-height: 1.3;
  }
  .meta .k { text-align: left; font-weight: 600; padding-right: 4px; }
  .meta .sep { text-align: center; padding-right: 4px; }
  .meta .v { text-align: left; font-weight: 500; }
</style>
</head>
<body>${pagesHtml}</body>
</html>`;
  };

  const handlePrintPdf = async () => {
    if (selectedSiswaList.length === 0) {
      Alert.alert('Perhatian', 'Pilih minimal 1 siswa terlebih dahulu.');
      return;
    }
    setIsPrinting(true);
    try {
      const html = buildPrintHtml(selectedSiswaList);
      const { uri } = await Print.printToFileAsync({ html, base64: false });
      const fileLabel = selectedKelas && selectedKelas !== 'SEMUA' ? selectedKelas : 'Semua_Kelas';
      await Sharing.shareAsync(uri, {
        UTI: '.pdf',
        mimeType: 'application/pdf',
        dialogTitle: `Kartu_Sampul_Rapor_${fileLabel}.pdf`,
      });
    } catch (err: any) {
      Alert.alert('Error', `Gagal membuat PDF kartu: ${err?.message || ''}`);
    } finally {
      setIsPrinting(false);
    }
  };

  const previewSample = selectedSiswaList[0] || kelasSiswaList[0] || null;

  const renderListHeader = () => (
    <View style={styles.topStack}>
      {/* KPI Seragam Putih */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>KARTU TERPILIH</Text>
          <Text style={[styles.kpiValue, { color: '#1E257F' }]}>
            {isLoading ? '—' : `${selectedSiswaList.length}/${kelasSiswaList.length}`}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {selectedKelas === 'SEMUA'
              ? 'Semua Kelas'
              : selectedKelas
                ? `Kelas ${selectedKelas}`
                : 'Pilih kelas'}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>LEMBAR A4</Text>
          <Text style={styles.kpiValue}>{isLoading ? '—' : `${pageCount} Hal`}</Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            8,5 &times; 4 cm • 12/hal
          </Text>
        </View>
      </View>

      {/* FILTER CARD */}
      <View style={styles.cardBox}>
        <View>
          <Text style={styles.label}>PILIH KELAS</Text>
          <View style={styles.pickerWrapper}>
            <Picker selectedValue={selectedKelas} onValueChange={handleKelasChange}>
              {isAdminOrAllKelas && <Picker.Item label="Semua Kelas Aktif" value="SEMUA" />}
              {dataKelas.map((k) => (
                <Picker.Item key={k.id} label={`Kelas ${k.nama_kelas}`} value={k.nama_kelas} />
              ))}
            </Picker>
          </View>
        </View>

        <View>
          <Text style={styles.label}>GAYA BINGKAI</Text>
          <View style={styles.frameRow}>
            <TouchableOpacity
              style={[styles.frameChip, frameStyle === 'double' && styles.frameChipActive]}
              onPress={() => setFrameStyle('double')}
              activeOpacity={0.8}
            >
              <Text
                style={[styles.frameChipText, frameStyle === 'double' && styles.frameChipTextActive]}
              >
                Garis Ganda (Resmi)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.frameChip, frameStyle === 'single' && styles.frameChipActive]}
              onPress={() => setFrameStyle('single')}
              activeOpacity={0.8}
            >
              <Text
                style={[styles.frameChipText, frameStyle === 'single' && styles.frameChipTextActive]}
              >
                Garis Tunggal
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.searchWrap}>
          <Search size={16} color="#64748B" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama, NISN, atau NIPD..."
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

      {/* SAMPLE PREVIEW */}
      {!isLoading && previewSample && (
        <View style={styles.previewBox}>
          <Text style={styles.previewTitle}>Contoh Tampilan Kartu (8,5 &times; 4 cm)</Text>
          <View style={styles.sampleOuter}>
            <View
              style={[styles.sampleInner, frameStyle === 'double' && styles.sampleInnerDouble]}
            >
              <Text style={styles.sampleTopLabel}>NAMA PESERTA DIDIK</Text>
              <Text style={styles.sampleNama} numberOfLines={2}>
                {String(previewSample.nama || '-').toUpperCase()}
              </Text>
              <View style={styles.sampleDivider} />
              <Text style={styles.sampleMeta}>NISN : {previewSample.nisn || '-'}</Text>
              <Text style={styles.sampleMeta}>NIPD : {previewSample.nipd || '-'}</Text>
            </View>
          </View>
        </View>
      )}

      {/* LIST ACTION HEADER */}
      {!isLoading && (
        <View style={styles.listHeaderRow}>
          <Text style={styles.listHeaderTitle}>
            Pilih Siswa ({selectedSiswaList.length}/{kelasSiswaList.length})
          </Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              style={styles.miniBtnPrimary}
              onPress={handleSelectAllVisible}
              activeOpacity={0.8}
            >
              <Text style={styles.miniBtnPrimaryText}>Pilih Semua</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.miniBtnNeutral}
              onPress={handleClearAllVisible}
              activeOpacity={0.8}
            >
              <Text style={styles.miniBtnNeutralText}>Kosongkan</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {isLoading && (
        <View style={styles.skeletonStack}>
          {[1, 2, 3, 4].map((idx) => (
            <Animated.View key={idx} style={[styles.skeletonCard, { opacity: skeletonAnim }]} />
          ))}
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* Fixed Solid #1E257F Header dengan Safe Area Dinamis */}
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
            Kartu Sampul Rapor
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Label Nama, NISN &amp; NIPD • 8,5 &times; 4 cm
          </Text>
        </View>

        <TouchableOpacity
          onPress={fetchData}
          disabled={isLoading}
          style={[styles.headerBtn, isLoading && { opacity: 0.5 }]}
          activeOpacity={0.75}
          accessibilityLabel="Muat ulang data siswa"
        >
          <RefreshCw color="#FFFFFF" size={18} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={isLoading ? [] : visibleSiswaList}
        keyExtractor={(item) => String(item.id)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          {
            paddingBottom:
              (selectedSiswaList.length > 0 && !isKeyboardVisible ? 96 : 24) +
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
          !isLoading ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Tidak Ada Siswa</Text>
              <Text style={styles.emptyText}>Tidak ada siswa yang sesuai filter atau pencarian.</Text>
            </View>
          ) : null
        }
        renderItem={({ item: s }) => {
          const checked = selectedIds.has(s.id);
          return (
            <TouchableOpacity
              style={[styles.studentRow, checked && styles.studentRowActive]}
              onPress={() => toggleStudent(s.id)}
              activeOpacity={0.75}
            >
              {checked ? (
                <CheckSquare size={20} color="#1E257F" />
              ) : (
                <Square size={20} color="#CBD5E1" />
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.studentName}>{s.nama}</Text>
                <Text style={styles.studentMeta}>
                  NISN: {s.nisn || '-'} &bull; NIPD: {s.nipd || '-'}
                </Text>
              </View>
              <View style={styles.kelasPill}>
                <Text style={styles.kelasPillText}>{s.kelas}</Text>
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {selectedSiswaList.length > 0 && !isKeyboardVisible && (
        <View style={[styles.floatingAction, { bottom: bottomSafe + 12 }]}>
          <TouchableOpacity
            style={[styles.btnPrintFull, isPrinting && { opacity: 0.7 }]}
            onPress={handlePrintPdf}
            disabled={isPrinting}
            activeOpacity={0.85}
          >
            {isPrinting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Printer color="#FFFFFF" size={18} />
                <Text style={styles.btnPrintFullText}>
                  Cetak PDF ({selectedSiswaList.length} Kartu)
                </Text>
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

  listContent: { padding: GOLDEN.space.md, gap: 8 },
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
  kpiLabel: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#64748B', letterSpacing: 0.5 },
  kpiValue: {
    fontSize: GOLDEN.text.md,
    fontWeight: '800',
    color: '#1A1818',
    marginTop: 4,
    fontVariant: ['tabular-nums'],
  },
  kpiSub: { fontSize: 11.5, color: '#64748B', marginTop: 2 },

  cardBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 10,
  },
  label: {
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
  frameRow: { flexDirection: 'row', gap: 8 },
  frameChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  frameChipActive: { backgroundColor: '#ECEEFF', borderColor: '#1E257F' },
  frameChipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  frameChipTextActive: { color: '#1E257F', fontWeight: '700' },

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

  previewBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  previewTitle: { fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 10 },
  sampleOuter: {
    width: 280,
    height: 132,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#FFFFFF',
    padding: 6,
  },
  sampleInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  sampleInnerDouble: {
    borderWidth: 1,
    borderColor: '#1F2937',
  },
  sampleTopLabel: {
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 1,
    color: '#4B5563',
    marginBottom: 4,
  },
  sampleNama: { fontSize: 13, fontWeight: 'bold', color: '#000000', textAlign: 'center' },
  sampleDivider: {
    width: '85%',
    height: 1,
    backgroundColor: '#111827',
    marginVertical: 6,
  },
  sampleMeta: { fontSize: 11, color: '#111827', fontWeight: '500', lineHeight: 16 },

  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  listHeaderTitle: { fontSize: 13.5, fontWeight: '700', color: '#1E293B' },
  miniBtnPrimary: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: GOLDEN.radius.sm + 2,
  },
  miniBtnPrimaryText: { fontSize: 11.5, fontWeight: '700', color: '#1E257F' },
  miniBtnNeutral: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: GOLDEN.radius.sm + 2,
  },
  miniBtnNeutralText: { fontSize: 11.5, fontWeight: '600', color: '#475569' },

  skeletonStack: { gap: 8 },
  skeletonCard: { height: 64, borderRadius: GOLDEN.radius.md + 2, backgroundColor: '#E2E8F0' },

  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1E293B' },
  emptyText: { textAlign: 'center', color: '#64748B', marginTop: 4, fontSize: 12.5 },

  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: GOLDEN.radius.md + 2,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  studentRowActive: {
    borderColor: '#C7D2FE',
    backgroundColor: '#F8FAFF',
  },
  studentName: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  studentMeta: { fontSize: 11.5, color: '#64748B', marginTop: 1, fontVariant: ['tabular-nums'] },
  kelasPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  kelasPillText: { fontSize: 10.5, fontWeight: '700', color: '#475569' },

  floatingAction: { position: 'absolute', left: GOLDEN.space.md, right: GOLDEN.space.md },
  btnPrintFull: {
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
  btnPrintFullText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
});
