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
import { ChevronLeft, Printer, Search, Lock } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../../services/supabaseClient';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchAllNilaiForRapor,
  parseTingkatNumber,
} from '../utils/nilaiHelper';
import {
  getLegerJenisOptions,
  getLegerJenisLabel,
  resolveLegerAccess,
  buildLegerMatrix,
} from '../utils/legerNilaiHelper';

const escapeHtml = (val: any) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export default function LegerNilaiScreen() {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20);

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
  const [selectedKelasNames, setSelectedKelasNames] = useState<string[]>([]);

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
    const validValues = jenisOptions.map((o) => o.value);
    if (!validValues.includes(jenisNilai)) {
      if (filterSemester === 'Genap' && jenisNilai === 'psas') {
        setJenisNilai('psat_psaj');
      } else if (filterSemester === 'Ganjil' && ['psat_psaj', 'psat', 'psaj'].includes(jenisNilai)) {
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
          userRoles = [jg.jabatan_utama, jg.jabatan_lain_1, jg.jabatan_lain_2, jg.jabatan_lain_3].filter(
            Boolean
          ) as string[];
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
        setSelectedKelasNames(resolved.allowedKelas.map((k: any) => k.nama_kelas));
      }
    } catch (err: any) {
      Alert.alert('Error', `Gagal memuat master Leger Nilai: ${err.message}`);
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
    if (selectedKelasNames.length === 0) {
      setSiswaList([]);
      setNilaiRows([]);
      return;
    }

    setIsLoadingData(true);
    try {
      const { data: siswaData, error: sErr } = await supabase
        .from('data_siswa')
        .select('id, nipd, nisn, nama, kelas, status_keaktifan')
        .in('kelas', selectedKelasNames)
        .eq('status_keaktifan', 'Aktif')
        .order('kelas', { ascending: true })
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
      Alert.alert('Error', `Gagal memuat nilai leger: ${err.message}`);
    } finally {
      setIsLoadingData(false);
    }
  };

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(fetchLegerData);

  useEffect(() => {
    if (!isInitializing && accessInfo.hasAccess) {
      fetchLegerData();
    }
  }, [isInitializing, accessInfo.hasAccess, filterTahun, filterSemester, selectedKelasNames]);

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

  const tingkatGroups = useMemo(() => {
    const groups: Record<number, string[]> = { 7: [], 8: [], 9: [] };
    accessInfo.allowedKelas.forEach((k) => {
      const t = parseTingkatNumber(k.tingkat, k.nama_kelas);
      if (t && groups[t]) groups[t].push(k.nama_kelas);
    });
    return groups;
  }, [accessInfo.allowedKelas]);

  const toggleRombel = (nama: string) => {
    setSelectedKelasNames((prev) =>
      prev.includes(nama) ? prev.filter((n) => n !== nama) : [...prev, nama]
    );
  };

  const showGabunganRank = matrix.selectedRombelCount > 1;
  const rombelSummaryLabel =
    selectedKelasNames.length === 0
      ? '-'
      : accessInfo.allowedKelas.length > 1 &&
        selectedKelasNames.length === accessInfo.allowedKelas.length
      ? `Seluruh Rombel (${selectedKelasNames.length})`
      : selectedKelasNames.join(', ');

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
            ${showGabunganRank ? `<td class="c">${row.rankGabungan !== null ? `#${row.rankGabungan}` : '-'}</td>` : ''}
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
          ${showGabunganRank ? '<td></td>' : ''}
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
              ${showGabunganRank ? '<th>Rank Gabungan</th>' : ''}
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
      Alert.alert('Error', `Gagal membuat PDF leger: ${err.message}`);
    } finally {
      setIsPrinting(false);
    }
  };

  if (!isInitializing && !accessInfo.hasAccess) {
    return (
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 20) + 12 }]}>
          <View style={styles.headerRow}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <ChevronLeft color="#fff" size={24} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Leger Nilai</Text>
          </View>
        </View>
        <View style={styles.lockedCard}>
          <Lock size={36} color="#9ca3af" />
          <Text style={styles.lockedTitle}>Akses Terbatas</Text>
          <Text style={styles.lockedSub}>
            Halaman ini khusus Wali Kelas (rombel walinya) serta Operator, Kepala Sekolah, Waka Kurikulum, atau Admin.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 20) + 12 }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Leger Nilai Semester</Text>
        </View>
        <Text style={styles.headerSubtitle}>
          {accessInfo.canViewAllRombel
            ? 'Mode Operator/Admin • dapat memfilter seluruh rombel'
            : 'Mode Wali Kelas • rombel wali Bapak/Ibu'}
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
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Tahun Pelajaran</Text>
              <View style={styles.pickerWrap}>
                <Picker selectedValue={filterTahun} onValueChange={setFilterTahun}>
                  {tahunOptions.map((tp) => (
                    <Picker.Item key={tp} label={tp} value={tp} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Semester</Text>
              <View style={styles.pickerWrap}>
                <Picker selectedValue={filterSemester} onValueChange={setFilterSemester}>
                  <Picker.Item label="Ganjil" value="Ganjil" />
                  <Picker.Item label="Genap" value="Genap" />
                </Picker>
              </View>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1.3 }}>
              <Text style={styles.label}>Jenis Nilai</Text>
              <View style={[styles.pickerWrap, styles.pickerHighlight]}>
                <Picker selectedValue={jenisNilai} onValueChange={setJenisNilai}>
                  {jenisOptions.map((opt) => (
                    <Picker.Item key={opt.value} label={opt.label} value={opt.value} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Urutkan</Text>
              <View style={styles.pickerWrap}>
                <Picker selectedValue={sortBy} onValueChange={(v) => setSortBy(v)}>
                  <Picker.Item label="Abjad" value="nama" />
                  <Picker.Item label="Peringkat" value="peringkat" />
                </Picker>
              </View>
            </View>
          </View>

          {/* MULTI ROMBEL CHIPS */}
          <View style={styles.rombelHeaderRow}>
            <Text style={styles.label}>Rombel ({selectedKelasNames.length}/{accessInfo.allowedKelas.length})</Text>
            {(accessInfo.canViewAllRombel || accessInfo.allowedKelas.length > 1) && (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  style={styles.miniActionBtn}
                  onPress={() => setSelectedKelasNames(accessInfo.allowedKelas.map((k) => k.nama_kelas))}
                >
                  <Text style={styles.miniActionText}>Semua</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.miniActionBtnMuted}
                  onPress={() => setSelectedKelasNames([])}
                >
                  <Text style={styles.miniActionTextMuted}>Reset</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {accessInfo.canViewAllRombel && (
            <View style={styles.quickTingkatRow}>
              {[7, 8, 9].map((t) =>
                tingkatGroups[t].length > 0 ? (
                  <TouchableOpacity
                    key={t}
                    style={styles.tingkatChip}
                    onPress={() => setSelectedKelasNames(tingkatGroups[t])}
                  >
                    <Text style={styles.tingkatChipText}>Kelas {t}</Text>
                  </TouchableOpacity>
                ) : null
              )}
            </View>
          )}

          {!accessInfo.canViewAllRombel && accessInfo.allowedKelas.length === 1 ? (
            <View style={styles.lockedRombelPill}>
              <Lock size={13} color="#1E257F" />
              <Text style={styles.lockedRombelText}>
                Kelas {accessInfo.allowedKelas[0].nama_kelas} (Wali Kelas)
              </Text>
            </View>
          ) : (
            <View style={styles.chipsWrap}>
              {accessInfo.allowedKelas.map((k) => {
                const active = selectedKelasNames.includes(k.nama_kelas);
                return (
                  <TouchableOpacity
                    key={k.id}
                    style={[styles.rombelChip, active && styles.rombelChipActive]}
                    onPress={() => toggleRombel(k.nama_kelas)}
                  >
                    <Text style={[styles.rombelChipText, active && styles.rombelChipTextActive]}>
                      {k.nama_kelas}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <View style={styles.searchWrap}>
            <Search size={16} color="#9ca3af" />
            <TextInput
              style={styles.searchInput}
              placeholder="Cari nama siswa / NIPD / kelas..."
              placeholderTextColor="#9ca3af"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
        </View>

        {/* RINGKASAN KPI */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Siswa</Text>
            <Text style={styles.kpiValue}>{matrix.summary.totalSiswa}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Rata-rata</Text>
            <Text style={[styles.kpiValue, { color: '#1E257F' }]}>
              {matrix.summary.avgKeseluruhan !== null ? matrix.summary.avgKeseluruhan.toFixed(1) : '-'}
            </Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Tuntas</Text>
            <Text style={[styles.kpiValue, { color: '#15803d' }]}>{matrix.summary.siswaTuntasSemua}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>&lt; KKM</Text>
            <Text style={[styles.kpiValue, { color: '#b91c1c' }]}>{matrix.summary.totalSelBelowKkm}</Text>
          </View>
        </View>

        {/* DAFTAR LEGER SISWA */}
        {isInitializing || isLoadingData ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#1E257F" />
            <Text style={styles.loadingText}>Memuat seluruh nilai semester...</Text>
          </View>
        ) : filteredRows.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>Belum ada data siswa/nilai pada filter yang dipilih.</Text>
          </View>
        ) : (
          filteredRows.map((row, idx) => (
            <View key={row.id || row.nipd} style={styles.studentCard}>
              <View style={styles.studentTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.studentName}>
                    {idx + 1}. {row.nama}
                  </Text>
                  <Text style={styles.studentMeta}>
                    Kelas {row.kelas} &bull; NIPD {row.nipd || '-'}
                  </Text>
                </View>
                <View style={styles.rankGroup}>
                  {row.rankRombel !== null && (
                    <View style={styles.rankRombelBadge}>
                      <Text style={styles.rankRombelText}>Rombel #{row.rankRombel}</Text>
                    </View>
                  )}
                  {showGabunganRank && row.rankGabungan !== null && (
                    <View style={styles.rankGabunganBadge}>
                      <Text style={styles.rankGabunganText}>Gab #{row.rankGabungan}</Text>
                    </View>
                  )}
                </View>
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
                      <Text style={[styles.scoreCode, below && styles.scoreTextRed]} numberOfLines={1}>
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
                  <Text style={styles.belowBadgeText}>{row.belowKkmCount} mapel &lt; KKM</Text>
                )}
              </View>
            </View>
          ))
        )}

        <View style={{ height: 110 + bottomPadding }} />
      </ScrollView>

      {matrix.rows.length > 0 && (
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
                <Printer color="#fff" size={19} />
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
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: { backgroundColor: '#1E257F', paddingBottom: 18, paddingHorizontal: 20 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  backBtn: { marginRight: 14 },
  headerTitle: { fontSize: 21, fontWeight: 'bold', color: '#fff' },
  headerSubtitle: { color: '#e0e7ff', fontSize: 12 },

  content: { flex: 1, padding: 14 },
  cardBox: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  label: { fontSize: 11.5, fontWeight: 'bold', color: '#6b7280', marginBottom: 4, textTransform: 'uppercase' },
  pickerWrap: {
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 10,
    marginBottom: 10,
    overflow: 'hidden',
  },
  pickerHighlight: {
    backgroundColor: '#ECEEFF',
    borderColor: '#C7D2FE',
  },
  rombelHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  miniActionBtn: { backgroundColor: '#ECEEFF', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6 },
  miniActionText: { fontSize: 11, fontWeight: '700', color: '#1E257F' },
  miniActionBtnMuted: { backgroundColor: '#f3f4f6', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6 },
  miniActionTextMuted: { fontSize: 11, fontWeight: '600', color: '#4b5563' },
  quickTingkatRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  tingkatChip: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  tingkatChipText: { fontSize: 11, fontWeight: '700', color: '#1E257F' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  rombelChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  rombelChipActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  rombelChipText: { fontSize: 12, fontWeight: '700', color: '#374151' },
  rombelChipTextActive: { color: '#fff' },
  lockedRombelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    marginBottom: 10,
  },
  lockedRombelText: { fontSize: 12.5, fontWeight: 'bold', color: '#1E257F' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 13, color: '#111827' },

  kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  kpiCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    elevation: 1,
  },
  kpiLabel: { fontSize: 10, fontWeight: '700', color: '#6b7280', textTransform: 'uppercase' },
  kpiValue: { fontSize: 17, fontWeight: 'bold', color: '#111827', marginTop: 2 },

  centerBox: { paddingVertical: 40, alignItems: 'center' },
  loadingText: { marginTop: 8, color: '#6b7280', fontSize: 13 },
  emptyBox: { backgroundColor: '#fff', padding: 24, borderRadius: 14, alignItems: 'center' },
  emptyText: { color: '#6b7280', fontSize: 13, textAlign: 'center' },

  studentCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  studentTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 10 },
  studentName: { fontSize: 14, fontWeight: 'bold', color: '#111827' },
  studentMeta: { fontSize: 11.5, color: '#6b7280', marginTop: 1 },
  rankGroup: { alignItems: 'flex-end', gap: 4 },
  rankRombelBadge: { backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  rankRombelText: { fontSize: 10.5, fontWeight: '700', color: '#92400E' },
  rankGabunganBadge: { backgroundColor: '#ECEEFF', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  rankGabunganText: { fontSize: 10.5, fontWeight: '700', color: '#1E257F' },

  scoreGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  scoreTile: {
    minWidth: 54,
    paddingVertical: 5,
    paddingHorizontal: 7,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  scoreTileRed: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  scoreCode: { fontSize: 9.5, fontWeight: '700', color: '#64748b' },
  scoreVal: { fontSize: 13, fontWeight: 'bold', color: '#0f172a', marginTop: 1 },
  scoreTextRed: { color: '#B91C1C' },

  studentFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  studentFooterText: { fontSize: 12, color: '#475569' },
  boldNavy: { fontWeight: 'bold', color: '#1E257F' },
  belowBadgeText: { fontSize: 11, fontWeight: '700', color: '#B91C1C' },

  lockedCard: {
    margin: 20,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
  },
  lockedTitle: { fontSize: 16, fontWeight: 'bold', color: '#1f2937', marginTop: 10 },
  lockedSub: { fontSize: 13, color: '#6b7280', textAlign: 'center', marginTop: 6 },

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
