import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  DeviceEventEmitter,
  ToastAndroid,
  RefreshControl,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import {
  ChevronLeft,
  Printer,
  Search,
  CheckSquare,
  Square,
  Scissors,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../../services/supabaseClient';
import { usePullToRefresh } from '../hooks/usePullToRefresh';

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
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20);

  const [dataKelas, setDataKelas] = useState<any[]>([]);
  const [allSiswa, setAllSiswa] = useState<any[]>([]);
  const [selectedKelas, setSelectedKelas] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<any>>(new Set());
  const [frameStyle, setFrameStyle] = useState<'double' | 'single'>('double');
  const [isAdminOrAllKelas, setIsAdminOrAllKelas] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isPrinting, setIsPrinting] = useState(false);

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
      Alert.alert('Error', `Gagal memuat data siswa: ${err.message}`);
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
    const innerBorderCss = frameStyle === 'double' ? 'border: 1px solid #1f2937; padding: 2.2mm 3.5mm;' : 'border: none; padding: 2.5mm 3.5mm;';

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
      Alert.alert('Error', `Gagal membuat PDF kartu: ${err.message}`);
    } finally {
      setIsPrinting(false);
    }
  };

  const previewSample = selectedSiswaList[0] || kelasSiswaList[0] || null;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 20) + 12 }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Kartu Sampul Rapor</Text>
        </View>
        <Text style={styles.headerSubtitle}>
          Label Nama, NISN, &amp; NIPD ukuran presisi 8,5 &times; 4 cm (12 kartu/A4).
        </Text>
      </View>

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        style={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* FILTER CARD */}
        <View style={styles.cardBox}>
          <Text style={styles.label}>Pilih Kelas</Text>
          <View style={styles.pickerWrapper}>
            <Picker selectedValue={selectedKelas} onValueChange={handleKelasChange}>
              {isAdminOrAllKelas && <Picker.Item label="Semua Kelas Aktif" value="SEMUA" />}
              {dataKelas.map((k) => (
                <Picker.Item key={k.id} label={`Kelas ${k.nama_kelas}`} value={k.nama_kelas} />
              ))}
            </Picker>
          </View>

          <Text style={styles.label}>Gaya Bingkai</Text>
          <View style={styles.frameRow}>
            <TouchableOpacity
              style={[styles.frameChip, frameStyle === 'double' && styles.frameChipActive]}
              onPress={() => setFrameStyle('double')}
            >
              <Text style={[styles.frameChipText, frameStyle === 'double' && styles.frameChipTextActive]}>
                Garis Ganda (Resmi)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.frameChip, frameStyle === 'single' && styles.frameChipActive]}
              onPress={() => setFrameStyle('single')}
            >
              <Text style={[styles.frameChipText, frameStyle === 'single' && styles.frameChipTextActive]}>
                Garis Tunggal
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchWrap}>
            <Search size={16} color="#9ca3af" />
            <TextInput
              style={styles.searchInput}
              placeholder="Cari nama, NISN, atau NIPD..."
              placeholderTextColor="#9ca3af"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          <View style={styles.infoBadge}>
            <Scissors size={14} color="#4338CA" />
            <Text style={styles.infoBadgeText}>
              {selectedSiswaList.length} kartu terpilih &bull; {pageCount} lembar A4 (8,5 &times; 4 cm)
            </Text>
          </View>
        </View>

        {/* SAMPLE PREVIEW */}
        {previewSample && (
          <View style={styles.previewBox}>
            <Text style={styles.previewTitle}>Contoh Tampilan Kartu (8,5 &times; 4 cm)</Text>
            <View style={styles.sampleOuter}>
              <View style={[styles.sampleInner, frameStyle === 'double' && styles.sampleInnerDouble]}>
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

        {/* STUDENT SELECTION LIST */}
        <View style={styles.cardBox}>
          <View style={styles.listHeaderRow}>
            <Text style={styles.listHeaderTitle}>
              Pilih Siswa ({selectedSiswaList.length}/{kelasSiswaList.length})
            </Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TouchableOpacity style={styles.miniBtnPrimary} onPress={handleSelectAllVisible}>
                <Text style={styles.miniBtnPrimaryText}>Pilih Semua</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.miniBtnNeutral} onPress={handleClearAllVisible}>
                <Text style={styles.miniBtnNeutralText}>Kosongkan</Text>
              </TouchableOpacity>
            </View>
          </View>

          {isLoading ? (
            <ActivityIndicator size="large" color="#1E257F" style={{ marginVertical: 24 }} />
          ) : visibleSiswaList.length === 0 ? (
            <Text style={styles.emptyText}>Tidak ada siswa yang sesuai filter.</Text>
          ) : (
            visibleSiswaList.map((s) => {
              const checked = selectedIds.has(s.id);
              return (
                <TouchableOpacity
                  key={s.id}
                  style={styles.studentRow}
                  onPress={() => toggleStudent(s.id)}
                  activeOpacity={0.7}
                >
                  {checked ? (
                    <CheckSquare size={20} color="#1E257F" />
                  ) : (
                    <Square size={20} color="#d1d5db" />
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
            })
          )}
        </View>

        <View style={{ height: 110 + bottomPadding }} />
      </ScrollView>

      {selectedSiswaList.length > 0 && (
        <View style={[styles.floatingAction, { bottom: bottomPadding + 14 }]}>
          <TouchableOpacity
            style={styles.btnPrintFull}
            onPress={handlePrintPdf}
            disabled={isPrinting}
            activeOpacity={0.85}
          >
            {isPrinting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Printer color="#fff" size={20} />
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
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: { backgroundColor: '#1E257F', paddingBottom: 18, paddingHorizontal: 20 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  backBtn: { marginRight: 14 },
  headerTitle: { fontSize: 21, fontWeight: 'bold', color: '#fff' },
  headerSubtitle: { color: '#e0e7ff', fontSize: 12.5 },

  content: { flex: 1, padding: 16 },
  cardBox: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  label: { fontSize: 12, fontWeight: 'bold', color: '#6b7280', marginBottom: 6 },
  pickerWrapper: {
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    marginBottom: 12,
    overflow: 'hidden',
  },
  frameRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  frameChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    alignItems: 'center',
  },
  frameChipActive: { backgroundColor: '#ECEEFF', borderColor: '#1E257F' },
  frameChipText: { fontSize: 12, fontWeight: '600', color: '#4b5563' },
  frameChipTextActive: { color: '#1E257F', fontWeight: '700' },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 10,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 13, color: '#111827' },

  infoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  infoBadgeText: { fontSize: 12, fontWeight: '700', color: '#3730A3' },

  previewBox: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  previewTitle: { fontSize: 12, fontWeight: 'bold', color: '#4b5563', marginBottom: 10 },
  sampleOuter: {
    width: 280,
    height: 132,
    borderWidth: 1.5,
    borderColor: '#000',
    backgroundColor: '#fff',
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
    borderColor: '#1f2937',
  },
  sampleTopLabel: {
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 1,
    color: '#4b5563',
    marginBottom: 4,
  },
  sampleNama: { fontSize: 13, fontWeight: 'bold', color: '#000', textAlign: 'center' },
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
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  listHeaderTitle: { fontSize: 14, fontWeight: 'bold', color: '#1f2937' },
  miniBtnPrimary: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  miniBtnPrimaryText: { fontSize: 11, fontWeight: '700', color: '#1E257F' },
  miniBtnNeutral: {
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  miniBtnNeutralText: { fontSize: 11, fontWeight: '600', color: '#4b5563' },

  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  studentName: { fontSize: 13.5, fontWeight: 'bold', color: '#1f2937' },
  studentMeta: { fontSize: 11.5, color: '#6b7280', marginTop: 1 },
  kelasPill: {
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  kelasPillText: { fontSize: 10.5, fontWeight: '700', color: '#4b5563' },
  emptyText: { textAlign: 'center', color: '#9ca3af', paddingVertical: 20, fontSize: 13 },

  floatingAction: { position: 'absolute', left: 16, right: 16 },
  btnPrintFull: {
    backgroundColor: '#1E257F',
    paddingVertical: 15,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  btnPrintFullText: { color: '#fff', fontSize: 15, fontWeight: 'bold' },
});
