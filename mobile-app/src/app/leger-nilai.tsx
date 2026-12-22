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
import { ChevronLeft, Printer, Search, Lock, RefreshCw, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../../services/supabaseClient';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchAllNilaiForRapor,
} from '../utils/nilaiHelper';
import {
  getLegerJenisOptions,
  getLegerJenisLabel,
  resolveLegerAccess,
  buildLegerMatrix,
} from '../utils/legerNilaiHelper';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

const escapeHtml = (val: any) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export default function LegerNilaiScreen() {
  const insets = useSafeAreaInsets();
  const { keyboardHeight, isKeyboardVisible } = useKeyboardInset();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;

  const bottomSafe = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 16);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);
  const [jenisNilai, setJenisNilai] = useState('akhir');
  const [sortBy, setSortBy] = useState<'nama' | 'peringkat'>('nama');
  const [searchQuery, setSearchQuery] = useState('');

  const [schoolName, setSchoolName] = useState('SMP IT Hidayatul Mubtadi-ien');
  const [accessInfo, setAccessInfo] = useState<{
    hasAccess: boolean;
    canViewAllRombel: boolean;
    scopeMode: string;
    allowedKelas: any[];
  }>({
    hasAccess: true,
    canViewAllRombel: false,
    scopeMode: 'loading',
    allowedKelas: [],
  });
  const [selectedKelas, setSelectedKelas] = useState<string>('');

  const [mapelList, setMapelList] = useState<any[]>([]);
  const [siswaList, setSiswaList] = useState<any[]>([]);
  const [nilaiRows, setNilaiRows] = useState<any[]>([]);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

  const jenisOptions = useMemo(() => getLegerJenisOptions(filterSemester), [filterSemester]);
  const jenisLabel = useMemo(
    () => getLegerJenisLabel(jenisNilai, filterSemester),
    [jenisNilai, filterSemester]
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

  useEffect(() => {
    const validValues = jenisOptions.map((o) => o.value);
    if (!validValues.includes(jenisNilai)) {
      if (filterSemester === 'Genap' && jenisNilai === 'psas') {
        setJenisNilai('psat_psaj');
      } else if (
        filterSemester === 'Ganjil' &&
        ['psat_psaj', 'psat', 'psaj'].includes(jenisNilai)
      ) {
        setJenisNilai('psas');
      } else {
        setJenisNilai('akhir');
      }
    }
  }, [filterSemester, jenisOptions, jenisNilai]);

  const initMaster = async () => {
    setIsInitializing(true);
    try {
      const [userSession, storedPerms, kelasRes, mapelRes, lembagaRes] = await Promise.all([
        AsyncStorage.getItem('user_guru'),
        AsyncStorage.getItem('user_permissions'),
        supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true }),
        supabase
          .from('data_mapel')
          .select('*, kkm_mapel(kkm_akademik)')
          .not('urutan', 'is', null)
          .order('urutan', { ascending: true }),
        supabase.from('data_lembaga').select('nama_lembaga').limit(1).maybeSingle(),
      ]);

      if (kelasRes.error) throw kelasRes.error;
      if (mapelRes.error) throw mapelRes.error;

      if (lembagaRes?.data?.nama_lembaga) {
        setSchoolName(lembagaRes.data.nama_lembaga);
      }

      const userObj = userSession ? JSON.parse(userSession) : null;
      const permissions: string[] = storedPerms ? JSON.parse(storedPerms) : [];

      let userRoles: string[] = [];
      if (userObj?.id) {
        const { data: jg } = await supabase
          .from('jabatan_guru')
          .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
          .eq('guru_id', userObj.id)
          .maybeSingle();
        if (jg) {
          userRoles = [
            jg.jabatan_utama,
            jg.jabatan_lain_1,
            jg.jabatan_lain_2,
            jg.jabatan_lain_3,
          ].filter(Boolean) as string[];
        }
      }

      const resolved = resolveLegerAccess({
        userObj,
        userRoles,
        permissions,
        allKelas: kelasRes.data || [],
      });

      setAccessInfo(resolved);
      setMapelList(mapelRes.data || []);

      if (resolved.allowedKelas.length > 0) {
        setSelectedKelas(resolved.allowedKelas[0].nama_kelas);
      }
    } catch (err: any) {
      Alert.alert('Error', `Gagal memuat master Leger Nilai: ${err?.message || ''}`);
    } finally {
      setIsInitializing(false);
    }
  };

  useEffect(() => {
    initMaster();
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      initMaster();
    });
    return () => listener.remove();
  }, []);

  const fetchLegerData = async () => {
    if (!selectedKelas) {
      setSiswaList([]);
      setNilaiRows([]);
      return;
    }

    setIsLoadingData(true);
    try {
      const { data: siswaData, error: sErr } = await supabase
        .from('data_siswa')
        .select('id, nipd, nisn, nama, kelas, status_keaktifan')
        .eq('kelas', selectedKelas)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (sErr) throw sErr;

      const cleanSiswa = siswaData || [];
      const nipds = cleanSiswa.map((s: any) => String(s.nipd || '').trim()).filter(Boolean);

      const allNilai = await fetchAllNilaiForRapor(supabase, {
        nipds,
        tahunAjaran: filterTahun,
        semester: filterSemester,
      });

      setSiswaList(cleanSiswa);
      setNilaiRows(allNilai || []);
    } catch (err: any) {
      Alert.alert('Error', `Gagal memuat nilai leger: ${err?.message || ''}`);
    } finally {
      setIsLoadingData(false);
    }
  };

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(fetchLegerData);

  useEffect(() => {
    if (!isInitializing && accessInfo.hasAccess) {
      fetchLegerData();
    }
  }, [isInitializing, accessInfo.hasAccess, filterTahun, filterSemester, selectedKelas]);

  const matrix = useMemo(
    () =>
      buildLegerMatrix({
        siswaList,
        mapelList,
        nilaiRows,
        jenisKey: jenisNilai,
        sortBy,
      }),
    [siswaList, mapelList, nilaiRows, jenisNilai, sortBy]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return matrix.rows;
    return matrix.rows.filter(
      (r) =>
        r.nama.toLowerCase().includes(q) ||
        r.nipd.toLowerCase().includes(q) ||
        r.nisn.toLowerCase().includes(q) ||
        r.kelas.toLowerCase().includes(q)
    );
  }, [matrix.rows, searchQuery]);

  const rombelSummaryLabel = selectedKelas ? `Kelas ${selectedKelas}` : '-';
  const showSkeleton = isInitializing || isLoadingData;

  const handlePrintPdf = async () => {
    if (matrix.rows.length === 0) {
      Alert.alert('Perhatian', 'Tidak ada data siswa untuk dicetak.');
      return;
    }

    setIsPrinting(true);
    try {
      const cols = matrix.mapelColumns;
      const rowsHtml = matrix.rows
        .map(
          (row, idx) => `
          <tr>
            <td class="c">${idx + 1}</td>
            <td class="l"><b>${escapeHtml(row.nama)}</b></td>
            <td class="c">${escapeHtml(row.kelas)}</td>
            ${cols
              .map((col) => {
                const cell = row.scoresByMapel[col.id];
                const val = cell?.value;
                return `<td class="c ${cell?.belowKkm ? 'red' : ''}">${val !== null && val !== undefined ? val : '-'}</td>`;
              })
              .join('')}
            <td class="c sum">${row.jumlah !== null ? row.jumlah : '-'}</td>
            <td class="c sum">${row.rataRata !== null ? row.rataRata.toFixed(1) : '-'}</td>
            <td class="c">${row.rankRombel !== null ? `#${row.rankRombel}` : '-'}</td>
          </tr>`
        )
        .join('');

      const footerHtml = `
        <tr class="foot">
          <td colspan="3" class="l">RATA-RATA PER MATA PELAJARAN</td>
          ${cols
            .map((col) => {
              const avg = matrix.mapelAverages[col.id]?.avg;
              return `<td class="c">${avg !== null && avg !== undefined ? avg.toFixed(1) : '-'}</td>`;
            })
            .join('')}
          <td class="c">-</td>
          <td class="c">${matrix.summary.avgKeseluruhan !== null ? matrix.summary.avgKeseluruhan.toFixed(1) : '-'}</td>
          <td></td>
        </tr>`;

      const html = `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><style>
        @page { size: A4 landscape; margin: 10mm; }
        body { font-family: Arial, Helvetica, sans-serif; font-size: 8.5pt; color: #000; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        h2 { text-align: center; font-size: 12pt; margin: 0 0 3px; }
        .sub { text-align: center; font-size: 8.5pt; margin-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; }
        thead { display: table-header-group; }
        tr { break-inside: avoid; page-break-inside: avoid; }
        th, td { border: 1px solid #334155; padding: 3px 4px; }
        th { background: #1E257F; color: #fff; text-align: center; font-size: 7.5pt; }
        th .kkm { display: block; font-size: 6.5pt; font-weight: normal; color: #c7d2fe; }
        td.c { text-align: center; }
        td.l { text-align: left; }
        td.red { background: #fee2e2 !important; color: #b91c1c !important; font-weight: bold; }
        td.sum { background: #eef2ff; font-weight: bold; color: #1E257F; }
        tr.foot td { background: #eceeff; font-weight: bold; color: #1E257F; }
      </style></head><body>
        <h2>LEGER NILAI SEMESTER — ${escapeHtml(jenisLabel.toUpperCase())}</h2>
        <div class="sub">${escapeHtml(schoolName)} &bull; TP ${escapeHtml(filterTahun)} &bull; Semester ${escapeHtml(filterSemester)} &bull; Rombel: ${escapeHtml(rombelSummaryLabel)}</div>
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Nama Siswa</th>
              <th>Kelas</th>
              ${cols.map((c) => `<th>${escapeHtml(c.kode_mapel)}<span class="kkm">KKM ${c.kkm}</span></th>`).join('')}
              <th>Jml</th>
              <th>Rata</th>
              <th>Rank Rombel</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>${footerHtml}</tfoot>
        </table>
      </body></html>`;

      const { uri } = await Print.printToFileAsync({ html, base64: false });
      await Sharing.shareAsync(uri, {
        UTI: '.pdf',
        mimeType: 'application/pdf',
        dialogTitle: `Leger_Nilai_${filterSemester}.pdf`,
      });
    } catch (err: any) {
      Alert.alert('Error', `Gagal membuat PDF leger: ${err?.message || ''}`);
    } finally {
      setIsPrinting(false);
    }
  };

  if (!isInitializing && !accessInfo.hasAccess) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
        <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.headerBtn}
            hitSlop={8}
            accessibilityLabel="Kembali"
          >
            <ChevronLeft color="#FFFFFF" size={24} />
          </TouchableOpacity>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle}>Leger Nilai</Text>
            <Text style={styles.headerSubtitle}>Akses khusus wali kelas &amp; operator</Text>
          </View>
        </View>
        <View style={styles.lockedCard}>
          <Lock size={34} color="#64748B" />
          <Text style={styles.lockedTitle}>Akses Terbatas</Text>
          <Text style={styles.lockedSub}>
            Halaman ini khusus Wali Kelas (rombel walinya) serta Operator, Kepala Sekolah, Waka
            Kurikulum, atau Admin.
          </Text>
        </View>
      </View>
    );
  }

  const renderListHeader = () => (
    <View style={styles.topStack}>
      {/* KPI Seragam Putih (2x2 Grid Golden Ratio) */}
      <View style={styles.kpiGrid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>TOTAL SISWA</Text>
          <Text style={styles.kpiValue}>{showSkeleton ? '—' : matrix.summary.totalSiswa}</Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {rombelSummaryLabel}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>RATA-RATA</Text>
          <Text style={[styles.kpiValue, { color: '#1E257F' }]}>
            {showSkeleton
              ? '—'
              : matrix.summary.avgKeseluruhan !== null
                ? matrix.summary.avgKeseluruhan.toFixed(1)
                : '-'}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {jenisLabel}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>TUNTAS SEMUA</Text>
          <Text style={[styles.kpiValue, { color: '#15803D' }]}>
            {showSkeleton ? '—' : matrix.summary.siswaTuntasSemua}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            dari {matrix.summary.countSiswaDenganNilai} bernilai
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>SEL &lt; KKM</Text>
          <Text
            style={[
              styles.kpiValue,
              { color: matrix.summary.totalSelBelowKkm > 0 ? '#B91C1C' : '#15803D' },
            ]}
          >
            {showSkeleton ? '—' : matrix.summary.totalSelBelowKkm}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {matrix.summary.totalSelBelowKkm > 0 ? 'Perlu perhatian' : 'Semua tuntas'}
          </Text>
        </View>
      </View>

      {/* FILTER CARD */}
      <View style={styles.filterCard}>
        <View style={styles.twoColRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>TAHUN PELAJARAN</Text>
            <View style={styles.pickerWrap}>
              <Picker selectedValue={filterTahun} onValueChange={setFilterTahun}>
                {tahunOptions.map((tp) => (
                  <Picker.Item key={tp} label={tp} value={tp} />
                ))}
              </Picker>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>SEMESTER</Text>
            <View style={styles.pickerWrap}>
              <Picker selectedValue={filterSemester} onValueChange={setFilterSemester}>
                <Picker.Item label="Ganjil" value="Ganjil" />
                <Picker.Item label="Genap" value="Genap" />
              </Picker>
            </View>
          </View>
        </View>

        <View style={styles.twoColRow}>
          <View style={{ flex: 1.3 }}>
            <Text style={styles.fieldLabel}>JENIS NILAI</Text>
            <View style={[styles.pickerWrap, styles.pickerHighlight]}>
              <Picker selectedValue={jenisNilai} onValueChange={setJenisNilai}>
                {jenisOptions.map((opt) => (
                  <Picker.Item key={opt.value} label={opt.label} value={opt.value} />
                ))}
              </Picker>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>URUTKAN</Text>
            <View style={styles.pickerWrap}>
              <Picker selectedValue={sortBy} onValueChange={(v) => setSortBy(v)}>
                <Picker.Item label="Abjad" value="nama" />
                <Picker.Item label="Peringkat" value="peringkat" />
              </Picker>
            </View>
          </View>
        </View>

        <View>
          <Text style={styles.fieldLabel}>FILTER KELAS</Text>
          {!accessInfo.canViewAllRombel && accessInfo.allowedKelas.length === 1 ? (
            <View style={styles.lockedRombelPill}>
              <Lock size={14} color="#1E257F" />
              <Text style={styles.lockedRombelText}>
                Kelas {accessInfo.allowedKelas[0].nama_kelas} (Wali Kelas)
              </Text>
            </View>
          ) : (
            <View style={styles.pickerWrap}>
              <Picker selectedValue={selectedKelas} onValueChange={setSelectedKelas}>
                {accessInfo.allowedKelas.length === 0 && (
                  <Picker.Item label="-- Tidak ada kelas --" value="" />
                )}
                {accessInfo.allowedKelas.map((k) => (
                  <Picker.Item
                    key={k.id}
                    label={`Kelas ${k.nama_kelas}${k.wali_kelas_nama ? ` — ${k.wali_kelas_nama}` : ''}`}
                    value={k.nama_kelas}
                  />
                ))}
              </Picker>
            </View>
          )}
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
            Leger Nilai Semester
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {accessInfo.canViewAllRombel
              ? 'Mode Operator/Admin • pilih kelas'
              : 'Mode Wali Kelas • kelas wali Anda'}
          </Text>
        </View>

        <TouchableOpacity
          onPress={fetchLegerData}
          disabled={showSkeleton || !selectedKelas}
          style={[styles.headerBtn, (showSkeleton || !selectedKelas) && { opacity: 0.5 }]}
          activeOpacity={0.75}
          accessibilityLabel="Muat ulang leger nilai"
        >
          <RefreshCw color="#FFFFFF" size={18} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={showSkeleton ? [] : filteredRows}
        keyExtractor={(item) => String(item.id || item.nipd)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          {
            paddingBottom:
              (matrix.rows.length > 0 && !isKeyboardVisible ? 96 : 24) +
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
              <Text style={styles.emptyTitle}>Belum Ada Data Leger</Text>
              <Text style={styles.emptyText}>
                Belum ada data siswa atau nilai pada kelas dan periode yang dipilih.
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item: row, index: idx }) => (
          <View style={styles.studentCard}>
            <View style={styles.studentTopRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.studentName}>
                  {idx + 1}. {row.nama}
                </Text>
                <Text style={styles.studentMeta}>
                  Kelas {row.kelas} &bull; NIPD {row.nipd || '-'}
                </Text>
              </View>
              {row.rankRombel !== null && (
                <View style={styles.rankRombelBadge}>
                  <Text style={styles.rankRombelText}>Rank #{row.rankRombel}</Text>
                </View>
              )}
            </View>

            <View style={styles.scoreGrid}>
              {matrix.mapelColumns.map((col) => {
                const cell = row.scoresByMapel[col.id];
                const val = cell?.value;
                const below = Boolean(cell?.belowKkm);
                return (
                  <View
                    key={col.id}
                    style={[styles.scoreTile, below && styles.scoreTileRed]}
                  >
                    <Text
                      style={[styles.scoreCode, below && styles.scoreTextRed]}
                      numberOfLines={1}
                    >
                      {col.kode_mapel}
                    </Text>
                    <Text style={[styles.scoreVal, below && styles.scoreTextRed]}>
                      {val !== null && val !== undefined ? val : '-'}
                    </Text>
                  </View>
                );
              })}
            </View>

            <View style={styles.studentFooterRow}>
              <Text style={styles.studentFooterText}>
                Jumlah: <Text style={styles.boldNavy}>{row.jumlah ?? '-'}</Text>
              </Text>
              <Text style={styles.studentFooterText}>
                Rata-rata:{' '}
                <Text style={styles.boldNavy}>
                  {row.rataRata !== null ? row.rataRata.toFixed(1) : '-'}
                </Text>
              </Text>
              {row.belowKkmCount > 0 && (
                <Text style={styles.belowBadgeText}>{row.belowKkmCount} &lt; KKM</Text>
              )}
            </View>
          </View>
        )}
      />

      {matrix.rows.length > 0 && !isKeyboardVisible && (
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
                <Text style={styles.btnPrintFullText}>Cetak / Bagikan PDF Leger (A4)</Text>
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

  listContent: { padding: GOLDEN.space.md, gap: 10 },
  topStack: { gap: 14, marginBottom: 4 },

  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GOLDEN.space.sm,
  },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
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
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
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
  pickerWrap: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    overflow: 'hidden',
  },
  pickerHighlight: {
    backgroundColor: '#ECEEFF',
    borderColor: '#C7D2FE',
  },
  lockedRombelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: GOLDEN.radius.md,
  },
  lockedRombelText: { fontSize: 13, fontWeight: '700', color: '#1E257F' },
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

  skeletonStack: { gap: 10 },
  skeletonCard: {
    height: 130,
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
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  studentTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  studentName: { fontSize: 14.5, fontWeight: '700', color: '#0F172A' },
  studentMeta: { fontSize: 11.5, color: '#64748B', marginTop: 2 },
  rankRombelBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: GOLDEN.radius.pill,
  },
  rankRombelText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
    fontVariant: ['tabular-nums'],
  },

  scoreGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  scoreTile: {
    minWidth: 54,
    paddingVertical: 6,
    paddingHorizontal: 7,
    borderRadius: GOLDEN.radius.sm + 2,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  scoreTileRed: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  scoreCode: { fontSize: 9.5, fontWeight: '700', color: '#64748B' },
  scoreVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  scoreTextRed: { color: '#B91C1C' },

  studentFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  studentFooterText: { fontSize: 12, color: '#475569' },
  boldNavy: { fontWeight: '700', color: '#1E257F', fontVariant: ['tabular-nums'] },
  belowBadgeText: { fontSize: 11, fontWeight: '700', color: '#B91C1C' },

  lockedCard: {
    margin: GOLDEN.space.md,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.lg,
    alignItems: 'center',
  },
  lockedTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', marginTop: 10 },
  lockedSub: { fontSize: 13, color: '#64748B', textAlign: 'center', marginTop: 6, lineHeight: 19 },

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
