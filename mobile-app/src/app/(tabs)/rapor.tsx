import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  DeviceEventEmitter,
  ToastAndroid,
  Platform,
  RefreshControl,
  StatusBar,
  Animated,
  Alert,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { ChevronLeft, Award, RefreshCw, Info } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { supabase } from '../../../services/supabaseClient';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  extractTpIdsFromNilaiRows,
  buildCapaianKompetensiFromNilaiMapel,
  buildCapaianKompetensiPartsFromNilaiMapel,
  filterMapelForRapor,
  resolveMapelKkm,
  isScoreBelowKkm,
  groupMapelForRapor,
  fetchAllNilaiForRapor,
} from '../../utils/nilaiHelper';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

export default function RaporScreen() {
  const insets = useSafeAreaInsets();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;
  const fetchSeqRef = useRef(0);
  const bottomSafe = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 16);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);
  const [loading, setLoading] = useState(true);
  const [raporData, setRaporData] = useState<any>(null);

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

  const fetchRapor = async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const localUserStr = await AsyncStorage.getItem('user_siswa');
      const {
        data: { session },
      } = await supabase.auth.getSession();

      let user: any = null;
      if (localUserStr) {
        user = JSON.parse(localUserStr);
      } else if (session?.user?.email) {
        const { data } = await supabase
          .from('data_siswa')
          .select('*')
          .eq('email', session.user.email)
          .maybeSingle();
        user = data;
      }

      if (seq !== fetchSeqRef.current) return;
      if (!user) {
        setRaporData(null);
        return;
      }

      const nipd = String(user.nipd || user.nisn || user.nis || '').trim();
      const siswaId = user.id;

      const [siswaRes, lembagaRes, mapelRes, nilaiData] = await Promise.all([
        nipd
          ? supabase.from('data_siswa').select('*').eq('nipd', nipd).maybeSingle()
          : Promise.resolve({ data: user }),
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase
          .from('data_mapel')
          .select('*, kkm_mapel(kkm_akademik)')
          .not('urutan', 'is', null)
          .order('urutan', { ascending: true }),
        nipd
          ? fetchAllNilaiForRapor(supabase, {
              nipds: [nipd],
              tahunAjaran: filterTahun,
              semester: filterSemester,
            })
          : Promise.resolve([]),
      ]);

      if (seq !== fetchSeqRef.current) return;

      const siswa = siswaRes.data || user;
      const lembagaData = lembagaRes.data || null;
      const mapelData = mapelRes.data || [];
      const tpIds = extractTpIdsFromNilaiRows(nilaiData || []);

      const [kelasRes, tpRes, ekskulRes, kokuRes, presensiRes, catatanRes] = await Promise.all([
        siswa?.kelas
          ? supabase.from('data_kelas').select('*').eq('nama_kelas', siswa.kelas).maybeSingle()
          : Promise.resolve({ data: null }),
        tpIds.length > 0
          ? supabase.from('tujuan_pembelajaran').select('id, tujuan_pembelajaran').in('id', tpIds)
          : Promise.resolve({ data: [] }),
        siswaId
          ? supabase
              .from('anggota_ekskul')
              .select(
                `siswa_id, predikat, deskripsi, data_ekskul!inner ( nama_ekskul, tahun_ajaran, semester )`
              )
              .eq('siswa_id', siswaId)
              .eq('data_ekskul.tahun_ajaran', filterTahun)
              .eq('data_ekskul.semester', filterSemester)
          : Promise.resolve({ data: [] }),
        siswaId
          ? supabase
              .from('anggota_kokurikuler')
              .select(
                `siswa_id, predikat, deskripsi, data_kokurikuler!inner ( nama_projek, tahun_ajaran, semester )`
              )
              .eq('siswa_id', siswaId)
              .eq('data_kokurikuler.tahun_ajaran', filterTahun)
              .eq('data_kokurikuler.semester', filterSemester)
          : Promise.resolve({ data: [] }),
        nipd
          ? supabase
              .from('presensi_siswa')
              .select('nipd, status')
              .eq('nipd', nipd)
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
          : Promise.resolve({ data: [] }),
        nipd
          ? supabase
              .from('catatan_wali')
              .select('*')
              .eq('nipd', nipd)
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      if (seq !== fetchSeqRef.current) return;

      const filteredMapelData = filterMapelForRapor(mapelData);
      const mapelWithNilai = filteredMapelData.map((m: any) => {
        const nilaiMapel = (nilaiData || []).filter((n: any) => String(n.id_mapel) === String(m.id));
        let total = 0;
        let count = 0;

        const slotGroups = [
          ['Tugas 1'],
          ['Tugas 2'],
          ['Tugas 3'],
          ['Tugas 4'],
          ['Tugas'],
          ['PTS', 'PSTS'],
          ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'],
          ['Ujian Praktik', 'Ujian Praktek', 'Praktik', 'Praktek'],
        ];

        slotGroups.forEach((aliases) => {
          const n = nilaiMapel.find((x: any) => aliases.includes(x.jenis_nilai));
          if (n && n.nilai_siswa !== null && n.nilai_siswa !== undefined && n.nilai_siswa !== '') {
            total += Number(n.nilai_siswa);
            count++;
          }
        });

        const nilaiAkhir = count > 0 ? Math.round(total / count) : null;
        const capaian_kompetensi_parts = buildCapaianKompetensiPartsFromNilaiMapel(
          nilaiMapel,
          tpRes.data || []
        );
        const capaian_kompetensi = buildCapaianKompetensiFromNilaiMapel(
          nilaiMapel,
          tpRes.data || []
        );

        return {
          ...m,
          kkm: resolveMapelKkm(m),
          nilai_akhir: nilaiAkhir,
          capaian_kompetensi: capaian_kompetensi || '-',
          capaian_kompetensi_parts,
        };
      });

      const { mapelGroups } = groupMapelForRapor(mapelWithNilai);

      const formatEkskul = (ekskulRes.data || []).map((e: any) => {
        const desc = e.deskripsi || '';
        const predikatText = e.predikat ? `[Predikat: ${e.predikat}] ` : '';
        const fullKet = `${predikatText}${desc}`.trim();
        return {
          nama_ekskul: e.data_ekskul?.nama_ekskul || 'Ekstrakurikuler',
          keterangan:
            fullKet ||
            (e.predikat ? `Predikat ${e.predikat}` : 'Aktif mengikuti kegiatan ekstrakurikuler.'),
        };
      });

      const formatKoku = (kokuRes.data || []).map((k: any) => ({
        nama_kegiatan: k.data_kokurikuler?.nama_projek || 'Kokurikuler',
      }));

      const presensi = { sakit: 0, izin: 0, alpha: 0 };
      (presensiRes.data || []).forEach((p: any) => {
        const st = String(p.status || '').trim().toLowerCase();
        if (st === 'sakit') presensi.sakit++;
        if (st === 'izin') presensi.izin++;
        if (st === 'alpha' || st === 'alpa') presensi.alpha++;
      });

      setRaporData({
        siswa,
        lembaga: lembagaData,
        kelas: kelasRes.data || null,
        tahunAjaran: filterTahun,
        semester: filterSemester,
        mapelWithNilai,
        mapelGroups,
        ekskul: formatEkskul,
        kokurikuler: formatKoku,
        presensi,
        catatanWali: catatanRes.data || null,
      });
    } catch (e: any) {
      if (seq !== fetchSeqRef.current) return;
      console.error(e);
      Alert.alert('Gagal Memuat', e?.message || 'Gagal memuat data rapor digital.');
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(fetchRapor);

  useEffect(() => {
    fetchRapor();
  }, [filterTahun, filterSemester]);

  useEffect(() => {
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchRapor();
    });
    return () => listener.remove();
  }, [filterTahun, filterSemester]);

  const summary = useMemo(() => {
    const items = raporData?.mapelWithNilai || [];
    const graded = items.filter((m: any) => m.nilai_akhir !== null && m.nilai_akhir !== undefined);
    const avg =
      graded.length > 0
        ? graded.reduce((acc: number, m: any) => acc + Number(m.nilai_akhir), 0) / graded.length
        : null;
    const belowCount = graded.filter((m: any) => isScoreBelowKkm(m.nilai_akhir, m.kkm)).length;
    return { avg, gradedCount: graded.length, totalMapel: items.length, belowCount };
  }, [raporData]);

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
          <ChevronLeft size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Rapor Digital
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Semester {filterSemester} • {filterTahun}
          </Text>
        </View>

        <TouchableOpacity
          onPress={fetchRapor}
          disabled={loading}
          style={[styles.headerBtn, loading && { opacity: 0.5 }]}
          activeOpacity={0.75}
          accessibilityLabel="Muat ulang rapor"
        >
          <RefreshCw size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSafe + 32 }]}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* KPI Seragam Putih */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>RATA-RATA</Text>
            <Text style={[styles.kpiValue, { color: '#1E257F' }]}>
              {loading ? '—' : summary.avg !== null ? summary.avg.toFixed(1) : '-'}
            </Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {summary.gradedCount}/{summary.totalMapel} mapel bernilai
            </Text>
          </View>

          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>KETUNTASAN</Text>
            <Text
              style={[
                styles.kpiValue,
                { color: summary.belowCount > 0 ? '#B91C1C' : '#15803D' },
              ]}
            >
              {loading
                ? '—'
                : summary.gradedCount === 0
                  ? '-'
                  : summary.belowCount > 0
                    ? `${summary.belowCount} < KKM`
                    : 'Tuntas'}
            </Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {summary.belowCount > 0 ? 'Ditandai merah' : 'Semua memenuhi KKM'}
            </Text>
          </View>
        </View>

        {/* Filter Periode */}
        <View style={styles.card}>
          <View style={styles.twoColRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>TAHUN PELAJARAN</Text>
              <View style={styles.pickerWrap}>
                <Picker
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
              <View style={styles.pickerWrap}>
                <Picker
                  selectedValue={filterSemester}
                  onValueChange={(v) => setFilterSemester(String(v))}
                >
                  <Picker.Item label="Ganjil" value="Ganjil" />
                  <Picker.Item label="Genap" value="Genap" />
                </Picker>
              </View>
            </View>
          </View>
        </View>

        {loading ? (
          <View style={styles.skeletonStack}>
            {[1, 2, 3, 4].map((i) => (
              <Animated.View key={i} style={[styles.skeletonCard, { opacity: skeletonAnim }]} />
            ))}
          </View>
        ) : raporData ? (
          <>
            {/* Identitas Murid */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Identitas Murid</Text>
              <View style={styles.metaGrid}>
                <Text style={styles.metaRow}>
                  <Text style={styles.metaKey}>Nama: </Text>
                  <Text style={styles.metaValBold}>{raporData.siswa?.nama || '-'}</Text>
                </Text>
                <Text style={styles.metaRow}>
                  <Text style={styles.metaKey}>NIS/NISN: </Text>
                  <Text style={styles.metaVal}>
                    {raporData.siswa?.nipd || '-'} / {raporData.siswa?.nisn || '-'}
                  </Text>
                </Text>
                <Text style={styles.metaRow}>
                  <Text style={styles.metaKey}>Kelas / Fase: </Text>
                  <Text style={styles.metaVal}>
                    {raporData.kelas?.nama_kelas || raporData.siswa?.kelas || '-'} / Fase D
                  </Text>
                </Text>
              </View>
            </View>

            {/* Nilai Akhir & Capaian Kompetensi */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Nilai Akhir &amp; Capaian Kompetensi</Text>
              {(raporData.mapelGroups || []).length > 0 ? (
                raporData.mapelGroups.map((group: any, gIdx: number) => (
                  <View key={`grp-${group.kelompok}-${gIdx}`} style={styles.groupBlock}>
                    <View style={styles.groupBanner}>
                      <Text style={styles.groupBannerText}>{group.kelompok}</Text>
                    </View>
                    {group.items.map((m: any, idx: number) => {
                      const belowKkm = isScoreBelowKkm(m.nilai_akhir, m.kkm);
                      return (
                        <View key={`m-${m.id || idx}`} style={styles.mapelItem}>
                          <View style={styles.mapelTopRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.mapelName}>
                                {idx + 1}. {m.nama_mapel}
                              </Text>
                              <Text style={styles.mapelKkm}>KKM {m.kkm ?? 75}</Text>
                            </View>
                            <View
                              style={[
                                styles.scoreBadge,
                                belowKkm && styles.scoreBadgeRed,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.scoreBadgeText,
                                  belowKkm && styles.scoreBadgeTextRed,
                                ]}
                              >
                                {m.nilai_akhir !== null && m.nilai_akhir !== undefined
                                  ? m.nilai_akhir
                                  : '-'}
                              </Text>
                            </View>
                          </View>

                          {m.capaian_kompetensi_parts?.optimal ||
                          m.capaian_kompetensi_parts?.peningkatan ? (
                            <View style={styles.capaianWrap}>
                              {m.capaian_kompetensi_parts.optimal ? (
                                <Text style={styles.capaianText}>
                                  {m.capaian_kompetensi_parts.optimal}
                                </Text>
                              ) : null}
                              {m.capaian_kompetensi_parts.peningkatan ? (
                                <Text style={styles.capaianText}>
                                  {m.capaian_kompetensi_parts.peningkatan}
                                </Text>
                              ) : null}
                            </View>
                          ) : m.capaian_kompetensi && m.capaian_kompetensi !== '-' ? (
                            <Text style={[styles.capaianText, { marginTop: 6 }]}>
                              {m.capaian_kompetensi}
                            </Text>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ))
              ) : (
                <Text style={styles.mutedItalic}>Belum ada data nilai pada semester ini.</Text>
              )}
            </View>

            {/* Kokurikuler */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Kokurikuler</Text>
              {raporData.kokurikuler?.length > 0 ? (
                <View style={{ gap: 6 }}>
                  {raporData.kokurikuler.map((k: any, idx: number) => (
                    <Text key={idx} style={styles.bodyText}>
                      • {k.nama_kegiatan}
                    </Text>
                  ))}
                </View>
              ) : (
                <Text style={styles.mutedItalic}>Tidak ada catatan kegiatan kokurikuler.</Text>
              )}
            </View>

            {/* Ekstrakurikuler */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Ekstrakurikuler</Text>
              {raporData.ekskul?.length > 0 ? (
                <View style={{ gap: 10 }}>
                  {raporData.ekskul.map((e: any, idx: number) => (
                    <View key={idx} style={styles.ekskulRow}>
                      <Text style={styles.ekskulName}>{e.nama_ekskul}</Text>
                      <Text style={styles.ekskulDesc}>{e.keterangan}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.mutedItalic}>Tidak ada catatan kegiatan ekstrakurikuler.</Text>
              )}
            </View>

            {/* Ketidakhadiran */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Ketidakhadiran</Text>
              <View style={styles.absenRow}>
                <View style={[styles.absenTile, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                  <Text style={[styles.absenLabel, { color: '#1E40AF' }]}>Sakit</Text>
                  <Text style={[styles.absenVal, { color: '#1E3A8A' }]}>
                    {raporData.presensi?.sakit || 0} hr
                  </Text>
                </View>
                <View style={[styles.absenTile, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                  <Text style={[styles.absenLabel, { color: '#92400E' }]}>Izin</Text>
                  <Text style={[styles.absenVal, { color: '#78350F' }]}>
                    {raporData.presensi?.izin || 0} hr
                  </Text>
                </View>
                <View style={[styles.absenTile, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
                  <Text style={[styles.absenLabel, { color: '#991B1B' }]}>Tanpa Ket.</Text>
                  <Text style={[styles.absenVal, { color: '#7F1D1D' }]}>
                    {raporData.presensi?.alpha || 0} hr
                  </Text>
                </View>
              </View>
            </View>

            {/* Catatan Wali Kelas */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Catatan Wali Kelas</Text>
              <Text style={styles.bodyText}>
                {raporData.catatanWali?.catatan || 'Belum ada catatan dari wali kelas pada semester ini.'}
              </Text>
              {filterSemester === 'Genap' && raporData.catatanWali?.kenaikan_kelas ? (
                <View style={styles.kenaikanBox}>
                  <Text style={styles.kenaikanText}>
                    Keterangan Kenaikan Kelas: {raporData.catatanWali.kenaikan_kelas}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Info Read-only */}
            <View style={styles.infoBox}>
              <Info size={16} color="#1E257F" />
              <Text style={styles.infoText}>
                Rapor digital ini hanya untuk dibaca. Untuk dokumen cetak resmi, silakan hubungi
                Wali Kelas kamu.
              </Text>
            </View>
          </>
        ) : (
          <View style={styles.emptyCard}>
            <Award size={38} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Data Rapor Belum Tersedia</Text>
            <Text style={styles.emptySub}>Belum ada data rapor pada periode yang dipilih.</Text>
          </View>
        )}
      </ScrollView>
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

  scroll: { flex: 1 },
  scrollContent: { padding: GOLDEN.space.md, gap: 12 },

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

  card: {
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

  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#1E257F',
  },
  metaGrid: { gap: 4 },
  metaRow: { fontSize: 13, color: '#334155' },
  metaKey: { color: '#64748B' },
  metaVal: { fontWeight: '600', color: '#0F172A' },
  metaValBold: { fontWeight: '800', color: '#0F172A', textTransform: 'uppercase' },

  groupBlock: { gap: 8, marginTop: 4 },
  groupBanner: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: GOLDEN.radius.sm + 2,
  },
  groupBannerText: { fontSize: 12, fontWeight: '700', color: '#1E257F' },
  mapelItem: {
    borderWidth: 1,
    borderColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
    borderRadius: GOLDEN.radius.md,
    padding: 12,
  },
  mapelTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  mapelName: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  mapelKkm: { fontSize: 11, color: '#64748B', marginTop: 2, fontVariant: ['tabular-nums'] },
  scoreBadge: {
    minWidth: 46,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
  },
  scoreBadgeRed: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  scoreBadgeText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#1E257F',
    fontVariant: ['tabular-nums'],
  },
  scoreBadgeTextRed: { color: '#B91C1C' },
  capaianWrap: { marginTop: 8, gap: 6 },
  capaianText: { fontSize: 12, color: '#475569', lineHeight: 18 },

  ekskulRow: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 8,
  },
  ekskulName: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  ekskulDesc: { fontSize: 12, color: '#475569', marginTop: 2, lineHeight: 17 },

  absenRow: { flexDirection: 'row', gap: 8 },
  absenTile: {
    flex: 1,
    borderRadius: GOLDEN.radius.md,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  absenLabel: { fontSize: 11, fontWeight: '700' },
  absenVal: { fontSize: 15, fontWeight: '800', marginTop: 3, fontVariant: ['tabular-nums'] },

  bodyText: { fontSize: 13, color: '#334155', lineHeight: 20 },
  mutedItalic: { fontSize: 12.5, color: '#64748B', fontStyle: 'italic' },
  kenaikanBox: {
    backgroundColor: '#ECEEFF',
    borderRadius: GOLDEN.radius.md,
    padding: 10,
    marginTop: 4,
  },
  kenaikanText: { fontSize: 12.5, fontWeight: '700', color: '#1E257F', textAlign: 'center' },

  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
  },
  infoText: { flex: 1, fontSize: 12, color: '#475569', lineHeight: 18 },

  skeletonStack: { gap: 10 },
  skeletonCard: { height: 110, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },

  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1E293B', marginTop: 10 },
  emptySub: { fontSize: 12.5, color: '#64748B', textAlign: 'center', marginTop: 4 },
});
