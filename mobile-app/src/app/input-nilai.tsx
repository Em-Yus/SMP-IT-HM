import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, TextInput, KeyboardAvoidingView, Platform, DeviceEventEmitter, ToastAndroid, RefreshControl } from 'react-native';
import { supabase } from '../../services/supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { ChevronLeft, Save, CheckCircle2, Search, X, MonitorCheck, RefreshCw, Lock } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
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
import { usePullToRefresh } from '../hooks/usePullToRefresh';

export default function InputNilai() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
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
  const [cbtMeta, setCbtMeta] = useState<{ matchedJadwals: any[]; syncedCount: number; error: string | null }>({
    matchedJadwals: [],
    syncedCount: 0,
    error: null,
  });

  const [isLoading, setIsLoading] = useState(false);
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

  const akhirLabel = useMemo(
    () => getKolomUjianAkhirLabel(filterSemester, selectedKelasObj?.tingkat, selectedKelasObj?.nama),
    [filterSemester, selectedKelasObj]
  );

  const activeKkm = useMemo(() => {
    if (!selectedMapelJson) return 75;
    try {
      const parsed = JSON.parse(selectedMapelJson);
      const fullMapel = rawMapels.find((m) => Number(m.id) === Number(parsed?.id));
      return resolveMapelKkm(fullMapel || parsed);
    } catch {
      return 75;
    }
  }, [selectedMapelJson, rawMapels]);

  useEffect(() => {
    fetchMasterData();
  
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      console.log('Global refresh triggered in ' + 'src\app\input-nilai.tsx');
      if (Platform.OS === 'android') { ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT); }
    fetchMasterData();
  
    });

    return () => listener.remove();
  }, []);

  const fetchMasterData = async () => {
    try {
      const [resKelas, resMapel] = await Promise.all([
        supabase.from('data_kelas').select('id, nama_kelas, tingkat').order('nama_kelas', { ascending: true }),
        supabase.from('data_mapel').select('id, nama_mapel, kkm_mapel(kkm_akademik)').order('urutan', { ascending: true })
      ]);

      let kelases = resKelas.data || [];
      let mapels = resMapel.data || [];
      setRawMapels(mapels);

      const userSession = await AsyncStorage.getItem('user_guru');
      if (userSession) {
        const userObj = JSON.parse(userSession);
        if (userObj?.id) {
          const { data: pembData } = await supabase.from('pembelajaran').select('kelas_id, mapel_id').eq('guru_id', userObj.id);
          
          if (pembData && pembData.length > 0) {
            setMyPembelajaran(pembData);
            const myKelasIds = [...new Set(pembData.map(p => Number(p.kelas_id)))];
            const myMapelIds = [...new Set(pembData.map(p => Number(p.mapel_id)))];
            
            kelases = kelases.filter(k => myKelasIds.includes(k.id));
            mapels = mapels.filter(m => myMapelIds.includes(m.id));
          } else {
            kelases = []; mapels = [];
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
    if (selectedKelasJson && myPembelajaran.length > 0) {
      const kelasObj = JSON.parse(selectedKelasJson);
      const allowedMapelIds = myPembelajaran.filter(p => Number(p.kelas_id) === kelasObj.id).map(p => Number(p.mapel_id));
      setDataMapel(rawMapels.filter(m => allowedMapelIds.includes(m.id)));
      
      if (selectedMapelJson) {
        const mapelObj = JSON.parse(selectedMapelJson);
        if (!allowedMapelIds.includes(mapelObj.id)) setSelectedMapelJson('');
      }
    } else if (!selectedKelasJson && myPembelajaran.length > 0) {
      const allMyMapelIds = [...new Set(myPembelajaran.map(p => Number(p.mapel_id)))];
      setDataMapel(rawMapels.filter(m => allMyMapelIds.includes(m.id)));
    }
  }, [selectedKelasJson, myPembelajaran, rawMapels]);

  const resetDataState = () => {
    setDataNilai([]);
    setSearchQuery('');
    setCbtMeta({ matchedJadwals: [], syncedCount: 0, error: null });
  };

  const fetchSiswaDanNilai = async () => {
    if (!selectedKelasJson || !selectedMapelJson) return Alert.alert('Perhatian', 'Pilih Kelas dan Mata Pelajaran terlebih dahulu!');

    const kelasObj = JSON.parse(selectedKelasJson);
    const mapelObj = JSON.parse(selectedMapelJson);
    const targetAkhirLabel = getKolomUjianAkhirLabel(filterSemester, kelasObj.tingkat, kelasObj.nama);

    setIsLoading(true);
    setSearchQuery('');
    try {
      const { data: tpData } = await supabase
        .from('tujuan_pembelajaran')
        .select('id, tujuan_pembelajaran')
        .eq('id_mapel', mapelObj.id)
        .eq('id_kelas', String(kelasObj.tingkat))
        .eq('semester', filterSemester)
        .eq('tahun_pelajaran', filterTahun)
        .eq('status', true);
        
      setDataTP(tpData || []);

      const { data: siswaData, error: siswaError } = await supabase
        .from('data_siswa')
        .select('id, nipd, nisn, nama')
        .eq('kelas', kelasObj.nama)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (siswaError) throw siswaError;
      if (!siswaData || siswaData.length === 0) {
        resetDataState();
        return Alert.alert('Info', 'Tidak ada siswa yang terdaftar di kelas ini.');
      }

      const nipdList = siswaData.map(s => s.nipd);
      const siswaIds = siswaData.map(s => Number(s.id)).filter(Boolean);

      const [nilaiRes, cbtRes] = await Promise.all([
        supabase
          .from('nilai_siswa')
          .select('*')
          .eq('tahun_ajaran', filterTahun)
          .eq('semester', filterSemester)
          .eq('id_kelas', String(kelasObj.id))
          .eq('id_mapel', String(mapelObj.id))
          .in('nipd', nipdList),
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
        const nilaiSiswa = existingNilai.filter(n => n.nipd === siswa.nipd);
        const tugas1 = nilaiSiswa.find(n => n.jenis_nilai === 'Tugas 1');
        const tugas2 = nilaiSiswa.find(n => n.jenis_nilai === 'Tugas 2');
        const tugas3 = nilaiSiswa.find(n => n.jenis_nilai === 'Tugas 3');
        const tugas4 = nilaiSiswa.find(n => n.jenis_nilai === 'Tugas 4');
        const pts = nilaiSiswa.find(n => n.jenis_nilai === 'PTS' || n.jenis_nilai === 'PSTS');
        const pas = nilaiSiswa.find(n => ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'].includes(n.jenis_nilai));
        const praktik = nilaiSiswa.find(n => isUjianPraktikJenis(n.jenis_nilai));

        const cbtScore = cbtScoreMap.get(Number(siswa.id)) || null;
        if (cbtScore) syncedCount += 1;
        
        let rawCapaian = (
          tugas1?.id_tujuan_pemb ||
          tugas2?.id_tujuan_pemb ||
          tugas3?.id_tujuan_pemb ||
          tugas4?.id_tujuan_pemb ||
          pts?.id_tujuan_pemb ||
          pas?.id_tujuan_pemb ||
          praktik?.id_tujuan_pemb
        );
        let optimal: number[] = [];
        let peningkatan: number[] = [];
        if (rawCapaian) {
          try {
            const parsed = JSON.parse(rawCapaian);
            optimal = parsed.optimal || [];
            peningkatan = parsed.peningkatan || [];
          } catch(e) {}
        }

        const resolvedPas = cbtScore
          ? String(cbtScore.nilai)
          : (pas !== undefined && pas !== null ? String(pas.nilai_siswa) : '');

        const pasNeedsSave = Boolean(
          cbtScore && (!pas || Number(pas.nilai_siswa) !== Number(cbtScore.nilai))
        );

        return {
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
          existing_jenis: nilaiSiswa.map(n => n.jenis_nilai),
          pas_from_cbt: Boolean(cbtScore),
          pas_cbt_raw: cbtScore ? cbtScore.rawNilai : null,
          pas_cbt_ujian: cbtScore ? cbtScore.namaUjian : '',
          pas_needs_save: pasNeedsSave,
          capaian_optimal: optimal,
          capaian_peningkatan: peningkatan
        };
      });

      setCbtMeta({
        matchedJadwals: cbtRes.matchedJadwals || [],
        syncedCount,
        error: cbtRes.error || null,
      });
      setDataNilai(combinedData);
    } catch (err: any) {
      Alert.alert('Error', `Gagal memuat data: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSyncCbtOnly = async () => {
    if (!selectedKelasJson || !selectedMapelJson || dataNilai.length === 0) return;
    const kelasObj = JSON.parse(selectedKelasJson);
    const mapelObj = JSON.parse(selectedMapelJson);
    const targetAkhirLabel = getKolomUjianAkhirLabel(filterSemester, kelasObj.tingkat, kelasObj.nama);
    const siswaIds = dataNilai.map(s => Number(s.id_siswa)).filter(Boolean);

    setIsSyncingCbt(true);
    try {
      const cbtRes = await fetchCbtFinalScores(supabase, {
        tahunAjaran: filterTahun,
        semester: filterSemester,
        kelasObj,
        mapelObj,
        siswaIds,
        targetLabel: targetAkhirLabel,
      });

      const cbtScoreMap = cbtRes.scoreMap || new Map();
      const syncedCount = dataNilai.reduce(
        (acc, item) => acc + (cbtScoreMap.has(Number(item.id_siswa)) ? 1 : 0),
        0
      );

      setDataNilai(prev =>
        prev.map(item => {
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
          ? `${syncedCount} dari ${dataNilai.length} siswa telah diperbarui dari hasil Ujian CBT ${targetAkhirLabel}. Jangan lupa klik Simpan Semua Nilai.`
          : `Belum ditemukan sesi Ujian CBT ${targetAkhirLabel} yang selesai untuk kelas & mapel ini.`
      );
    } catch (err: any) {
      Alert.alert('Error', `Gagal menyinkronkan nilai CBT: ${err.message}`);
    } finally {
      setIsSyncingCbt(false);
    }
  };

  const handleInputChange = (nipd: string, field: string, value: string) => {
    setDataNilai(prev =>
      prev.map(item => (item.nipd === nipd ? { ...item, [field]: value } : item))
    );
  };

  const handleCheckboxChange = (nipd: string, listName: string, tpId: number) => {
    setDataNilai(prev =>
      prev.map(item => {
        if (item.nipd !== nipd) return item;
        const currentList = item[listName] || [];
        const updatedList = currentList.includes(tpId)
          ? currentList.filter((id: number) => id !== tpId)
          : [...currentList, tpId];
        return { ...item, [listName]: updatedList };
      })
    );
  };

  const handleSimpan = async () => {
    if (dataNilai.length === 0) return;
    setIsSaving(true);
    try {
      const kelasObj = JSON.parse(selectedKelasJson);
      const mapelObj = JSON.parse(selectedMapelJson);
      const payload: any[] = [];
      const toDeleteByNipd: Array<{ nipd: string; jenisList: string[] }> = [];
      const nik_guru = 'admin';
      const hasScore = (v: any) => v !== '' && v !== null && v !== undefined && String(v).trim() !== '';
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

      dataNilai.forEach(siswa => {
        if (!siswa.nipd) return;
        let capaianValue = null;
        if (siswa.capaian_optimal?.length || siswa.capaian_peningkatan?.length) {
          capaianValue = JSON.stringify({ optimal: siswa.capaian_optimal || [], peningkatan: siswa.capaian_peningkatan || [] });
        }

        const baseRow = {
          tahun_ajaran: filterTahun, semester: filterSemester,
          id_kelas: String(kelasObj.id), id_mapel: String(mapelObj.id),
          nipd: siswa.nipd, id_tujuan_pemb: capaianValue, nik_guru
        };

        const existingJenisSet = new Set<string>(siswa.existing_jenis || []);
        const clearedJenis: string[] = [];

        scoreFields.forEach(({ field, jenis, aliases }) => {
          if (hasScore(siswa[field])) {
            payload.push({ ...baseRow, jenis_nilai: jenis, nilai_siswa: toScoreInt(siswa[field]) });
          } else {
            aliases.forEach(alias => {
              if (existingJenisSet.has(alias)) clearedJenis.push(alias);
            });
          }
        });

        if (clearedJenis.length > 0) {
          toDeleteByNipd.push({ nipd: siswa.nipd, jenisList: [...new Set(clearedJenis)] });
        }
      });

      if (payload.length === 0 && toDeleteByNipd.length === 0) {
        Alert.alert('Belum Ada Nilai', 'Masukkan minimal satu nilai siswa terlebih dahulu sebelum menyimpan.');
        return;
      }

      if (payload.length > 0) {
        const { error } = await supabase
          .from('nilai_siswa')
          .upsert(payload, { onConflict: 'tahun_ajaran, semester, id_kelas, id_mapel, jenis_nilai, nipd' });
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
              .eq('id_kelas', String(kelasObj.id))
              .eq('id_mapel', String(mapelObj.id))
              .eq('nipd', nipd)
              .in('jenis_nilai', jenisList);
            if (delErr) throw delErr;
          })
        );
      }

      setDataNilai(prev =>
        prev.map(item => {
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
      Alert.alert('Error', `Gagal menyimpan nilai: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const ranksMap = useMemo(() => {
    const map: Record<string, { rank: number; avg: number; hasScore: boolean }> = {};
    if (dataNilai.length > 0) {
      const scoredData = dataNilai.map(item => {
        const scores = [
          parseFloat(item.nilai_tugas_1), parseFloat(item.nilai_tugas_2),
          parseFloat(item.nilai_tugas_3), parseFloat(item.nilai_tugas_4),
          parseFloat(item.nilai_pts), parseFloat(item.nilai_pas),
          parseFloat(item.nilai_praktik)
        ].filter(v => !isNaN(v));

        const total = scores.reduce((sum, v) => sum + v, 0);
        const avg = scores.length > 0 ? (total / scores.length) : 0;
        return { nipd: item.nipd, avg: avg, hasScore: scores.length > 0 };
      });
      scoredData.sort((a, b) => b.avg - a.avg);
      let currentRank = 1;
      scoredData.forEach((sd, index) => {
        if (index > 0 && sd.avg < scoredData[index - 1].avg) currentRank = index + 1;
        map[sd.nipd] = { rank: currentRank, avg: sd.avg, hasScore: sd.hasScore };
      });
    }
    return map;
  }, [dataNilai]);

  const filteredDataNilai = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataNilai;
    return dataNilai.filter(item =>
      String(item.nama_lengkap || '').toLowerCase().includes(q) ||
      String(item.nipd || '').toLowerCase().includes(q) ||
      String(item.nisn || '').toLowerCase().includes(q)
    );
  }, [dataNilai, searchQuery]);

  const unsavedCbtCount = useMemo(
    () => dataNilai.filter(item => item.pas_from_cbt && item.pas_needs_save).length,
    [dataNilai]
  );

  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 44 : 20);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 20) + 12 }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}><ChevronLeft color="#fff" size={24} /></TouchableOpacity>
          <Text style={styles.headerTitle}>Input Nilai</Text>
        </View>
        <Text style={styles.headerSubtitle}>
          Nilai Tugas 1–4, PSTS, {akhirLabel} (CBT), &amp; Ujian Praktik (opsional).
        </Text>
      </View>

      <ScrollView refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} colors={['#1E257F']} tintColor="#1E257F" />} style={styles.content} keyboardShouldPersistTaps="handled">
        
        {/* SECTION 1: FILTER (Card Filter Tetap) */}
        <View style={styles.filterCard}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Tahun Pelajaran</Text>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={filterTahun} onValueChange={(v) => { setFilterTahun(v); resetDataState(); }}>
                  {tahunOptions.map(tp => (
                    <Picker.Item key={tp} label={tp} value={tp} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Semester</Text>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={filterSemester} onValueChange={(v) => { setFilterSemester(v); resetDataState(); }}>
                  <Picker.Item label="Ganjil" value="Ganjil" />
                  <Picker.Item label="Genap" value="Genap" />
                </Picker>
              </View>
            </View>
          </View>

          <Text style={styles.filterLabel}>Kelas</Text>
          <View style={styles.pickerWrapper}>
            <Picker selectedValue={selectedKelasJson} onValueChange={(v) => { setSelectedKelasJson(v); resetDataState(); }}>
              <Picker.Item label="-- Pilih Kelas --" value="" />
              {dataKelas.map((k, idx) => <Picker.Item key={idx} label={k.nama_kelas} value={JSON.stringify({id: k.id, nama: k.nama_kelas, tingkat: k.tingkat})} />)}
            </Picker>
          </View>

          <Text style={styles.filterLabel}>Mata Pelajaran</Text>
          <View style={styles.pickerWrapper}>
            <Picker selectedValue={selectedMapelJson} onValueChange={(v) => { setSelectedMapelJson(v); resetDataState(); }}>
              <Picker.Item label="-- Pilih Mapel --" value="" />
              {dataMapel.map((m, idx) => <Picker.Item key={idx} label={m.nama_mapel} value={JSON.stringify({id: m.id, nama: m.nama_mapel})} />)}
            </Picker>
          </View>

          <TouchableOpacity style={styles.btnFetch} onPress={fetchSiswaDanNilai} disabled={isLoading}>
            {isLoading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnFetchText}>Tampilkan Siswa</Text>}
          </TouchableOpacity>
        </View>

        {/* SECTION 1B: SEARCH BAR & INFO CBT */}
        {dataNilai.length > 0 && (
          <View style={styles.toolbarCard}>
            <View style={styles.searchBarWrapper}>
              <Search size={18} color="#64748B" />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari nama siswa, NIPD, atau NISN..."
                placeholderTextColor="#94A3B8"
                value={searchQuery}
                onChangeText={setSearchQuery}
                returnKeyType="search"
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.clearSearchBtn} activeOpacity={0.7}>
                  <X size={16} color="#64748B" />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.toolbarMetaRow}>
              <Text style={styles.searchCountText}>
                {searchQuery
                  ? `Menampilkan ${filteredDataNilai.length} dari ${dataNilai.length} siswa`
                  : `Total ${dataNilai.length} siswa`}
              </Text>

              <TouchableOpacity
                style={styles.cbtSyncBtn}
                onPress={handleSyncCbtOnly}
                disabled={isSyncingCbt}
                activeOpacity={0.75}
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
              <MonitorCheck size={16} color="#1E257F" />
              <Text style={styles.cbtInfoText}>
                Kolom <Text style={{ fontWeight: 'bold' }}>{akhirLabel}</Text> diambil dari hasil Ujian CBT ({cbtMeta.syncedCount}/{dataNilai.length} siswa) &bull; <Text style={{ fontWeight: 'bold', color: '#B91C1C' }}>KKM {activeKkm}</Text> (merah = &lt; KKM).
              </Text>
            </View>

            {unsavedCbtCount > 0 && (
              <View style={styles.cbtUnsavedBanner}>
                <Text style={styles.cbtUnsavedText}>
                  {unsavedCbtCount} nilai {akhirLabel} CBT terbaru belum tersimpan ke Rapor. Tap &quot;Simpan Semua Nilai&quot;.
                </Text>
              </View>
            )}
          </View>
        )}

        {/* SECTION 2: DAFTAR KARTU NILAI SISWA */}
        {dataNilai.length > 0 && (
          <View style={styles.cardListContainer}>
            {filteredDataNilai.length === 0 ? (
              <View style={styles.emptySearchCard}>
                <Search size={32} color="#CBD5E1" />
                <Text style={styles.emptySearchTitle}>Siswa tidak ditemukan</Text>
                <Text style={styles.emptySearchSub}>
                  Tidak ada siswa yang cocok dengan kata kunci &quot;{searchQuery}&quot;.
                </Text>
                <TouchableOpacity style={styles.btnResetSearch} onPress={() => setSearchQuery('')}>
                  <Text style={styles.btnResetSearchText}>Reset Pencarian</Text>
                </TouchableOpacity>
              </View>
            ) : (
              filteredDataNilai.map((item) => {
                const studentRank = ranksMap[item.nipd];
                const avgVal = studentRank?.avg;
                const avgDisplay = avgVal && avgVal > 0 ? (avgVal % 1 === 0 ? avgVal.toFixed(0) : avgVal.toFixed(1)) : '0';
                const rankDisplay = avgVal && avgVal > 0 ? String(studentRank?.rank || '0') : '0';
                const avgBelowKkm = Boolean(studentRank?.hasScore && isScoreBelowKkm(avgVal, activeKkm));
                const pasBelowKkm = isScoreBelowKkm(item.nilai_pas, activeKkm);
                const praktikBelowKkm = isScoreBelowKkm(item.nilai_praktik, activeKkm);

                return (
                  <View key={item.id_siswa || item.nipd} style={styles.studentCard}>
                    {/* Baris Atas: Nama Siswa & NISN/NIPD (Kiri) | Rata-rata & Rank (Kanan) */}
                    <View style={styles.cardHeaderRow}>
                      <View style={styles.studentInfoCol}>
                        <Text style={styles.studentNameTitle} numberOfLines={2}>
                          {item.no_urut}. {item.nama_lengkap}
                        </Text>
                        <Text style={styles.studentNisnNipd}>
                          {item.nisn ? item.nisn : '-'} / {item.nipd ? item.nipd : '-'}
                        </Text>
                      </View>

                      <View style={styles.statBadgesRow}>
                        {/* Box Rata-rata */}
                        <View style={styles.statBoxCol}>
                          <Text style={styles.statLabel}>Rata-rata</Text>
                          <View style={[styles.avgBox, avgBelowKkm && styles.avgBoxBelowKkm]}>
                            <Text style={[styles.avgText, avgBelowKkm && styles.avgTextBelowKkm]}>{avgDisplay}</Text>
                          </View>
                        </View>

                        {/* Box Rank */}
                        <View style={styles.statBoxCol}>
                          <Text style={styles.statLabel}>Rank</Text>
                          <View style={styles.rankBox}>
                            <Text style={styles.rankText}>{rankDisplay}</Text>
                          </View>
                        </View>
                      </View>
                    </View>

                    {/* Baris Nilai 1: Tugas 1 - Tugas 4 */}
                    <View style={styles.scoresRow}>
                      <View style={styles.scoreCol}>
                        <Text style={styles.scoreLabel}>Tugas 1</Text>
                        <TextInput
                          style={[
                            styles.scoreInputField,
                            isScoreBelowKkm(item.nilai_tugas_1, activeKkm) && styles.scoreInputFieldBelowKkm,
                          ]}
                          keyboardType="numeric"
                          placeholder="-"
                          placeholderTextColor="#9CA3AF"
                          value={item.nilai_tugas_1}
                          onChangeText={(t) => handleInputChange(item.nipd, 'nilai_tugas_1', t)}
                        />
                      </View>

                      <View style={styles.scoreCol}>
                        <Text style={styles.scoreLabel}>Tugas 2</Text>
                        <TextInput
                          style={[
                            styles.scoreInputField,
                            isScoreBelowKkm(item.nilai_tugas_2, activeKkm) && styles.scoreInputFieldBelowKkm,
                          ]}
                          keyboardType="numeric"
                          placeholder="-"
                          placeholderTextColor="#9CA3AF"
                          value={item.nilai_tugas_2}
                          onChangeText={(t) => handleInputChange(item.nipd, 'nilai_tugas_2', t)}
                        />
                      </View>

                      <View style={styles.scoreCol}>
                        <Text style={styles.scoreLabel}>Tugas 3</Text>
                        <TextInput
                          style={[
                            styles.scoreInputField,
                            isScoreBelowKkm(item.nilai_tugas_3, activeKkm) && styles.scoreInputFieldBelowKkm,
                          ]}
                          keyboardType="numeric"
                          placeholder="-"
                          placeholderTextColor="#9CA3AF"
                          value={item.nilai_tugas_3}
                          onChangeText={(t) => handleInputChange(item.nipd, 'nilai_tugas_3', t)}
                        />
                      </View>

                      <View style={styles.scoreCol}>
                        <Text style={styles.scoreLabel}>Tugas 4</Text>
                        <TextInput
                          style={[
                            styles.scoreInputField,
                            isScoreBelowKkm(item.nilai_tugas_4, activeKkm) && styles.scoreInputFieldBelowKkm,
                          ]}
                          keyboardType="numeric"
                          placeholder="-"
                          placeholderTextColor="#9CA3AF"
                          value={item.nilai_tugas_4}
                          onChangeText={(t) => handleInputChange(item.nipd, 'nilai_tugas_4', t)}
                        />
                      </View>
                    </View>

                    {/* Baris Nilai 2: PSTS, PSAS/PSAT/PSAJ (CBT), & Ujian Praktik (Opsional) */}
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
                          placeholderTextColor="#9CA3AF"
                          value={item.nilai_pts}
                          onChangeText={(t) => handleInputChange(item.nipd, 'nilai_pts', t)}
                        />
                      </View>

                      <View style={styles.scoreCol}>
                        <View style={styles.scoreLabelRow}>
                          <Text style={[styles.scoreLabel, styles.scoreLabelCbt, styles.scoreLabelInline]}>{akhirLabel}</Text>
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
                          keyboardType="numeric"
                          placeholder="-"
                          placeholderTextColor="#9CA3AF"
                          value={item.nilai_pas}
                          editable={false}
                        />
                        <Text style={item.pas_from_cbt ? styles.cbtMiniTag : styles.lockedMiniTag}>
                          {item.pas_from_cbt ? 'CBT • Terkunci' : 'Otomatis CBT'}
                        </Text>
                      </View>

                      <View style={styles.scoreCol}>
                        <Text style={[styles.scoreLabel, styles.scoreLabelPraktik]}>Ujian Praktik</Text>
                        <TextInput
                          style={[
                            styles.scoreInputField,
                            praktikBelowKkm ? styles.scoreInputFieldBelowKkm : styles.scoreInputFieldPraktik,
                          ]}
                          keyboardType="numeric"
                          placeholder="-"
                          placeholderTextColor="#9CA3AF"
                          value={item.nilai_praktik}
                          onChangeText={(t) => handleInputChange(item.nipd, 'nilai_praktik', t)}
                        />
                        <Text style={styles.praktikMiniTag}>Opsional</Text>
                      </View>
                    </View>

                    {/* Tujuan Pembelajaran yang tercapai */}
                    <Text style={styles.tpSectionTitle}>Tujuan Pembelajaran yang tercapai</Text>
                    
                    <View style={styles.tpContainerBox}>
                      {dataTP.length === 0 ? (
                        <Text style={styles.emptyTPText}>Belum ada data Tujuan Pembelajaran untuk kelas dan mapel ini</Text>
                      ) : (
                        dataTP.map((tp) => {
                          const isChecked = item.capaian_optimal?.includes(tp.id);
                          return (
                            <TouchableOpacity
                              key={tp.id}
                              style={styles.tpItemRow}
                              onPress={() => handleCheckboxChange(item.nipd, 'capaian_optimal', tp.id)}
                              activeOpacity={0.7}
                            >
                              {isChecked ? (
                                <CheckCircle2 size={18} color="#2563EB" />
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
              })
            )}
          </View>
        )}

        {/* Spacer di bawah agar konten terbawah tidak tertutup tombol simpan */}
        <View style={{ height: 130 + bottomPadding }} />
      </ScrollView>

      {/* Floating Save Button - Diangkat ke atas agar tidak tertutup navigasi bawaan Android */}
      {dataNilai.length > 0 && (
        <View style={[styles.floatingAction, { bottom: bottomPadding + 14 }]}>
          <TouchableOpacity style={styles.btnSaveFull} onPress={handleSimpan} disabled={isSaving} activeOpacity={0.85}>
            {isSaving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Save color="#fff" size={20} />
                <Text style={styles.btnSaveFullText}>Simpan Semua Nilai</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: { backgroundColor: '#1E257F', paddingTop: 50, paddingBottom: 20, paddingHorizontal: 20 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  backBtn: { marginRight: 16 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#fff' },
  headerSubtitle: { color: '#ECEEFF', fontSize: 13 },
  
  content: { flex: 1, padding: 16 },
  filterCard: { backgroundColor: '#fff', padding: 16, borderRadius: 18, marginBottom: 14, borderWidth: 1, borderColor: '#E2E8F0', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 4, elevation: 2 },
  filterLabel: { fontSize: 12, fontWeight: 'bold', color: '#6C757D', marginBottom: 4 },
  pickerWrapper: { backgroundColor: '#F8F9FA', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, marginBottom: 12, overflow: 'hidden' },
  btnFetch: { backgroundColor: '#1E257F', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  btnFetchText: { color: '#fff', fontSize: 15, fontWeight: 'bold' },

  toolbarCard: {
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  searchBarWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1A1818',
  },
  clearSearchBtn: {
    padding: 4,
  },
  toolbarMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  searchCountText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  cbtSyncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  cbtSyncBtnText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#1E257F',
  },
  cbtInfoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF2FF',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  cbtInfoText: {
    flex: 1,
    fontSize: 12,
    color: '#1E257F',
    lineHeight: 17,
  },
  cbtUnsavedBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  cbtUnsavedText: {
    fontSize: 12,
    color: '#92400E',
    fontWeight: '600',
    lineHeight: 17,
  },
  emptySearchCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptySearchTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#334155',
    marginTop: 4,
  },
  emptySearchSub: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  btnResetSearch: {
    marginTop: 8,
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
  },
  btnResetSearchText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: 'bold',
  },

  cardListContainer: { gap: 16 },
  studentCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  studentInfoCol: {
    flex: 1,
    paddingRight: 8,
  },
  studentNameTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1A1818',
    letterSpacing: -0.3,
  },
  studentNisnNipd: {
    fontSize: 13,
    fontWeight: '500',
    color: '#6C757D',
    marginTop: 2,
  },
  statBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statBoxCol: {
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1A1818',
    marginBottom: 3,
  },
  avgBox: {
    borderWidth: 1.5,
    borderColor: '#00B4D8',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingVertical: 3,
    paddingHorizontal: 12,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avgBoxBelowKkm: {
    borderColor: '#EF4444',
    backgroundColor: '#FEE2E2',
  },
  avgText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#00B4D8',
  },
  avgTextBelowKkm: {
    color: '#B91C1C',
  },
  rankBox: {
    borderWidth: 1.5,
    borderColor: '#2EC4B6',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingVertical: 3,
    paddingHorizontal: 12,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#2EC4B6',
  },
  scoresRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 14,
  },
  scoresRowSecondary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 10,
  },
  scoreCol: {
    flex: 1,
    alignItems: 'center',
  },
  scoreLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1A1818',
    marginBottom: 4,
  },
  scoreLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    marginBottom: 4,
  },
  scoreLabelInline: {
    marginBottom: 0,
  },
  scoreLabelCbt: {
    color: '#1E257F',
  },
  scoreLabelPraktik: {
    color: '#047857',
  },
  scoreInputField: {
    width: '100%',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    paddingVertical: 6,
    paddingHorizontal: 2,
    fontSize: 14,
    fontWeight: 'bold',
    color: '#1A1818',
    textAlign: 'center',
  },
  scoreInputFieldCbt: {
    backgroundColor: '#EEF2FF',
    borderColor: '#818CF8',
    color: '#1E257F',
  },
  scoreInputFieldLocked: {
    backgroundColor: '#F3F4F6',
    borderColor: '#E5E7EB',
    color: '#9CA3AF',
  },
  scoreInputFieldPraktik: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
    color: '#065F46',
  },
  scoreInputFieldBelowKkm: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
    color: '#B91C1C',
  },
  cbtMiniTag: {
    marginTop: 3,
    fontSize: 9,
    fontWeight: '800',
    color: '#1E257F',
    letterSpacing: 0.4,
  },
  lockedMiniTag: {
    marginTop: 3,
    fontSize: 9,
    fontWeight: '600',
    color: '#6B7280',
  },
  praktikMiniTag: {
    marginTop: 3,
    fontSize: 9,
    fontWeight: '700',
    color: '#059669',
    letterSpacing: 0.3,
  },
  tpSectionTitle: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: 'bold',
    color: '#1A1818',
    marginTop: 14,
    marginBottom: 8,
  },
  tpContainerBox: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    backgroundColor: '#F8F9FA',
    padding: 12,
  },
  emptyTPText: {
    fontSize: 12,
    color: '#ADB5BD',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 6,
  },
  tpItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    gap: 8,
  },
  uncheckedCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: '#ADB5BD',
    backgroundColor: '#ffffff',
  },
  tpItemText: {
    flex: 1,
    fontSize: 12,
    color: '#6C757D',
    lineHeight: 18,
  },
  tpItemTextChecked: {
    color: '#1A1818',
    fontWeight: '500',
  },
  floatingAction: {
    position: 'absolute',
    left: 16,
    right: 16,
  },
  btnSaveFull: {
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
  btnSaveFullText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: 'bold',
  },
});
