import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  Keyboard,
} from 'react-native';
import { supabase } from '../../services/supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import {
  ChevronLeft,
  Save,
  CheckCircle2,
  Search,
  X,
  MonitorCheck,
  RefreshCw,
  Lock,
  Edit3,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  parseTingkatNumber,
  getKolomUjianAkhirLabel,
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchCbtFinalScores,
  UJIAN_PRAKTIK_ALIASES,
  isUjianPraktikJenis,
  resolveMapelKkm,
  isScoreBelowKkm,
} from '../utils/nilaiHelper';
import { useKeyboardInset } from '../hooks/useKeyboardInset';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

function sanitizeScoreInput(rawValue: string): string {
  const trimmed = String(rawValue ?? '').trim();
  if (trimmed === '') return '';
  const num = Number(trimmed);
  if (Number.isNaN(num)) return '';
  if (num < 0) return '0';
  if (num > 100) return '100';
  return trimmed;
}

export default function InputNilaiScreen() {
  const insets = useSafeAreaInsets();
  const { keyboardHeight, isKeyboardVisible } = useKeyboardInset();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);

  const [dataKelas, setDataKelas] = useState<any[]>([]);
  const [dataMapel, setDataMapel] = useState<any[]>([]);
  const [rawMapels, setRawMapels] = useState<any[]>([]);
  const [myPembelajaran, setMyPembelajaran] = useState<any[]>([]);

  const [selectedKelasJson, setSelectedKelasJson] = useState('');
  const [selectedMapelJson, setSelectedMapelJson] = useState('');

  const [dataTP, setDataTP] = useState<any[]>([]);
  const [dataNilai, setDataNilai] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [cbtMeta, setCbtMeta] = useState<{
    matchedJadwals: any[];
    syncedCount: number;
    error: string | null;
  }>({
    matchedJadwals: [],
    syncedCount: 0,
    error: null,
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncingCbt, setIsSyncingCbt] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const selectedKelasObj = useMemo(() => {
    if (!selectedKelasJson) return null;
    try {
      return JSON.parse(selectedKelasJson);
    } catch {
      return null;
    }
  }, [selectedKelasJson]);

  const selectedMapelObj = useMemo(() => {
    if (!selectedMapelJson) return null;
    try {
      return JSON.parse(selectedMapelJson);
    } catch {
      return null;
    }
  }, [selectedMapelJson]);

  const akhirLabel = useMemo(
    () => getKolomUjianAkhirLabel(filterSemester, selectedKelasObj?.tingkat, selectedKelasObj?.nama),
    [filterSemester, selectedKelasObj]
  );

  const activeKkm = useMemo(() => {
    if (!selectedMapelObj) return 75;
    const fullMapel = rawMapels.find((m) => Number(m.id) === Number(selectedMapelObj?.id));
    return resolveMapelKkm(fullMapel || selectedMapelObj);
  }, [selectedMapelObj, rawMapels]);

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

  const fetchMasterData = async () => {
    try {
      const [resKelas, resMapel] = await Promise.all([
        supabase
          .from('data_kelas')
          .select('id, nama_kelas, tingkat')
          .order('nama_kelas', { ascending: true }),
        supabase
          .from('data_mapel')
          .select('id, nama_mapel, kkm_mapel(kkm_akademik)')
          .order('urutan', { ascending: true }),
      ]);

      let kelases = resKelas.data || [];
      let mapels = resMapel.data || [];
      setRawMapels(mapels);

      const userSession = await AsyncStorage.getItem('user_guru');
      if (userSession) {
        const userObj = JSON.parse(userSession);
        if (userObj?.id) {
          const { data: pembData } = await supabase
            .from('pembelajaran')
            .select('kelas_id, mapel_id')
            .eq('guru_id', userObj.id);

          if (pembData && pembData.length > 0) {
            setMyPembelajaran(pembData);
            const myKelasIds = [...new Set(pembData.map((p) => Number(p.kelas_id)))];
            const myMapelIds = [...new Set(pembData.map((p) => Number(p.mapel_id)))];
            kelases = kelases.filter((k) => myKelasIds.includes(k.id));
            mapels = mapels.filter((m) => myMapelIds.includes(m.id));
          } else {
            kelases = [];
            mapels = [];
          }
        }
      }

      setDataKelas(kelases);
      setDataMapel(mapels);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchMasterData();
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchMasterData();
    });
    return () => listener.remove();
  }, []);

  useEffect(() => {
    if (selectedKelasObj && myPembelajaran.length > 0) {
      const allowedMapelIds = myPembelajaran
        .filter((p) => Number(p.kelas_id) === selectedKelasObj.id)
        .map((p) => Number(p.mapel_id));
      setDataMapel(rawMapels.filter((m) => allowedMapelIds.includes(m.id)));
      if (selectedMapelObj && !allowedMapelIds.includes(selectedMapelObj.id)) {
        setSelectedMapelJson('');
      }
    } else if (!selectedKelasObj && myPembelajaran.length > 0) {
      const allMyMapelIds = [...new Set(myPembelajaran.map((p) => Number(p.mapel_id)))];
      setDataMapel(rawMapels.filter((m) => allMyMapelIds.includes(m.id)));
    }
  }, [selectedKelasObj, selectedMapelObj, myPembelajaran, rawMapels]);

  const resetDataState = () => {
    setDataNilai([]);
    setDataTP([]);
    setSearchQuery('');
    setCbtMeta({ matchedJadwals: [], syncedCount: 0, error: null });
  };

  const fetchSiswaDanNilai = async (isPull = false) => {
    if (!selectedKelasObj || !selectedMapelObj) {
      if (!isPull) {
        Alert.alert('Filter Belum Lengkap', 'Pilih Kelas dan Mata Pelajaran terlebih dahulu.');
      }
      return;
    }

    const kelasObj = selectedKelasObj;
    const mapelObj = selectedMapelObj;
    const targetAkhirLabel = getKolomUjianAkhirLabel(filterSemester, kelasObj.tingkat, kelasObj.nama);
    const tingkatNumber = parseTingkatNumber(kelasObj.tingkat, kelasObj.nama);
    const tpKelasKey = String(tingkatNumber ?? kelasObj.tingkat ?? '');

    if (isPull) setIsRefreshing(true);
    else setIsLoading(true);
    setSearchQuery('');

    try {
      const [tpRes, siswaRes] = await Promise.all([
        supabase
          .from('tujuan_pembelajaran')
          .select('id, tujuan_pembelajaran')
          .eq('id_mapel', mapelObj.id)
          .eq('id_kelas', tpKelasKey)
          .eq('semester', filterSemester)
          .eq('tahun_pelajaran', filterTahun)
          .eq('status', true)
          .order('id', { ascending: true }),
        supabase
          .from('data_siswa')
          .select('id, nipd, nisn, nama')
          .eq('kelas', kelasObj.nama)
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
      ]);

      if (siswaRes.error) throw siswaRes.error;
      const activeTPs = tpRes.data || [];
      const allTpIds = activeTPs.map((tp: any) => Number(tp.id));
      const allTpIdSet = new Set(allTpIds);
      setDataTP(activeTPs);

      const siswaData = siswaRes.data || [];
      if (siswaData.length === 0) {
        resetDataState();
        Alert.alert('Informasi', 'Tidak ada siswa aktif yang terdaftar di kelas ini.');
        return;
      }

      const nipdList = siswaData.map((s) => s.nipd).filter(Boolean);
      const siswaIds = siswaData.map((s) => Number(s.id)).filter(Boolean);

      const [nilaiRes, cbtRes] = await Promise.all([
        nipdList.length > 0
          ? supabase
              .from('nilai_siswa')
              .select('*')
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
              .eq('id_kelas', String(kelasObj.id))
              .eq('id_mapel', String(mapelObj.id))
              .in('nipd', nipdList)
          : Promise.resolve({ data: [], error: null }),
        fetchCbtFinalScores(supabase, {
          tahunAjaran: filterTahun,
          semester: filterSemester,
          kelasObj,
          mapelObj,
          siswaIds,
          targetLabel: targetAkhirLabel,
        }),
      ]);

      if (nilaiRes.error) throw nilaiRes.error;
      const existingNilai = nilaiRes.data || [];
      const cbtScoreMap = cbtRes.scoreMap || new Map();

      let syncedCount = 0;
      const combinedData = siswaData.map((siswa, idx) => {
        const nilaiSiswa = existingNilai.filter((n: any) => n.nipd === siswa.nipd);
        const tugas1 = nilaiSiswa.find((n: any) => n.jenis_nilai === 'Tugas 1');
        const tugas2 = nilaiSiswa.find((n: any) => n.jenis_nilai === 'Tugas 2');
        const tugas3 = nilaiSiswa.find((n: any) => n.jenis_nilai === 'Tugas 3');
        const tugas4 = nilaiSiswa.find((n: any) => n.jenis_nilai === 'Tugas 4');
        const pts = nilaiSiswa.find(
          (n: any) => n.jenis_nilai === 'PTS' || n.jenis_nilai === 'PSTS'
        );
        const pas = nilaiSiswa.find((n: any) =>
          ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'].includes(n.jenis_nilai)
        );
        const praktik = nilaiSiswa.find((n: any) => isUjianPraktikJenis(n.jenis_nilai));

        const cbtScore = cbtScoreMap.get(Number(siswa.id)) || null;
        if (cbtScore) syncedCount += 1;

        const rawCapaian =
          tugas1?.id_tujuan_pemb ||
          tugas2?.id_tujuan_pemb ||
          tugas3?.id_tujuan_pemb ||
          tugas4?.id_tujuan_pemb ||
          pts?.id_tujuan_pemb ||
          pas?.id_tujuan_pemb ||
          praktik?.id_tujuan_pemb;

        let optimal: number[] = [];
        let peningkatan: number[] = [...allTpIds];
        if (rawCapaian) {
          try {
            const parsed = JSON.parse(rawCapaian);
            if (parsed && typeof parsed === 'object') {
              const rawOptimal: number[] = Array.isArray(parsed.optimal)
                ? parsed.optimal.map(Number).filter((id: number) => allTpIdSet.has(id))
                : [];
              optimal = Array.from(new Set<number>(rawOptimal));
              const optimalSet = new Set<number>(optimal);
              if (Array.isArray(parsed.peningkatan)) {
                const rawPeningkatan: number[] = parsed.peningkatan
                  .map(Number)
                  .filter((id: number) => allTpIdSet.has(id) && !optimalSet.has(id));
                peningkatan = Array.from(new Set<number>(rawPeningkatan));
              } else {
                peningkatan = allTpIds.filter((id) => !optimalSet.has(id));
              }
            }
          } catch {
            // Fallback ke default peningkatan terceklis semua
          }
        }

        const resolvedPas = cbtScore
          ? String(cbtScore.nilai)
          : pas !== undefined && pas !== null
            ? String(pas.nilai_siswa)
            : '';

        const pasNeedsSave = Boolean(
          cbtScore && (!pas || Number(pas.nilai_siswa) !== Number(cbtScore.nilai))
        );

        return {
          row_key: String(siswa.id ?? siswa.nipd ?? idx),
          no_urut: idx + 1,
          id_siswa: siswa.id,
          nipd: siswa.nipd,
          nisn: siswa.nisn,
          nama_lengkap: siswa.nama,
          nilai_tugas_1: tugas1 ? String(tugas1.nilai_siswa) : '',
          nilai_tugas_2: tugas2 ? String(tugas2.nilai_siswa) : '',
          nilai_tugas_3: tugas3 ? String(tugas3.nilai_siswa) : '',
          nilai_tugas_4: tugas4 ? String(tugas4.nilai_siswa) : '',
          nilai_pts: pts ? String(pts.nilai_siswa) : '',
          nilai_pas: resolvedPas,
          nilai_praktik: praktik ? String(praktik.nilai_siswa) : '',
          existing_jenis: nilaiSiswa.map((n: any) => n.jenis_nilai),
          pas_from_cbt: Boolean(cbtScore),
          pas_cbt_raw: cbtScore ? cbtScore.rawNilai : null,
          pas_cbt_ujian: cbtScore ? cbtScore.namaUjian : '',
          pas_needs_save: pasNeedsSave,
          capaian_optimal: optimal,
          capaian_peningkatan: peningkatan,
        };
      });

      setCbtMeta({
        matchedJadwals: cbtRes.matchedJadwals || [],
        syncedCount,
        error: cbtRes.error || null,
      });
      setDataNilai(combinedData);
    } catch (err: any) {
      Alert.alert('Gagal Memuat', err?.message || 'Gagal memuat data nilai siswa.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  const handleSyncCbtOnly = async () => {
    if (!selectedKelasObj || !selectedMapelObj || dataNilai.length === 0) return;
    const targetAkhirLabel = getKolomUjianAkhirLabel(
      filterSemester,
      selectedKelasObj.tingkat,
      selectedKelasObj.nama
    );
    const siswaIds = dataNilai.map((s) => Number(s.id_siswa)).filter(Boolean);

    setIsSyncingCbt(true);
    try {
      const cbtRes = await fetchCbtFinalScores(supabase, {
        tahunAjaran: filterTahun,
        semester: filterSemester,
        kelasObj: selectedKelasObj,
        mapelObj: selectedMapelObj,
        siswaIds,
        targetLabel: targetAkhirLabel,
      });

      const cbtScoreMap = cbtRes.scoreMap || new Map();
      const syncedCount = dataNilai.reduce(
        (acc, item) => acc + (cbtScoreMap.has(Number(item.id_siswa)) ? 1 : 0),
        0
      );

      setDataNilai((prev) =>
        prev.map((item) => {
          const cbtScore = cbtScoreMap.get(Number(item.id_siswa)) || null;
          if (!cbtScore) return item;
          const changed = String(item.nilai_pas) !== String(cbtScore.nilai);
          return {
            ...item,
            nilai_pas: String(cbtScore.nilai),
            pas_from_cbt: true,
            pas_cbt_raw: cbtScore.rawNilai,
            pas_cbt_ujian: cbtScore.namaUjian,
            pas_needs_save: item.pas_needs_save || changed,
          };
        })
      );

      setCbtMeta({
        matchedJadwals: cbtRes.matchedJadwals || [],
        syncedCount,
        error: cbtRes.error || null,
      });

      Alert.alert(
        syncedCount > 0 ? 'Sinkronisasi CBT Berhasil' : 'Belum Ada Nilai CBT',
        syncedCount > 0
          ? `${syncedCount} dari ${dataNilai.length} siswa telah diperbarui dari hasil Ujian CBT ${targetAkhirLabel}. Ketuk "Simpan Semua Nilai" untuk menyimpan.`
          : `Belum ditemukan sesi Ujian CBT ${targetAkhirLabel} yang selesai untuk kelas & mapel ini.`
      );
    } catch (err: any) {
      Alert.alert('Gagal Sinkronisasi', err?.message || 'Gagal menyinkronkan nilai CBT.');
    } finally {
      setIsSyncingCbt(false);
    }
  };

  const handleInputChange = (rowKey: string, field: string, value: string) => {
    const cleaned = sanitizeScoreInput(value);
    setDataNilai((prev) =>
      prev.map((item) => (item.row_key === rowKey ? { ...item, [field]: cleaned } : item))
    );
  };

  const handleToggleOptimalTP = (rowKey: string, tpId: number) => {
    const numId = Number(tpId);
    setDataNilai((prev) =>
      prev.map((item) => {
        if (item.row_key !== rowKey) return item;
        const currentOptimal: number[] = (item.capaian_optimal || []).map(Number);
        const currentPeningkatan: number[] = (item.capaian_peningkatan || []).map(Number);
        const alreadyChecked = currentOptimal.includes(numId);

        if (alreadyChecked) {
          return {
            ...item,
            capaian_optimal: currentOptimal.filter((id) => id !== numId),
            capaian_peningkatan: [...new Set([...currentPeningkatan, numId])],
          };
        }
        return {
          ...item,
          capaian_optimal: [...new Set([...currentOptimal, numId])],
          capaian_peningkatan: currentPeningkatan.filter((id) => id !== numId),
        };
      })
    );
  };

  const handleSimpan = async () => {
    if (dataNilai.length === 0 || !selectedKelasObj || !selectedMapelObj) return;
    Keyboard.dismiss();
    setIsSaving(true);
    try {
      let nik_guru = 'admin';
      try {
        const userSession = await AsyncStorage.getItem('user_guru');
        if (userSession) {
          const userObj = JSON.parse(userSession);
          nik_guru = String(
            userObj?.nik || userObj?.nuptk || userObj?.username || userObj?.id || 'admin'
          );
        }
      } catch {
        nik_guru = 'admin';
      }

      const payload: any[] = [];
      const toDeleteByNipd: Array<{ nipd: string; jenisList: string[] }> = [];
      const hasScore = (v: any) =>
        v !== '' && v !== null && v !== undefined && String(v).trim() !== '' && !Number.isNaN(Number(v));
      const toScoreInt = (v: any) => {
        const num = Number(v);
        if (Number.isNaN(num)) return 0;
        return Math.min(100, Math.max(0, Math.round(num)));
      };

      const scoreFields = [
        { field: 'nilai_tugas_1', jenis: 'Tugas 1', aliases: ['Tugas 1'] },
        { field: 'nilai_tugas_2', jenis: 'Tugas 2', aliases: ['Tugas 2'] },
        { field: 'nilai_tugas_3', jenis: 'Tugas 3', aliases: ['Tugas 3'] },
        { field: 'nilai_tugas_4', jenis: 'Tugas 4', aliases: ['Tugas 4'] },
        { field: 'nilai_pts', jenis: 'PTS', aliases: ['PTS', 'PSTS'] },
        { field: 'nilai_pas', jenis: 'PAS', aliases: ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'] },
        { field: 'nilai_praktik', jenis: 'Ujian Praktik', aliases: UJIAN_PRAKTIK_ALIASES },
      ];

      dataNilai.forEach((siswa) => {
        if (!siswa.nipd) return;
        let capaianValue = null;
        if (
          dataTP.length > 0 ||
          siswa.capaian_optimal?.length ||
          siswa.capaian_peningkatan?.length
        ) {
          capaianValue = JSON.stringify({
            optimal: siswa.capaian_optimal || [],
            peningkatan: siswa.capaian_peningkatan || [],
          });
        }

        const baseRow = {
          tahun_ajaran: filterTahun,
          semester: filterSemester,
          id_kelas: String(selectedKelasObj.id),
          id_mapel: String(selectedMapelObj.id),
          nipd: siswa.nipd,
          id_tujuan_pemb: capaianValue,
          nik_guru,
        };

        const existingJenisSet = new Set<string>(siswa.existing_jenis || []);
        const clearedJenis: string[] = [];

        scoreFields.forEach(({ field, jenis, aliases }) => {
          if (hasScore(siswa[field])) {
            payload.push({ ...baseRow, jenis_nilai: jenis, nilai_siswa: toScoreInt(siswa[field]) });
          } else {
            aliases.forEach((alias) => {
              if (existingJenisSet.has(alias)) clearedJenis.push(alias);
            });
          }
        });

        if (clearedJenis.length > 0) {
          toDeleteByNipd.push({ nipd: siswa.nipd, jenisList: [...new Set(clearedJenis)] });
        }
      });

      if (payload.length === 0 && toDeleteByNipd.length === 0) {
        Alert.alert(
          'Belum Ada Nilai',
          'Masukkan minimal satu nilai siswa terlebih dahulu sebelum menyimpan.'
        );
        return;
      }

      if (payload.length > 0) {
        const { error } = await supabase
          .from('nilai_siswa')
          .upsert(payload, {
            onConflict: 'tahun_ajaran, semester, id_kelas, id_mapel, jenis_nilai, nipd',
          });
        if (error) throw error;
      }

      if (toDeleteByNipd.length > 0) {
        await Promise.all(
          toDeleteByNipd.map(async ({ nipd, jenisList }) => {
            const { error: delErr } = await supabase
              .from('nilai_siswa')
              .delete()
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
              .eq('id_kelas', String(selectedKelasObj.id))
              .eq('id_mapel', String(selectedMapelObj.id))
              .eq('nipd', nipd)
              .in('jenis_nilai', jenisList);
            if (delErr) throw delErr;
          })
        );
      }

      setDataNilai((prev) =>
        prev.map((item) => {
          const nextExisting: string[] = [];
          const nextItem: any = { ...item, pas_needs_save: false };
          scoreFields.forEach(({ field, jenis }) => {
            if (hasScore(item[field])) {
              nextItem[field] = String(toScoreInt(item[field]));
              nextExisting.push(jenis);
            }
          });
          nextItem.existing_jenis = nextExisting;
          return nextItem;
        })
      );
      Alert.alert('Berhasil', 'Data nilai berhasil disimpan.');
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Terjadi kesalahan saat menyimpan nilai.');
    } finally {
      setIsSaving(false);
    }
  };

  const ranksMap = useMemo(() => {
    const map: Record<string, { rank: number | null; avg: number | null; hasScore: boolean }> = {};
    if (dataNilai.length > 0) {
      const scoredData = dataNilai.map((item) => {
        const scores = [
          parseFloat(item.nilai_tugas_1),
          parseFloat(item.nilai_tugas_2),
          parseFloat(item.nilai_tugas_3),
          parseFloat(item.nilai_tugas_4),
          parseFloat(item.nilai_pts),
          parseFloat(item.nilai_pas),
          parseFloat(item.nilai_praktik),
        ].filter((v) => !Number.isNaN(v));

        if (scores.length === 0) {
          return { row_key: item.row_key, avg: null as number | null, hasScore: false };
        }
        const total = scores.reduce((sum, v) => sum + v, 0);
        return { row_key: item.row_key, avg: total / scores.length, hasScore: true };
      });

      const rankedOnly = scoredData
        .filter((sd) => sd.hasScore && sd.avg !== null)
        .sort((a, b) => (b.avg as number) - (a.avg as number));

      let currentRank = 1;
      rankedOnly.forEach((sd, index) => {
        if (index > 0 && (sd.avg as number) < (rankedOnly[index - 1].avg as number)) {
          currentRank = index + 1;
        }
        map[sd.row_key] = { rank: currentRank, avg: sd.avg, hasScore: true };
      });

      scoredData.forEach((sd) => {
        if (!sd.hasScore) map[sd.row_key] = { rank: null, avg: null, hasScore: false };
      });
    }
    return map;
  }, [dataNilai]);

  const kpiStats = useMemo(() => {
    let tuntas = 0;
    let belowKkm = 0;
    dataNilai.forEach((item) => {
      const avg = ranksMap[item.row_key]?.avg;
      if (avg === null || avg === undefined) return;
      if (isScoreBelowKkm(avg, activeKkm)) belowKkm += 1;
      else tuntas += 1;
    });
    return { tuntas, belowKkm };
  }, [dataNilai, ranksMap, activeKkm]);

  const filteredDataNilai = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataNilai;
    return dataNilai.filter(
      (item) =>
        String(item.nama_lengkap || '').toLowerCase().includes(q) ||
        String(item.nipd || '').toLowerCase().includes(q) ||
        String(item.nisn || '').toLowerCase().includes(q)
    );
  }, [dataNilai, searchQuery]);

  const unsavedCbtCount = useMemo(
    () => dataNilai.filter((item) => item.pas_from_cbt && item.pas_needs_save).length,
    [dataNilai]
  );

  const renderListHeader = () => (
    <View style={styles.topStack}>
      {/* Kartu Filter */}
      <View style={styles.filterCard}>
        <View style={styles.twoCol}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>Tahun Pelajaran</Text>
            <View style={styles.pickerWrap}>
              <Picker
                selectedValue={filterTahun}
                onValueChange={(v) => {
                  setFilterTahun(String(v));
                  resetDataState();
                }}
              >
                {tahunOptions.map((tp) => (
                  <Picker.Item key={tp} label={tp} value={tp} />
                ))}
              </Picker>
            </View>
          </View>

          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>Semester</Text>
            <View style={styles.pickerWrap}>
              <Picker
                selectedValue={filterSemester}
                onValueChange={(v) => {
                  setFilterSemester(String(v));
                  resetDataState();
                }}
              >
                <Picker.Item label="Ganjil" value="Ganjil" />
                <Picker.Item label="Genap" value="Genap" />
              </Picker>
            </View>
          </View>
        </View>

        <View>
          <Text style={styles.fieldLabel}>Kelas</Text>
          <View style={styles.pickerWrap}>
            <Picker
              selectedValue={selectedKelasJson}
              onValueChange={(v) => {
                setSelectedKelasJson(String(v));
                resetDataState();
              }}
            >
              <Picker.Item label="-- Pilih Kelas --" value="" />
              {dataKelas.map((k) => (
                <Picker.Item
                  key={k.id}
                  label={k.nama_kelas}
                  value={JSON.stringify({ id: k.id, nama: k.nama_kelas, tingkat: k.tingkat })}
                />
              ))}
            </Picker>
          </View>
        </View>

        <View>
          <Text style={styles.fieldLabel}>Mata Pelajaran</Text>
          <View style={styles.pickerWrap}>
            <Picker
              selectedValue={selectedMapelJson}
              onValueChange={(v) => {
                setSelectedMapelJson(String(v));
                resetDataState();
              }}
            >
              <Picker.Item label="-- Pilih Mapel --" value="" />
              {dataMapel.map((m) => (
                <Picker.Item
                  key={m.id}
                  label={m.nama_mapel}
                  value={JSON.stringify({ id: m.id, nama: m.nama_mapel })}
                />
              ))}
            </Picker>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.btnFetch, isLoading && { opacity: 0.7 }]}
          onPress={() => fetchSiswaDanNilai(false)}
          disabled={isLoading}
          activeOpacity={0.85}
        >
          {isLoading ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <RefreshCw size={16} color="#FFFFFF" />
          )}
          <Text style={styles.btnFetchText}>
            {isLoading ? 'Memuat Siswa...' : 'Tampilkan Siswa'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* KPI + Pencarian + Info CBT saat data termuat */}
      {dataNilai.length > 0 && (
        <>
          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>TUNTAS (≥ {activeKkm})</Text>
              <Text style={[styles.kpiValue, { color: '#047857' }]}>{kpiStats.tuntas}</Text>
              <Text style={styles.kpiSub}>Dari {dataNilai.length} siswa</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>DI BAWAH KKM</Text>
              <Text
                style={[
                  styles.kpiValue,
                  { color: kpiStats.belowKkm > 0 ? '#B91C1C' : '#1A1818' },
                ]}
              >
                {kpiStats.belowKkm}
              </Text>
              <Text style={styles.kpiSub}>Merah = &lt; KKM {activeKkm}</Text>
            </View>
          </View>

          <View style={styles.toolbarCard}>
            <View style={styles.searchBox}>
              <Search size={16} color="#94A3B8" />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari nama siswa, NIPD, atau NISN..."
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

            <View style={styles.toolbarMetaRow}>
              <Text style={styles.searchCountText}>
                {searchQuery
                  ? `${filteredDataNilai.length} dari ${dataNilai.length} siswa`
                  : `${dataNilai.length} siswa • CBT ${cbtMeta.syncedCount}/${dataNilai.length}`}
              </Text>

              <TouchableOpacity
                style={styles.cbtSyncBtn}
                onPress={handleSyncCbtOnly}
                disabled={isSyncingCbt}
                activeOpacity={0.8}
              >
                {isSyncingCbt ? (
                  <ActivityIndicator size="small" color="#1E257F" />
                ) : (
                  <RefreshCw size={13} color="#1E257F" />
                )}
                <Text style={styles.cbtSyncBtnText}>Sinkron CBT</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.cbtInfoBanner}>
              <MonitorCheck size={15} color="#1E257F" />
              <Text style={styles.cbtInfoText}>
                Kolom <Text style={{ fontWeight: '700' }}>{akhirLabel}</Text> terkunci otomatis dari
                Ujian CBT • KKM <Text style={{ fontWeight: '700', color: '#B91C1C' }}>{activeKkm}</Text>
              </Text>
            </View>

            {unsavedCbtCount > 0 && (
              <View style={styles.cbtUnsavedBanner}>
                <Text style={styles.cbtUnsavedText}>
                  {unsavedCbtCount} nilai {akhirLabel} CBT terbaru belum tersimpan. Ketuk
                  &ldquo;Simpan Semua Nilai&rdquo;.
                </Text>
              </View>
            )}
          </View>
        </>
      )}

      {isLoading && (
        <View style={styles.skeletonStack}>
          {[1, 2, 3].map((idx) => (
            <Animated.View key={idx} style={[styles.skeletonCard, { opacity: skeletonAnim }]} />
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
            Input Nilai Akademik
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Tugas 1–4, PSTS, {akhirLabel} (CBT) &amp; Praktik
          </Text>
        </View>
      </View>

      <FlatList
        data={isLoading ? [] : filteredDataNilai}
        keyExtractor={(item) => item.row_key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          {
            paddingBottom:
              Math.max(insets.bottom, 16) + (dataNilai.length > 0 ? 96 : 28) + keyboardHeight,
          },
        ]}
        ListHeaderComponent={renderListHeader()}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => fetchSiswaDanNilai(true)}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        ListEmptyComponent={
          !isLoading ? (
            dataNilai.length > 0 ? (
              <View style={styles.emptyCard}>
                <Search size={34} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Siswa Tidak Ditemukan</Text>
                <Text style={styles.emptySub}>
                  Tidak ada siswa cocok dengan kata kunci &ldquo;{searchQuery}&rdquo;.
                </Text>
                <TouchableOpacity
                  style={styles.resetBtn}
                  onPress={() => setSearchQuery('')}
                  activeOpacity={0.85}
                >
                  <Text style={styles.resetBtnText}>Reset Pencarian</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.emptyCard}>
                <Edit3 size={34} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Pilih Kelas &amp; Mata Pelajaran</Text>
                <Text style={styles.emptySub}>
                  Pilih filter di atas lalu ketuk &ldquo;Tampilkan Siswa&rdquo; untuk mulai mengisi
                  nilai.
                </Text>
              </View>
            )
          ) : null
        }
        renderItem={({ item }) => {
          const studentRank = ranksMap[item.row_key];
          const hasAvg = Boolean(studentRank?.hasScore && studentRank.avg !== null);
          const avgDisplay = hasAvg
            ? (studentRank.avg as number) % 1 === 0
              ? (studentRank.avg as number).toFixed(0)
              : (studentRank.avg as number).toFixed(1)
            : '-';
          const rankDisplay = hasAvg && studentRank?.rank ? String(studentRank.rank) : '-';
          const avgBelowKkm = hasAvg && isScoreBelowKkm(studentRank.avg, activeKkm);
          const pasBelowKkm = isScoreBelowKkm(item.nilai_pas, activeKkm);
          const praktikBelowKkm = isScoreBelowKkm(item.nilai_praktik, activeKkm);

          return (
            <View style={styles.studentCard}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.studentInfoCol}>
                  <Text style={styles.studentNameTitle} numberOfLines={2}>
                    {item.no_urut}. {item.nama_lengkap}
                  </Text>
                  <Text style={styles.studentMeta}>
                    {item.nisn || '-'} / {item.nipd || '-'}
                  </Text>
                </View>

                <View style={styles.statBadgesRow}>
                  <View style={styles.statBoxCol}>
                    <Text style={styles.statLabel}>Rapor</Text>
                    <View style={[styles.avgBox, avgBelowKkm && styles.avgBoxBelowKkm]}>
                      <Text style={[styles.avgText, avgBelowKkm && styles.avgTextBelowKkm]}>
                        {avgDisplay}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.statBoxCol}>
                    <Text style={styles.statLabel}>Rank</Text>
                    <View style={styles.rankBox}>
                      <Text style={styles.rankText}>{rankDisplay}</Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* Baris Nilai 1: Tugas 1–4 */}
              <View style={styles.scoresRow}>
                {[
                  { key: 'nilai_tugas_1', label: 'Tugas 1' },
                  { key: 'nilai_tugas_2', label: 'Tugas 2' },
                  { key: 'nilai_tugas_3', label: 'Tugas 3' },
                  { key: 'nilai_tugas_4', label: 'Tugas 4' },
                ].map((f) => (
                  <View key={f.key} style={styles.scoreCol}>
                    <Text style={styles.scoreLabel}>{f.label}</Text>
                    <TextInput
                      style={[
                        styles.scoreInputField,
                        isScoreBelowKkm(item[f.key], activeKkm) && styles.scoreInputFieldBelowKkm,
                      ]}
                      keyboardType="numeric"
                      placeholder="-"
                      placeholderTextColor="#94A3B8"
                      value={item[f.key]}
                      onChangeText={(t) => handleInputChange(item.row_key, f.key, t)}
                    />
                  </View>
                ))}
              </View>

              {/* Baris Nilai 2: PSTS, Ujian Akhir CBT (Terkunci), Ujian Praktik */}
              <View style={styles.scoresRowSecondary}>
                <View style={styles.scoreCol}>
                  <Text style={styles.scoreLabel}>PSTS</Text>
                  <TextInput
                    style={[
                      styles.scoreInputField,
                      isScoreBelowKkm(item.nilai_pts, activeKkm) && styles.scoreInputFieldBelowKkm,
                    ]}
                    keyboardType="numeric"
                    placeholder="-"
                    placeholderTextColor="#94A3B8"
                    value={item.nilai_pts}
                    onChangeText={(t) => handleInputChange(item.row_key, 'nilai_pts', t)}
                  />
                </View>

                <View style={styles.scoreCol}>
                  <View style={styles.scoreLabelRow}>
                    <Text style={[styles.scoreLabel, { color: '#1E257F', marginBottom: 0 }]}>
                      {akhirLabel}
                    </Text>
                    <Lock size={10} color="#1E257F" />
                  </View>
                  <TextInput
                    style={[
                      styles.scoreInputField,
                      pasBelowKkm
                        ? styles.scoreInputFieldBelowKkm
                        : item.nilai_pas !== ''
                          ? styles.scoreInputFieldCbt
                          : styles.scoreInputFieldLocked,
                    ]}
                    placeholder="-"
                    placeholderTextColor="#94A3B8"
                    value={item.nilai_pas}
                    editable={false}
                  />
                  <Text style={item.pas_from_cbt ? styles.cbtMiniTag : styles.lockedMiniTag}>
                    {item.pas_from_cbt ? 'CBT • Terkunci' : 'Otomatis CBT'}
                  </Text>
                </View>

                <View style={styles.scoreCol}>
                  <Text style={[styles.scoreLabel, { color: '#047857' }]}>Ujian Praktik</Text>
                  <TextInput
                    style={[
                      styles.scoreInputField,
                      praktikBelowKkm
                        ? styles.scoreInputFieldBelowKkm
                        : styles.scoreInputFieldPraktik,
                    ]}
                    keyboardType="numeric"
                    placeholder="-"
                    placeholderTextColor="#94A3B8"
                    value={item.nilai_praktik}
                    onChangeText={(t) => handleInputChange(item.row_key, 'nilai_praktik', t)}
                  />
                  <Text style={styles.praktikMiniTag}>Opsional</Text>
                </View>
              </View>

              {/* Capaian Tujuan Pembelajaran */}
              <Text style={styles.tpSectionTitle}>Tujuan Pembelajaran Tercapai</Text>
              <View style={styles.tpContainerBox}>
                {dataTP.length === 0 ? (
                  <Text style={styles.emptyTPText}>
                    Belum ada Tujuan Pembelajaran aktif untuk kelas dan mapel ini.
                  </Text>
                ) : (
                  dataTP.map((tp) => {
                    const isChecked = item.capaian_optimal?.includes(Number(tp.id));
                    return (
                      <TouchableOpacity
                        key={tp.id}
                        style={styles.tpItemRow}
                        onPress={() => handleToggleOptimalTP(item.row_key, tp.id)}
                        activeOpacity={0.7}
                      >
                        {isChecked ? (
                          <CheckCircle2 size={18} color="#1E257F" />
                        ) : (
                          <View style={styles.uncheckedCircle} />
                        )}
                        <Text style={[styles.tpItemText, isChecked && styles.tpItemTextChecked]}>
                          {tp.tujuan_pembelajaran}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            </View>
          );
        }}
      />

      {/* Sticky Bottom Save Bar (Aman terhadap navigasi HP & tidak menutupi saat keyboard aktif) */}
      {dataNilai.length > 0 && !isKeyboardVisible && (
        <View
          style={[
            styles.stickyFooter,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          <TouchableOpacity
            style={[styles.btnSaveFull, isSaving && { opacity: 0.7 }]}
            onPress={handleSimpan}
            disabled={isSaving}
            activeOpacity={0.85}
          >
            {isSaving ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Save color="#FFFFFF" size={18} />
            )}
            <Text style={styles.btnSaveFullText}>
              {isSaving ? 'Menyimpan Nilai...' : 'Simpan Semua Nilai'}
            </Text>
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

  listContent: { padding: GOLDEN.space.md, gap: 14 },
  topStack: { gap: 12, marginBottom: 4 },

  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 10,
  },
  twoCol: { flexDirection: 'row', gap: GOLDEN.space.sm },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 4 },
  pickerWrap: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    overflow: 'hidden',
  },
  btnFetch: {
    minHeight: 46,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  btnFetchText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#FFFFFF' },

  kpiRow: { flexDirection: 'row', gap: GOLDEN.space.sm },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  kpiLabel: { fontSize: GOLDEN.text.xs, fontWeight: '700', color: '#64748B', letterSpacing: 0.4 },
  kpiValue: { fontSize: GOLDEN.text.md, fontWeight: '800', color: '#1A1818', marginTop: 4 },
  kpiSub: { fontSize: 11, color: '#64748B', marginTop: 2 },

  toolbarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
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
  toolbarMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  searchCountText: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  cbtSyncBtn: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 12,
    borderRadius: GOLDEN.radius.sm,
  },
  cbtSyncBtnText: { fontSize: 12, fontWeight: '700', color: '#1E257F' },
  cbtInfoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECEEFF',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  cbtInfoText: { flex: 1, fontSize: 12, color: '#1E257F', lineHeight: 17 },
  cbtUnsavedBanner: {
    backgroundColor: '#FFFBEB',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  cbtUnsavedText: { fontSize: 12, color: '#92400E', fontWeight: '600', lineHeight: 17 },

  skeletonStack: { gap: 12 },
  skeletonCard: { height: 220, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },

  studentCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  studentInfoCol: { flex: 1 },
  studentNameTitle: { fontSize: GOLDEN.text.base, fontWeight: '700', color: '#1A1818' },
  studentMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
  statBadgesRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statBoxCol: { alignItems: 'center' },
  statLabel: { fontSize: 10, fontWeight: '700', color: '#64748B', marginBottom: 3 },
  avgBox: {
    borderWidth: 1.5,
    borderColor: '#1E257F',
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#ECEEFF',
    paddingVertical: 3,
    paddingHorizontal: 10,
    minWidth: 46,
    alignItems: 'center',
  },
  avgBoxBelowKkm: { borderColor: '#DC2626', backgroundColor: '#FEE2E2' },
  avgText: { fontSize: GOLDEN.text.sm, fontWeight: '800', color: '#1E257F' },
  avgTextBelowKkm: { color: '#B91C1C' },
  rankBox: {
    borderWidth: 1.5,
    borderColor: '#059669',
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#ECFDF5',
    paddingVertical: 3,
    paddingHorizontal: 10,
    minWidth: 42,
    alignItems: 'center',
  },
  rankText: { fontSize: GOLDEN.text.sm, fontWeight: '800', color: '#047857' },

  scoresRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  scoresRowSecondary: { flexDirection: 'row', gap: 8, marginTop: 10 },
  scoreCol: { flex: 1, alignItems: 'center' },
  scoreLabel: { fontSize: 11, fontWeight: '700', color: '#334155', marginBottom: 4 },
  scoreLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginBottom: 4 },
  scoreInputField: {
    width: '100%',
    minHeight: 40,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: GOLDEN.radius.sm,
    backgroundColor: '#FFFFFF',
    paddingVertical: 6,
    paddingHorizontal: 4,
    fontSize: 14,
    fontWeight: '700',
    color: '#1A1818',
    textAlign: 'center',
  },
  scoreInputFieldCbt: { backgroundColor: '#ECEEFF', borderColor: '#818CF8', color: '#1E257F' },
  scoreInputFieldLocked: { backgroundColor: '#F1F5F9', borderColor: '#E2E8F0', color: '#94A3B8' },
  scoreInputFieldPraktik: { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7', color: '#065F46' },
  scoreInputFieldBelowKkm: { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5', color: '#B91C1C' },
  cbtMiniTag: { marginTop: 3, fontSize: 9, fontWeight: '800', color: '#1E257F' },
  lockedMiniTag: { marginTop: 3, fontSize: 9, fontWeight: '600', color: '#64748B' },
  praktikMiniTag: { marginTop: 3, fontSize: 9, fontWeight: '700', color: '#047857' },

  tpSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginTop: 14,
    marginBottom: 6,
  },
  tpContainerBox: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#F8F9FA',
    padding: 10,
  },
  emptyTPText: {
    fontSize: 12,
    color: '#94A3B8',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 4,
  },
  tpItemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, gap: 8 },
  uncheckedCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    backgroundColor: '#FFFFFF',
  },
  tpItemText: { flex: 1, fontSize: 12, color: '#64748B', lineHeight: 18 },
  tpItemTextChecked: { color: '#1A1818', fontWeight: '600' },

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
  resetBtn: {
    marginTop: 8,
    minHeight: GOLDEN.space.xl,
    paddingHorizontal: 18,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    justifyContent: 'center',
  },
  resetBtnText: { fontSize: GOLDEN.text.sm, fontWeight: '700', color: '#FFFFFF' },

  stickyFooter: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 12,
    paddingHorizontal: GOLDEN.space.md,
  },
  btnSaveFull: {
    minHeight: 48,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnSaveFullText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
