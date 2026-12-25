import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Alert,
  Modal,
  Platform,
} from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  ChevronLeft,
  ChevronDown,
  RefreshCw,
  Download,
  Filter,
  Search,
  Users,
  BookOpen,
  School,
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  X,
  Check,
} from 'lucide-react-native';
import { supabase } from '../../../services/supabaseClient';
import {
  fetchCbtRemedialDataset,
  buildRemedialMatrix,
  RemedialDataset,
} from '../../utils/cbtRemedialHelper';
import { generateRemedialExcelBase64 } from '../../utils/cbtRemedialExcel';

const KELAS_COL_WIDTH = 92;
const MAPEL_COL_WIDTH = 210;

type PickerType = 'jenis' | 'kelas' | 'mapel' | null;

interface PickerOption {
  value: string;
  label: string;
  shortLabel?: string;
  sublabel?: string;
}

export default function UjianDaftarRemedialScreen() {
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [schoolName, setSchoolName] = useState('SMP IT Hidayatul Mubtadi-ien');

  const [dataset, setDataset] = useState<RemedialDataset>({
    jadwals: [],
    kelasList: [],
    siswaList: [],
    sesiList: [],
    kkmByMapelId: {},
    jenisUjianOptions: [],
  });

  // Filter aktif (Kelas & Mapel mendukung pilih beberapa)
  const [selectedJenisUjian, setSelectedJenisUjian] = useState<string>('all');
  const [selectedKelasIds, setSelectedKelasIds] = useState<string[]>([]);
  const [selectedMapelIds, setSelectedMapelIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [includeBelumUjian, setIncludeBelumUjian] = useState<boolean>(false);
  const [pickerModal, setPickerModal] = useState<PickerType>(null);

  const loadData = useCallback(async (isPullRefresh = false) => {
    if (isPullRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const [remedialData, lembRes] = await Promise.all([
        fetchCbtRemedialDataset(supabase),
        supabase.from('data_lembaga').select('nama_lembaga').limit(1).maybeSingle(),
      ]);

      setDataset(remedialData);
      if (lembRes?.data?.nama_lembaga) {
        setSchoolName(lembRes.data.nama_lembaga);
      }

      setSelectedJenisUjian((prev) => {
        if (prev !== 'all' && remedialData.jenisUjianOptions.includes(prev)) return prev;
        return remedialData.jenisUjianOptions[0] || 'all';
      });
    } catch (err: any) {
      console.error('Error loading Daftar Remedial CBT (Mobile):', err);
      Alert.alert(
        'Gagal Memuat Data',
        err?.message || 'Terjadi kesalahan saat memuat daftar siswa remedial.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  const matrix = useMemo(() => {
    return buildRemedialMatrix({
      jadwals: dataset.jadwals,
      kelasList: dataset.kelasList,
      siswaList: dataset.siswaList,
      sesiList: dataset.sesiList,
      kkmByMapelId: dataset.kkmByMapelId,
      jenisUjian: selectedJenisUjian,
      kelasFilter: selectedKelasIds,
      mapelFilter: selectedMapelIds,
      searchQuery,
      includeBelumUjian,
    });
  }, [
    dataset,
    selectedJenisUjian,
    selectedKelasIds,
    selectedMapelIds,
    searchQuery,
    includeBelumUjian,
  ]);

  // Bersihkan pilihan mapel yang tidak lagi tersedia bila jenis ujian berganti
  useEffect(() => {
    if (selectedMapelIds.length === 0) return;
    const validIds = new Set(matrix.allMapelColumns.map((m) => String(m.mapel_id)));
    const next = selectedMapelIds.filter((id) => validIds.has(id));
    if (next.length !== selectedMapelIds.length) {
      setSelectedMapelIds(next);
    }
  }, [selectedMapelIds, matrix.allMapelColumns]);

  const jenisLabelDisplay =
    selectedJenisUjian === 'all' ? 'Semua Jenis Ujian' : selectedJenisUjian;

  const kelasSummaryLabel = useMemo(() => {
    if (selectedKelasIds.length === 0) return 'Semua Kelas';
    return matrix.rows.map((r) => r.nama_kelas).join(', ') || 'Semua Kelas';
  }, [selectedKelasIds, matrix.rows]);

  const activeKelasLabel = useMemo(() => {
    if (selectedKelasIds.length === 0) {
      return `Semua Kelas (${matrix.allKelasRows.length})`;
    }
    if (selectedKelasIds.length === 1) {
      const found = matrix.allKelasRows.find((k) => String(k.id) === selectedKelasIds[0]);
      return found ? `Kelas ${found.nama_kelas}` : '1 Kelas Dipilih';
    }
    if (selectedKelasIds.length === 2) {
      const names = selectedKelasIds
        .map((id) => matrix.allKelasRows.find((k) => String(k.id) === id)?.nama_kelas || id)
        .join(', ');
      return names;
    }
    return `${selectedKelasIds.length} Kelas Dipilih`;
  }, [selectedKelasIds, matrix.allKelasRows]);

  const activeMapelLabel = useMemo(() => {
    if (selectedMapelIds.length === 0) {
      return `Semua Mapel (${matrix.allMapelColumns.length})`;
    }
    if (selectedMapelIds.length === 1) {
      const found = matrix.allMapelColumns.find(
        (m) => String(m.mapel_id) === selectedMapelIds[0]
      );
      return found ? found.nama_mapel : '1 Mapel Dipilih';
    }
    return `${selectedMapelIds.length} Mata Pelajaran Dipilih`;
  }, [selectedMapelIds, matrix.allMapelColumns]);

  const toggleMultiItem = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    val: string
  ) => {
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  };

  const pickerConfig = useMemo<{
    title: string;
    isMulti: boolean;
    selectedValues: string[];
    options: PickerOption[];
    onToggle: (val: string) => void;
    onResetAll: () => void;
  } | null>(() => {
    if (pickerModal === 'jenis') {
      const opts: PickerOption[] = [];
      if (dataset.jenisUjianOptions.length > 1 || dataset.jenisUjianOptions.length === 0) {
        opts.push({
          value: 'all',
          label:
            dataset.jenisUjianOptions.length === 0
              ? 'Belum Ada Jadwal Ujian'
              : 'Semua Jenis Ujian',
        });
      }
      dataset.jenisUjianOptions.forEach((j) => {
        opts.push({ value: j, label: `Ujian: ${j}` });
      });
      return {
        title: 'Pilih Jenis Ujian',
        isMulti: false,
        selectedValues: [selectedJenisUjian],
        options: opts,
        onToggle: (val) => {
          setSelectedJenisUjian(val);
          setPickerModal(null);
        },
        onResetAll: () => {
          setSelectedJenisUjian(dataset.jenisUjianOptions[0] || 'all');
          setPickerModal(null);
        },
      };
    }

    if (pickerModal === 'kelas') {
      return {
        title: 'Pilih Kelas (Bisa Lebih Dari 1)',
        isMulti: true,
        selectedValues: selectedKelasIds,
        options: matrix.allKelasRows.map((k) => ({
          value: String(k.id),
          label: `Kelas ${k.nama_kelas}`,
          shortLabel: k.nama_kelas,
        })),
        onToggle: (val) => toggleMultiItem(setSelectedKelasIds, val),
        onResetAll: () => setSelectedKelasIds([]),
      };
    }

    if (pickerModal === 'mapel') {
      return {
        title: 'Pilih Mata Pelajaran (Bisa Lebih Dari 1)',
        isMulti: true,
        selectedValues: selectedMapelIds,
        options: matrix.allMapelColumns.map((m) => ({
          value: String(m.mapel_id),
          label: m.nama_mapel,
          shortLabel: m.nama_mapel,
        })),
        onToggle: (val) => toggleMultiItem(setSelectedMapelIds, val),
        onResetAll: () => setSelectedMapelIds([]),
      };
    }

    return null;
  }, [
    pickerModal,
    dataset.jenisUjianOptions,
    selectedJenisUjian,
    matrix.allKelasRows,
    selectedKelasIds,
    matrix.allMapelColumns,
    selectedMapelIds,
  ]);

  const handleExportExcel = async () => {
    if (matrix.visibleMapelColumns.length === 0 || matrix.rows.length === 0) {
      Alert.alert('Data Kosong', 'Belum ada data jadwal ujian atau kelas untuk diekspor.');
      return;
    }

    try {
      setIsExporting(true);
      const { base64, fileName } = generateRemedialExcelBase64({
        matrix,
        schoolName,
        jenisLabel: jenisLabelDisplay,
        kelasSummaryLabel,
        includeBelumUjian,
      });

      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(fileUri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: 'Bagikan Daftar Siswa Remedial (Excel)',
          UTI: 'org.openxmlformats.spreadsheetml.sheet',
        });
      } else {
        Alert.alert('Berhasil', `Berkas Excel tersimpan di ${fileUri}`);
      }
    } catch (err: any) {
      console.error('Error exporting Excel on Mobile:', err);
      Alert.alert('Gagal Ekspor', err?.message || 'Tidak dapat membuat berkas Excel.');
    } finally {
      setIsExporting(false);
    }
  };

  const hasActiveMultiFilters = selectedKelasIds.length > 0 || selectedMapelIds.length > 0;

  return (
    <View style={styles.container}>
      {/* Header Solid #1E257F (Standar SMP IT HM 4B) */}
      <View
        style={[
          styles.header,
          { backgroundColor: '#1E257F', paddingTop: Math.max(insets.top + 10, 44), borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
        ]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.headerIconBtn}
            accessibilityLabel="Kembali"
            hitSlop={8}
          >
            <ChevronLeft color="#ffffff" size={22} />
          </TouchableOpacity>

          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Daftar Siswa Remedial
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              Ujian CBT • {jenisLabelDisplay}
            </Text>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity
              onPress={() => loadData(false)}
              disabled={loading}
              style={styles.headerIconBtn}
              accessibilityLabel="Muat Ulang Data"
            >
              <RefreshCw color="#ffffff" size={18} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleExportExcel}
              disabled={isExporting || loading || matrix.visibleMapelColumns.length === 0}
              style={[
                styles.headerExportBtn,
                (isExporting || loading || matrix.visibleMapelColumns.length === 0) &&
                  styles.headerBtnDisabled,
              ]}
              accessibilityLabel="Ekspor Excel"
            >
              {isExporting ? (
                <ActivityIndicator size="small" color="#1E257F" />
              ) : (
                <>
                  <Download color="#1E257F" size={15} />
                  <Text style={styles.headerExportText}>Excel</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Main Content */}
      <ScrollView
        style={styles.scrollView}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 32 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadData(true)}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* KPI Ringkasan (2x2 Explicit Rows — Seragam Putih Golden Ratio) */}
        <View style={{ gap: 10, marginBottom: 14 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', padding: 14 }}>
              <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                SISWA TERDAMPAK
              </Text>
              <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: '800', color: '#92400E', marginTop: 6, fontVariant: ['tabular-nums'] }}>
                {matrix.summary.totalUniqueStudents}
              </Text>
            </View>

            <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', padding: 14 }}>
              <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                ENTRI REMEDIAL (R)
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: '800', color: '#B91C1C', fontVariant: ['tabular-nums'] }}>
                  {matrix.summary.totalRemedialCases}
                </Text>
                {includeBelumUjian && matrix.summary.totalSusulanCases > 0 && (
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#B91C1C', fontVariant: ['tabular-nums'] }}>
                    +{matrix.summary.totalSusulanCases} (S)
                  </Text>
                )}
              </View>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', padding: 14 }}>
              <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                MAPEL TAMPIL
              </Text>
              <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: '800', color: '#1E257F', marginTop: 6, fontVariant: ['tabular-nums'] }}>
                {matrix.summary.totalMapelCount}
              </Text>
            </View>

            <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', padding: 14 }}>
              <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                ROMBEL TAMPIL
              </Text>
              <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: '800', color: '#1A1818', marginTop: 6, fontVariant: ['tabular-nums'] }}>
                {matrix.summary.totalKelasCount}
              </Text>
            </View>
          </View>
        </View>

        {/* Kartu Filter (Multi-Pilih Kelas & Mata Pelajaran) */}
        <View style={styles.filterCard}>
          <View style={styles.filterHeaderRow}>
            <Filter size={14} color="#6b7280" />
            <Text style={styles.filterHeaderLabel}>Filter Data (Kelas & Mapel Multi-Pilih)</Text>
          </View>

          <View style={styles.pickerRow}>
            <TouchableOpacity
              style={[styles.pickerBtn, styles.pickerBtnPrimary]}
              onPress={() => setPickerModal('jenis')}
            >
              <Text style={styles.pickerBtnPrimaryText} numberOfLines={1}>
                {selectedJenisUjian === 'all' ? 'Semua Jenis' : `Ujian: ${selectedJenisUjian}`}
              </Text>
              <ChevronDown size={15} color="#1E257F" />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.pickerBtn,
                selectedKelasIds.length > 0 && styles.pickerBtnActive,
              ]}
              onPress={() => setPickerModal('kelas')}
            >
              <Text
                style={[
                  styles.pickerBtnText,
                  selectedKelasIds.length > 0 && styles.pickerBtnActiveText,
                ]}
                numberOfLines={1}
              >
                {activeKelasLabel}
              </Text>
              {selectedKelasIds.length > 0 && (
                <View style={styles.countPill}>
                  <Text style={styles.countPillText}>{selectedKelasIds.length}</Text>
                </View>
              )}
              <ChevronDown
                size={15}
                color={selectedKelasIds.length > 0 ? '#1E257F' : '#4b5563'}
              />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              styles.pickerBtnFull,
              selectedMapelIds.length > 0 && styles.pickerBtnActive,
            ]}
            onPress={() => setPickerModal('mapel')}
          >
            <Text
              style={[
                styles.pickerBtnText,
                selectedMapelIds.length > 0 && styles.pickerBtnActiveText,
              ]}
              numberOfLines={1}
            >
              {activeMapelLabel}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {selectedMapelIds.length > 0 && (
                <View style={styles.countPill}>
                  <Text style={styles.countPillText}>{selectedMapelIds.length}</Text>
                </View>
              )}
              <ChevronDown
                size={15}
                color={selectedMapelIds.length > 0 ? '#1E257F' : '#4b5563'}
              />
            </View>
          </TouchableOpacity>

          {/* Chips Filter Aktif */}
          {hasActiveMultiFilters && (
            <View style={styles.activeChipsWrap}>
              {selectedKelasIds.map((kId) => {
                const kName =
                  matrix.allKelasRows.find((k) => String(k.id) === kId)?.nama_kelas || kId;
                return (
                  <TouchableOpacity
                    key={`chip-k-${kId}`}
                    style={styles.activeChipKelas}
                    onPress={() => toggleMultiItem(setSelectedKelasIds, kId)}
                  >
                    <Text style={styles.activeChipKelasText}>{kName}</Text>
                    <X size={11} color="#1E257F" />
                  </TouchableOpacity>
                );
              })}
              {selectedMapelIds.map((mId) => {
                const mName =
                  matrix.allMapelColumns.find((m) => String(m.mapel_id) === mId)?.nama_mapel ||
                  mId;
                return (
                  <TouchableOpacity
                    key={`chip-m-${mId}`}
                    style={styles.activeChipMapel}
                    onPress={() => toggleMultiItem(setSelectedMapelIds, mId)}
                  >
                    <Text style={styles.activeChipMapelText} numberOfLines={1}>
                      {mName}
                    </Text>
                    <X size={11} color="#334155" />
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                onPress={() => {
                  setSelectedKelasIds([]);
                  setSelectedMapelIds([]);
                }}
                style={styles.resetChipsBtn}
              >
                <Text style={styles.resetChipsText}>Reset</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Pencarian Nama Siswa */}
          <View style={styles.searchBox}>
            <Search size={16} color="#9ca3af" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder="Cari nama siswa..."
              placeholderTextColor="#9ca3af"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                style={styles.clearBtn}
                accessibilityLabel="Hapus pencarian"
              >
                <X size={15} color="#6b7280" />
              </TouchableOpacity>
            )}
          </View>

          {/* Toggle Sertakan Belum Ujian (Susulan) */}
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => setIncludeBelumUjian((prev) => !prev)}
            style={[
              styles.susulanToggle,
              includeBelumUjian && styles.susulanToggleActive,
            ]}
          >
            <View
              style={[
                styles.checkboxBox,
                includeBelumUjian && styles.checkboxBoxChecked,
              ]}
            >
              {includeBelumUjian && <Check size={13} color="#ffffff" strokeWidth={3} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.susulanToggleTitle}>
                Sertakan Belum Ujian (S)
              </Text>
              <Text style={styles.susulanToggleDesc}>
                Tampilkan juga siswa aktif yang belum menyelesaikan ujian dengan tanda (S) merah halus
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Tabel Daftar Siswa Remedial */}
        <View style={styles.tableCard}>
          <View style={styles.tableCardHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.tableCardTitle}>Tabel Daftar Remedial Per Kelas</Text>
              <Text style={styles.tableCardSub}>
                Urut abjad A–Z per kelas • Tanpa angka nilai
              </Text>
            </View>
            {matrix.visibleMapelColumns.length > 1 && (
              <View style={styles.swipeHintPill}>
                <Text style={styles.swipeHintText}>Geser ↔</Text>
              </View>
            )}
          </View>

          {/* Legenda Warna (R) & (S) */}
          <View style={styles.legendBar}>
            <View style={styles.legendChipRemedial}>
              <Text style={styles.legendTextRemedial}>(R) Remedial</Text>
            </View>
            <View style={styles.legendChipSusulan}>
              <Text style={styles.legendTextSusulan}>(S) Susulan</Text>
            </View>
            <View style={styles.legendChipTuntas}>
              <Text style={styles.legendTextTuntas}>— Tuntas</Text>
            </View>
          </View>

          {loading ? (
            <View style={styles.stateBox}>
              <ActivityIndicator size="large" color="#1E257F" />
              <Text style={styles.stateSub}>
                Memuat daftar siswa remedial dari seluruh jadwal ujian...
              </Text>
            </View>
          ) : matrix.visibleMapelColumns.length === 0 ? (
            <View style={styles.stateBox}>
              <ClipboardList size={38} color="#cbd5e1" />
              <Text style={styles.stateTitle}>Belum Ada Jadwal Ujian CBT</Text>
              <Text style={styles.stateSub}>
                Daftar siswa remedial akan otomatis terisi setelah jadwal dan hasil ujian tersedia.
              </Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={true}
              bounces={false}
              contentContainerStyle={styles.horizontalTableWrap}
            >
              <View>
                {/* Header Row */}
                <View style={styles.tableHeaderRow}>
                  <View style={[styles.thKelas, { width: KELAS_COL_WIDTH }]}>
                    <Text style={styles.thKelasText}>KELAS</Text>
                  </View>

                  {matrix.visibleMapelColumns.map((mapel) => {
                    const colTotal = matrix.mapelTotals[mapel.mapel_id] || 0;
                    return (
                      <View
                        key={mapel.mapel_id}
                        style={[styles.thMapel, { width: MAPEL_COL_WIDTH }]}
                      >
                        <Text style={styles.thMapelTitle}>{mapel.nama_mapel}</Text>
                        <View style={styles.thBadgeWrap}>
                          {colTotal > 0 ? (
                            <View style={styles.badgeHeaderCount}>
                              <AlertCircle size={10} color="#ffffff" />
                              <Text style={styles.badgeHeaderCountText}>
                                {colTotal} siswa
                              </Text>
                            </View>
                          ) : (
                            <View style={styles.badgeHeaderTuntas}>
                              <CheckCircle2 size={10} color="#dcfce7" />
                              <Text style={styles.badgeHeaderTuntasText}>Tuntas</Text>
                            </View>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>

                {/* Body Rows (Blok per Kelas, Sel Berwarna Individual per Siswa) */}
                {matrix.rows.map((row, rowIdx) => (
                  <View
                    key={String(row.kelas_id)}
                    style={[
                      styles.tableBodyRow,
                      rowIdx === matrix.rows.length - 1 && { borderBottomWidth: 0 },
                    ]}
                  >
                    {/* Kolom Kelas */}
                    <View style={[styles.tdKelas, { width: KELAS_COL_WIDTH }]}>
                      <Text style={styles.tdKelasName}>{row.nama_kelas}</Text>
                      <Text style={styles.tdKelasMeta}>
                        {row.total_remedial_unik > 0
                          ? `${row.total_remedial_unik} siswa`
                          : 'Tuntas'}
                      </Text>
                    </View>

                    {/* Kolom per Mata Pelajaran */}
                    {matrix.visibleMapelColumns.map((mapel) => {
                      const students = row.cellsByMapelId[mapel.mapel_id] || [];

                      if (students.length === 0) {
                        return (
                          <View
                            key={`${row.kelas_id}-${mapel.mapel_id}`}
                            style={[styles.tdCellTuntasWrap, { width: MAPEL_COL_WIDTH }]}
                          >
                            <Text style={styles.tuntasCellText}>— Tuntas</Text>
                          </View>
                        );
                      }

                      return (
                        <View
                          key={`${row.kelas_id}-${mapel.mapel_id}`}
                          style={[styles.tdCellColumn, { width: MAPEL_COL_WIDTH }]}
                        >
                          {students.map((st, idx) => {
                            const isSusulan = st.reason === 'susulan';
                            const isLastItem = idx === students.length - 1;
                            return (
                              <View
                                key={`${row.kelas_id}-${mapel.mapel_id}-${st.siswa_id}`}
                                style={[
                                  styles.studentSubCell,
                                  isSusulan
                                    ? styles.studentSubCellSusulan
                                    : styles.studentSubCellRemedial,
                                  isLastItem && { borderBottomWidth: 0 },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.studentItemNum,
                                    isSusulan
                                      ? { color: '#be123c' }
                                      : { color: '#A16207' },
                                  ]}
                                >
                                  {idx + 1}.
                                </Text>
                                <Text
                                  style={[
                                    styles.studentItemName,
                                    isSusulan
                                      ? { color: '#7F1D1D' }
                                      : { color: '#713F12' },
                                  ]}
                                >
                                  {st.nama}{' '}
                                  <Text
                                    style={[
                                      styles.statusCodeBold,
                                      isSusulan
                                        ? { color: '#b91c1c' }
                                        : { color: '#854D0E' },
                                    ]}
                                  >
                                    {isSusulan ? '(S)' : '(R)'}
                                  </Text>
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          )}
        </View>
      </ScrollView>

      {/* Bottom Sheet Picker Modal (Mendukung Multi-Pilih) */}
      <Modal
        visible={pickerModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerModal(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalOverlay}
          onPress={() => setPickerModal(null)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 12 },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{pickerConfig?.title || 'Pilih'}</Text>
                {pickerConfig?.isMulti && (
                  <Text style={styles.modalSubtitle}>
                    {pickerConfig.selectedValues.length === 0
                      ? 'Menampilkan semua opsi'
                      : `${pickerConfig.selectedValues.length} dipilih`}
                  </Text>
                )}
              </View>

              {pickerConfig?.isMulti && pickerConfig.selectedValues.length > 0 && (
                <TouchableOpacity
                  onPress={pickerConfig.onResetAll}
                  style={styles.modalResetBtn}
                >
                  <Text style={styles.modalResetText}>Semua</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={() => setPickerModal(null)}
                style={styles.modalCloseBtn}
              >
                <X size={20} color="#4b5563" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalList} showsVerticalScrollIndicator={false}>
              {pickerConfig?.isMulti && (
                <TouchableOpacity
                  style={[
                    styles.modalOption,
                    pickerConfig.selectedValues.length === 0 && styles.modalOptionSelected,
                  ]}
                  onPress={pickerConfig.onResetAll}
                >
                  <View
                    style={[
                      styles.modalCheckbox,
                      pickerConfig.selectedValues.length === 0 && styles.modalCheckboxChecked,
                    ]}
                  >
                    {pickerConfig.selectedValues.length === 0 && (
                      <Check size={13} color="#ffffff" strokeWidth={3} />
                    )}
                  </View>
                  <Text
                    style={[
                      styles.modalOptionText,
                      pickerConfig.selectedValues.length === 0 &&
                        styles.modalOptionTextSelected,
                    ]}
                  >
                    Tampilkan Semua ({pickerConfig.options.length})
                  </Text>
                </TouchableOpacity>
              )}

              {(pickerConfig?.options || []).map((opt) => {
                const isSelected = pickerConfig?.selectedValues.includes(String(opt.value));
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[
                      styles.modalOption,
                      isSelected && styles.modalOptionSelected,
                    ]}
                    onPress={() => pickerConfig?.onToggle(opt.value)}
                  >
                    {pickerConfig?.isMulti && (
                      <View
                        style={[
                          styles.modalCheckbox,
                          isSelected && styles.modalCheckboxChecked,
                        ]}
                      >
                        {isSelected && <Check size={13} color="#ffffff" strokeWidth={3} />}
                      </View>
                    )}

                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.modalOptionText,
                          isSelected && styles.modalOptionTextSelected,
                        ]}
                      >
                        {opt.label}
                      </Text>
                      {opt.sublabel && (
                        <Text style={styles.modalOptionSub}>{opt.sublabel}</Text>
                      )}
                    </View>

                    {!pickerConfig?.isMulti && isSelected && (
                      <Check size={18} color="#1E257F" />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {pickerConfig?.isMulti && (
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.modalApplyBtn}
                  onPress={() => setPickerModal(null)}
                >
                  <Text style={styles.modalApplyBtnText}>Terapkan Filter</Text>
                </TouchableOpacity>
              </View>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  header: {
    paddingBottom: 16,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    elevation: 4,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
  },
  headerSubtitle: {
    color: '#e0e7ff',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerExportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#84D43F',
    paddingHorizontal: 11,
    height: 38,
    borderRadius: 12,
  },
  headerExportText: {
    color: '#1E257F',
    fontSize: 12,
    fontWeight: '800',
  },
  headerBtnDisabled: {
    opacity: 0.55,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 14,
    gap: 12,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48.3%',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  kpiIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiTextWrap: {
    flex: 1,
  },
  kpiLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#6b7280',
    letterSpacing: 0.3,
  },
  kpiValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 4,
  },
  kpiValue: {
    fontSize: 20,
    fontWeight: '900',
    marginTop: 1,
  },
  kpiSubBadge: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#b91c1c',
  },
  filterCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    padding: 14,
    gap: 10,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterHeaderLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4b5563',
  },
  pickerRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  pickerBtnPrimary: {
    backgroundColor: '#ECEEFF',
    borderColor: '#c7d2fe',
  },
  pickerBtnActive: {
    backgroundColor: '#ECEEFF',
    borderColor: '#a5b4fc',
  },
  pickerBtnFull: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pickerBtnPrimaryText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '800',
    color: '#1E257F',
  },
  pickerBtnText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#374151',
  },
  pickerBtnActiveText: {
    color: '#1E257F',
    fontWeight: '800',
  },
  countPill: {
    backgroundColor: '#1E257F',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
    minWidth: 20,
    alignItems: 'center',
  },
  countPillText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
  },
  activeChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  activeChipKelas: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  activeChipKelasText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E257F',
  },
  activeChipMapel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    maxWidth: 180,
  },
  activeChipMapelText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
    flexShrink: 1,
  },
  resetChipsBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  resetChipsText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#dc2626',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    paddingHorizontal: 11,
    height: 42,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#111827',
    paddingVertical: 0,
  },
  clearBtn: {
    padding: 4,
  },
  susulanToggle: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FDECEC',
    borderWidth: 1,
    borderColor: '#F5B7B1',
    borderRadius: 12,
    padding: 10,
  },
  susulanToggleActive: {
    backgroundColor: '#FCDADA',
    borderColor: '#E57373',
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#b91c1c',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxBoxChecked: {
    backgroundColor: '#b91c1c',
    borderColor: '#b91c1c',
  },
  susulanToggleTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#7F1D1D',
  },
  susulanToggleDesc: {
    fontSize: 11,
    color: '#991B1B',
    marginTop: 2,
    lineHeight: 15,
  },
  tableCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    overflow: 'hidden',
  },
  tableCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    backgroundColor: '#ffffff',
  },
  tableCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#1E257F',
  },
  tableCardSub: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 2,
  },
  swipeHintPill: {
    backgroundColor: '#ECEEFF',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  swipeHintText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1E257F',
  },
  legendBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  legendChipRemedial: {
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#EBD66C',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  legendTextRemedial: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#713F12',
  },
  legendChipSusulan: {
    backgroundColor: '#FDECEC',
    borderWidth: 1,
    borderColor: '#F5B7B1',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  legendTextSusulan: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#7F1D1D',
  },
  legendChipTuntas: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  legendTextTuntas: {
    fontSize: 10.5,
    fontWeight: '600',
    fontStyle: 'italic',
    color: '#64748b',
  },
  stateBox: {
    paddingVertical: 44,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  stateTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#374151',
    marginTop: 4,
  },
  stateSub: {
    fontSize: 12,
    color: '#6b7280',
    textAlign: 'center',
    lineHeight: 17,
  },
  horizontalTableWrap: {
    flexGrow: 1,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: 2,
    borderBottomColor: '#14195C',
  },
  thKelas: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 10,
    paddingVertical: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 1,
    borderRightColor: '#5B65C2',
  },
  thKelasText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  thMapel: {
    backgroundColor: '#273096',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRightWidth: 1,
    borderRightColor: '#5B65C2',
    justifyContent: 'space-between',
  },
  thMapelTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ffffff',
    lineHeight: 16,
  },
  thBadgeWrap: {
    flexDirection: 'row',
    marginTop: 6,
  },
  badgeHeaderCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeHeaderCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ffffff',
  },
  badgeHeaderTuntas: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(74,222,128,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(134,239,172,0.4)',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeHeaderTuntasText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#dcfce7',
  },
  tableBodyRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: 2,
    borderBottomColor: '#a5b4fc',
  },
  tdKelas: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRightWidth: 1,
    borderRightColor: '#a5b4fc',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tdKelasName: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#1E257F',
  },
  tdKelasMeta: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#4338ca',
    marginTop: 3,
  },
  tdCellTuntasWrap: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 11,
    paddingVertical: 12,
    borderRightWidth: 1,
    borderRightColor: '#cbd5e1',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tuntasCellText: {
    fontSize: 11.5,
    fontWeight: '500',
    fontStyle: 'italic',
    color: '#64748B',
  },
  tdCellColumn: {
    backgroundColor: '#ffffff',
    borderRightWidth: 1,
    borderRightColor: '#cbd5e1',
  },
  studentSubCell: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderBottomWidth: 1,
  },
  studentSubCellRemedial: {
    backgroundColor: '#FEF9C3',
    borderBottomColor: '#EBD66C',
  },
  studentSubCellSusulan: {
    backgroundColor: '#FDECEC',
    borderBottomColor: '#F5B7B1',
  },
  studentItemNum: {
    fontSize: 11.5,
    fontWeight: '700',
    minWidth: 18,
  },
  studentItemName: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16.5,
  },
  statusCodeBold: {
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '76%',
    paddingTop: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  modalTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#1E257F',
  },
  modalSubtitle: {
    fontSize: 11.5,
    color: '#6b7280',
    marginTop: 2,
  },
  modalResetBtn: {
    backgroundColor: '#fff1f2',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modalResetText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#be123c',
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalList: {
    paddingHorizontal: 12,
    paddingTop: 6,
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    marginVertical: 2,
  },
  modalOptionSelected: {
    backgroundColor: '#ECEEFF',
  },
  modalCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCheckboxChecked: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  modalOptionText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#1f2937',
  },
  modalOptionTextSelected: {
    color: '#1E257F',
    fontWeight: '800',
  },
  modalOptionSub: {
    fontSize: 11.5,
    color: '#6b7280',
    marginTop: 2,
  },
  modalFooter: {
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  modalApplyBtn: {
    backgroundColor: '#1E257F',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalApplyBtnText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '800',
  },
});
