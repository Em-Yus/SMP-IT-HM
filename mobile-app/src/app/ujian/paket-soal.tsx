import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BookOpen,
  ChevronLeft,
  Edit3,
  Layers,
  Printer,
  Search,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../../../services/supabaseClient';
import {
  buildPaketSoalBoxPrintHtml,
  countSoalByJenis,
} from '../../utils/cbtPaketPrintHelper';
import {
  getDefaultSemester,
  getDefaultTahunPelajaran,
  getDaftarTahunPelajaran,
} from '../../utils/nilaiHelper';

const JENIS_OPTIONS = ['Semua', 'PSTS', 'PSAS', 'PSAT', 'PSAJ', 'Tugas'];
const TINGKAT_OPTIONS = ['7', '8', '9'];
const JENIS_SOAL_OPTIONS = [
  { id: 'pilihan_ganda', label: 'PG' },
  { id: 'isian_singkat', label: 'Isian' },
  { id: 'esai', label: 'Esai' },
];

function parsePaketMeta(raw: any) {
  const def = {
    catatan: '',
    kisi_kisi: null as any,
    keyboard_aman: false,
    soal_difficulty: null as any,
    paket_policy: { minSoal: 30, maxSoal: 40, jenisSoal: ['pilihan_ganda', 'isian_singkat', 'esai'], minEsaiWords: 5 },
  };
  if (!raw) return def;
  const s = String(raw).trim();
  if (s.startsWith('{') && s.endsWith('}')) {
    try {
      const p = JSON.parse(s);
      const pol = p.paket_policy || {};
      return {
        catatan: String(p.catatan || ''),
        kisi_kisi: p.kisi_kisi ?? null,
        keyboard_aman: Boolean(p.keyboard_aman),
        soal_difficulty: p.soal_difficulty ?? null,
        paket_policy: {
          minSoal: Number(pol.minSoal ?? 30) || 30,
          maxSoal: Number(pol.maxSoal ?? 40) || 40,
          jenisSoal:
            Array.isArray(pol.jenisSoal) && pol.jenisSoal.length > 0
              ? pol.jenisSoal
              : ['pilihan_ganda', 'isian_singkat', 'esai'],
          minEsaiWords: Math.max(2, Math.min(50, Number(pol.minEsaiWords ?? 5) || 5)),
        },
      };
    } catch {
      return { ...def, catatan: s };
    }
  }
  return { ...def, catatan: s };
}

function serializePaketMeta(meta: any): string {
  return JSON.stringify({
    __v: 1,
    __type: 'cbt_bank_meta',
    catatan: String(meta.catatan || '').trim(),
    kisi_kisi: meta.kisi_kisi ?? null,
    keyboard_aman: Boolean(meta.keyboard_aman),
    soal_difficulty: meta.soal_difficulty ?? null,
    paket_policy: meta.paket_policy,
  });
}

function buildKodePaket(
  jenisUjian: string,
  namaMapel: string,
  tingkat: string,
  tahunPelajaran: string,
  semester: string
): string {
  const cleanJenis = String(jenisUjian || 'PSAS').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const words = String(namaMapel || 'MAPEL')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const mapelCode =
    words.length === 1
      ? words[0].slice(0, 8)
      : words
          .map((w) => w.slice(0, 3))
          .join('')
          .slice(0, 10);
  const startYear = String(tahunPelajaran || '2026/2027').split('/')[0] || '2026';
  const semCode = String(semester || 'Ganjil').toLowerCase() === 'genap' ? 'G2' : 'G1';
  return `${cleanJenis}-${mapelCode}-${tingkat}-${startYear}${semCode}`;
}

export default function PaketSoalScreen() {
  const insets = useSafeAreaInsets();
  const defaultTahun = useMemo(() => getDefaultTahunPelajaran(), []);
  const defaultSemester = useMemo(() => getDefaultSemester(), []);
  const daftarTahun = useMemo(() => getDaftarTahunPelajaran(), []);

  const [currentUser, setCurrentUser] = useState<any>(null);
  const [canManagePaket, setCanManagePaket] = useState(false);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<'Ganjil' | 'Genap'>(defaultSemester);
  const [filterJenis, setFilterJenis] = useState('PSAS');
  const [filterTingkat, setFilterTingkat] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [bankList, setBankList] = useState<any[]>([]);
  const [mapelList, setMapelList] = useState<any[]>([]);

  // Bottom Sheet Generate (Mandiri, tidak bergantung filter halaman)
  const [genOpen, setGenOpen] = useState(false);
  const [genTahun, setGenTahun] = useState(defaultTahun);
  const [genSemester, setGenSemester] = useState<'Ganjil' | 'Genap'>(defaultSemester);
  const [genJenis, setGenJenis] = useState('PSAS');
  const [genTingkat, setGenTingkat] = useState<string[]>(['7', '8', '9']);

  // Bottom Sheet Edit
  const [editOpen, setEditOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<any>(null);
  const [editKode, setEditKode] = useState('');
  const [editJudul, setEditJudul] = useState('');

  // Bottom Sheet Pengaturan (Tunggal & Massal)
  const [setOpen, setSetOpen] = useState(false);
  const [setBulk, setSetBulk] = useState(false);
  const [setTarget, setSetTarget] = useState<any>(null);
  const [setAcakSoal, setSetAcakSoal] = useState(true);
  const [setAcakOpsi, setSetAcakOpsi] = useState(true);
  const [setWajibDijawab, setSetWajibDijawab] = useState(false);
  const [setModeBerkelanjutan, setSetModeBerkelanjutan] = useState(false);
  const [setKeyboardAman, setSetKeyboardAman] = useState(false);
  const [setSkemaKonversi, setSetSkemaKonversi] = useState('tanpa_konversi');
  const [setMinSoal, setSetMinSoal] = useState('30');
  const [setMaxSoal, setSetMaxSoal] = useState('40');
  const [setJenisSoal, setSetJenisSoal] = useState<string[]>(['pilihan_ganda', 'isian_singkat', 'esai']);
  const [setMinKataEsai, setSetMinKataEsai] = useState('5');

  // Bottom Sheet Cetak PDF Kartu Paket Soal (khusus kotak Dokumen Rahasia)
  const [printOpen, setPrintOpen] = useState(false);
  const [printTargets, setPrintTargets] = useState<any[]>([]);
  const [printingPdf, setPrintingPdf] = useState(false);

  const orderedMapels = useMemo(
    () =>
      (mapelList || [])
        .filter((m) => m.urutan !== null && m.urutan !== undefined && String(m.urutan).trim() !== '')
        .sort((a, b) => Number(a.urutan) - Number(b.urutan)),
    [mapelList]
  );

  const mapelMap = useMemo(() => {
    const m = new Map<number, any>();
    mapelList.forEach((item) => m.set(Number(item.id), item));
    return m;
  }, [mapelList]);

  const fetchData = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const userStr = await AsyncStorage.getItem('user_guru');
      const userObj = userStr ? JSON.parse(userStr) : null;
      setCurrentUser(userObj);

      let isEditor = userObj?.role === 'admin';
      if (userObj?.id) {
        const [{ data: jg }, { data: skAktif }] = await Promise.all([
          supabase
            .from('jabatan_guru')
            .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
            .eq('guru_id', userObj.id)
            .maybeSingle(),
          supabase
            .from('cbt_sk_panitia')
            .select('ketua_guru_id, sekretaris_guru_id, status')
            .neq('status', 'diberhentikan')
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        const roles = [
          jg?.jabatan_utama,
          jg?.jabatan_lain_1,
          jg?.jabatan_lain_2,
          jg?.jabatan_lain_3,
        ]
          .filter(Boolean)
          .map((r) => String(r).toLowerCase());
        if (
          roles.some(
            (r) =>
              r.includes('ketua panitia') ||
              r.includes('sekretaris') ||
              r.includes('operator') ||
              r.includes('admin') ||
              r.includes('kepala sekolah') ||
              r.includes('kepsek') ||
              r.includes('waka') ||
              r.includes('kurikulum')
          )
        ) {
          isEditor = true;
        }
        if (
          skAktif &&
          (Number(skAktif.ketua_guru_id) === Number(userObj.id) ||
            Number(skAktif.sekretaris_guru_id) === Number(userObj.id))
        ) {
          isEditor = true;
        }
      }
      setCanManagePaket(isEditor);

      const [bankRes, mapelRes] = await Promise.all([
        supabase
          .from('cbt_bank_soal')
          .select('*, data_mapel(id, nama_mapel, urutan)')
          .order('created_at', { ascending: false }),
        supabase
          .from('data_mapel')
          .select('id, nama_mapel, urutan')
          .order('urutan', { ascending: true, nullsFirst: false })
          .order('nama_mapel', { ascending: true }),
      ]);

      setBankList(bankRes.data || []);
      setMapelList(mapelRes.data || []);
    } catch (err) {
      console.error('Gagal muat Paket Soal mobile:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const filteredBanks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (bankList || [])
      .filter((b) => {
        if (filterTahun && b.tahun_pelajaran && String(b.tahun_pelajaran).trim() !== filterTahun) return false;
        if (filterSemester && b.semester && String(b.semester).trim().toLowerCase() !== filterSemester.toLowerCase()) return false;
        if (filterJenis !== 'Semua' && String(b.jenis_ujian || '').trim().toLowerCase() !== filterJenis.toLowerCase()) return false;
        if (filterTingkat !== 'Semua' && String(b.tingkat_kelas || '') !== String(filterTingkat)) return false;
        if (q) {
          const hay = `${b.kode_bank || ''} ${b.judul || ''} ${b.data_mapel?.nama_mapel || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const uA = mapelMap.get(Number(a.mapel_id))?.urutan ?? 9999;
        const uB = mapelMap.get(Number(b.mapel_id))?.urutan ?? 9999;
        if (uA !== uB) return Number(uA) - Number(uB);
        return Number(a.tingkat_kelas || 0) - Number(b.tingkat_kelas || 0);
      });
  }, [bankList, filterTahun, filterSemester, filterJenis, filterTingkat, searchQuery, mapelMap]);

  const kpiStats = useMemo(() => {
    const total = filteredBanks.length;
    const terisi = filteredBanks.filter((b) => Number(b.total_soal || 0) > 0).length;
    return { total, terisi, kosong: total - terisi, mapelUrut: orderedMapels.length };
  }, [filteredBanks, orderedMapels.length]);

  const handleGenerate = async () => {
    if (genTingkat.length === 0 || orderedMapels.length === 0) {
      Alert.alert('Info', 'Pilih minimal 1 tingkat kelas dan pastikan ada mapel bernomor urut.');
      return;
    }
    const jenisTarget = genJenis || 'PSAS';
    const tahunTarget = genTahun || defaultTahun;
    const semesterTarget = genSemester || defaultSemester;

    const existingKeys = new Set(
      bankList.map(
        (b) =>
          `${Number(b.mapel_id)}|${String(b.tingkat_kelas)}|${String(b.jenis_ujian || '').toUpperCase()}|${String(b.tahun_pelajaran || '')}|${String(b.semester || '').toLowerCase()}`
      )
    );

    const toInsert: any[] = [];
    orderedMapels.forEach((m) => {
      genTingkat.forEach((tk) => {
        const key = `${Number(m.id)}|${tk}|${jenisTarget.toUpperCase()}|${tahunTarget}|${semesterTarget.toLowerCase()}`;
        if (existingKeys.has(key)) return;
        toInsert.push({
          kode_bank: buildKodePaket(jenisTarget, m.nama_mapel, tk, tahunTarget, semesterTarget),
          judul: `${jenisTarget} - ${m.nama_mapel} - Kelas ${tk} (Semester ${semesterTarget} TP ${tahunTarget})`,
          mapel_id: Number(m.id),
          tingkat_kelas: tk,
          jenis_ujian: jenisTarget,
          tahun_pelajaran: tahunTarget,
          semester: semesterTarget,
          guru_id: currentUser?.id || null,
          total_soal: 0,
          acak_soal: true,
          acak_opsi: true,
          wajib_dijawab: false,
          mode_berkelanjutan: false,
          skema_konversi: 'tanpa_konversi',
        });
      });
    });

    if (toInsert.length === 0) {
      Alert.alert('Sudah Tersedia', 'Semua paket soal untuk periode & tingkat ini sudah dibuat.');
      setGenOpen(false);
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.from('cbt_bank_soal').insert(toInsert);
      if (error) throw error;
      setGenOpen(false);
      setFilterTahun(tahunTarget);
      setFilterSemester(semesterTarget);
      setFilterJenis(jenisTarget);
      setFilterTingkat('Semua');
      Alert.alert('Berhasil', `${toInsert.length} paket soal berhasil digenerate.`);
      await fetchData(true);
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal generate paket soal.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editTarget || !editKode.trim() || !editJudul.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('cbt_bank_soal')
        .update({
          kode_bank: editKode.trim().toUpperCase(),
          judul: editJudul.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', editTarget.id);
      if (error) throw error;
      setEditOpen(false);
      await fetchData(true);
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal memperbarui paket soal.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePengaturan = async () => {
    if (!setBulk && !setTarget) return;
    if (setJenisSoal.length === 0) {
      Alert.alert('Jenis Soal Kosong', 'Pilih minimal 1 jenis soal.');
      return;
    }
    const minVal = Math.max(0, Number(setMinSoal) || 0);
    const rawMax = Math.max(0, Number(setMaxSoal) || 0);
    const maxVal = rawMax > 0 && rawMax < minVal ? minVal : rawMax;
    const targets = setBulk ? filteredBanks : [setTarget];
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const results = await Promise.all(
        targets.map((bank) => {
          const prevMeta = parsePaketMeta(bank.deskripsi);
          const deskripsi = serializePaketMeta({
            ...prevMeta,
            paket_policy: {
              minSoal: minVal,
              maxSoal: maxVal,
              jenisSoal: setJenisSoal,
              minEsaiWords: Math.max(2, Math.min(50, Number(setMinKataEsai) || 5)),
            },
          });
          return supabase
            .from('cbt_bank_soal')
            .update({
              acak_soal: setAcakSoal,
              acak_opsi: setAcakOpsi,
              wajib_dijawab: setWajibDijawab,
              mode_berkelanjutan: setModeBerkelanjutan,
              skema_konversi: setSkemaKonversi,
              deskripsi,
              updated_at: nowIso,
            })
            .eq('id', bank.id);
        })
      );
      const firstErr = results.find((r) => r?.error)?.error;
      if (firstErr) throw firstErr;
      setSetOpen(false);
      await fetchData(true);
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkDelete = () => {
    if (filteredBanks.length === 0) return;
    Alert.alert(
      `Hapus Semua (${filteredBanks.length} Paket)?`,
      `Seluruh ${filteredBanks.length} paket yang tampil beserta butir soalnya akan dihapus permanen.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus Semua',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              const ids = filteredBanks.map((b) => b.id);
              await supabase.from('cbt_soal').delete().in('bank_soal_id', ids);
              const { error } = await supabase.from('cbt_bank_soal').delete().in('id', ids);
              if (error) throw error;
              await fetchData(true);
            } catch (err: any) {
              Alert.alert('Gagal', err?.message || 'Tidak dapat menghapus paket.');
            } finally {
              setSaving(false);
            }
          },
        },
      ]
    );
  };

  const handleDelete = (bank: any) => {
    Alert.alert(
      'Hapus Paket Soal?',
      `Paket "${bank.judul}" beserta seluruh butir soalnya akan dihapus permanen.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              await supabase.from('cbt_soal').delete().eq('bank_soal_id', bank.id);
              const { error } = await supabase.from('cbt_bank_soal').delete().eq('id', bank.id);
              if (error) throw error;
              await fetchData(true);
            } catch (err: any) {
              Alert.alert('Gagal', err?.message || 'Tidak dapat menghapus paket soal.');
            } finally {
              setSaving(false);
            }
          },
        },
      ]
    );
  };

  const handleOpenPrintSheet = (targets: any[]) => {
    const valid = (targets || []).filter(Boolean);
    if (valid.length === 0) return;
    setPrintTargets(valid);
    setPrintOpen(true);
  };

  const handleExecutePrintPdf = async (action: 'print' | 'share') => {
    if (printTargets.length === 0 || printingPdf) return;
    setPrintingPdf(true);
    try {
      const bankIds = printTargets.map((b) => b.id);
      const CHUNK = 20;
      const chunks: any[][] = [];
      for (let i = 0; i < bankIds.length; i += CHUNK) {
        chunks.push(bankIds.slice(i, i + CHUNK));
      }

      const responses = await Promise.all(
        chunks.map((ids) =>
          supabase
            .from('cbt_soal')
            .select('bank_soal_id, jenis_soal')
            .in('bank_soal_id', ids)
        )
      );

      const firstErr = responses.find((r) => r?.error)?.error;
      if (firstErr) throw firstErr;

      const soalByBank = new Map<string, any[]>();
      responses.forEach((res) => {
        (res.data || []).forEach((row: any) => {
          const k = String(row.bank_soal_id);
          if (!soalByBank.has(k)) soalByBank.set(k, []);
          soalByBank.get(k)!.push(row);
        });
      });

      const entries = printTargets.map((bank) => {
        const mInfo = mapelMap.get(Number(bank.mapel_id)) || bank.data_mapel;
        return {
          bank,
          mapelName: mInfo?.nama_mapel || '-',
          counts: countSoalByJenis(soalByBank.get(String(bank.id)) || []),
        };
      });

      const html = buildPaketSoalBoxPrintHtml(entries);
      setPrintOpen(false);

      if (action === 'share') {
        const { uri } = await Print.printToFileAsync({ html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, {
            mimeType: 'application/pdf',
            UTI: 'com.adobe.pdf',
            dialogTitle: 'Bagikan Paket Soal PDF',
          });
        } else {
          await Print.printAsync({ html });
        }
      } else {
        await Print.printAsync({ html });
      }
    } catch (err: any) {
      Alert.alert('Gagal Mencetak', err?.message || 'Tidak dapat membuat dokumen PDF paket soal.');
    } finally {
      setPrintingPdf(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
      {/* Header Solid #1E257F (Standar SMP IT HM 4B) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={8}
          activeOpacity={0.75}
        >
          <ChevronLeft size={24} color="#FFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Paket Soal Ujian
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            Generate &amp; kelola paket sesuai urutan mapel
          </Text>
        </View>
        {canManagePaket && (
          <TouchableOpacity
            onPress={() => setGenOpen(true)}
            style={styles.headerActionPill}
            activeOpacity={0.8}
          >
            <Sparkles size={15} color="#FFF" />
            <Text style={styles.headerActionText}>Generate</Text>
          </TouchableOpacity>
        )}
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {loading ? (
          <View style={{ padding: 16, gap: 12 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={[styles.skeletonCard, { flex: 1, height: 76 }]} />
              <View style={[styles.skeletonCard, { flex: 1, height: 76 }]} />
            </View>
            <View style={[styles.skeletonCard, { height: 112 }]} />
            <View style={[styles.skeletonCard, { height: 112 }]} />
            <View style={[styles.skeletonCard, { height: 112 }]} />
          </View>
        ) : (
          <FlatList
            data={filteredBanks}
            keyExtractor={(item) => String(item.id)}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => fetchData(true)}
                colors={['#1E257F']}
                tintColor="#1E257F"
              />
            }
            contentContainerStyle={{
              padding: 16,
              paddingBottom: Math.max(insets.bottom, 16) + 28,
            }}
            ListHeaderComponent={
              <View style={{ marginBottom: 14 }}>
                {/* 2x2 KPI Seragam Putih (Row-based flex: 1 agar presisi di semua lebar layar) */}
                <View style={styles.kpiGrid}>
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>TOTAL PAKET</Text>
                      <Text style={[styles.kpiVal, { color: '#1E257F' }]}>{kpiStats.total}</Text>
                    </View>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>MAPEL BERURUTAN</Text>
                      <Text style={styles.kpiVal}>{kpiStats.mapelUrut}</Text>
                    </View>
                  </View>
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>TERISI SOAL</Text>
                      <Text style={[styles.kpiVal, { color: '#047857' }]}>{kpiStats.terisi}</Text>
                    </View>
                    <View style={styles.kpiCard}>
                      <Text style={styles.kpiLabel}>BELUM TERISI</Text>
                      <Text style={[styles.kpiVal, { color: kpiStats.kosong > 0 ? '#92400E' : '#047857' }]}>
                        {kpiStats.kosong}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Filter Card (Dropdown 2 Kolom + Pencarian) */}
                <View style={styles.filterCard}>
                  <View style={styles.filterRow}>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>TAHUN PELAJARAN</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterTahun}
                          onValueChange={(val) => setFilterTahun(String(val))}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          {daftarTahun.map((tp) => (
                            <Picker.Item key={tp} label={tp} value={tp} />
                          ))}
                        </Picker>
                      </View>
                    </View>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>SEMESTER</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterSemester}
                          onValueChange={(val) => setFilterSemester(val as 'Ganjil' | 'Genap')}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          <Picker.Item label="Ganjil" value="Ganjil" />
                          <Picker.Item label="Genap" value="Genap" />
                        </Picker>
                      </View>
                    </View>
                  </View>

                  <View style={styles.filterRow}>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>JENIS UJIAN</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterJenis}
                          onValueChange={(val) => setFilterJenis(String(val))}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          {JENIS_OPTIONS.map((j) => (
                            <Picker.Item key={j} label={j === 'Semua' ? 'Semua Jenis' : j} value={j} />
                          ))}
                        </Picker>
                      </View>
                    </View>
                    <View style={styles.filterCol}>
                      <Text style={styles.filterLabel}>TINGKAT KELAS</Text>
                      <View style={styles.pickerBox}>
                        <Picker
                          selectedValue={filterTingkat}
                          onValueChange={(val) => setFilterTingkat(String(val))}
                          style={styles.picker}
                          dropdownIconColor="#1E257F"
                        >
                          <Picker.Item label="Semua Kelas" value="Semua" />
                          {TINGKAT_OPTIONS.map((tk) => (
                            <Picker.Item key={tk} label={`Kelas ${tk}`} value={tk} />
                          ))}
                        </Picker>
                      </View>
                    </View>
                  </View>

                  <View style={styles.searchWrap}>
                    <Search size={15} color="#6C757D" />
                    <TextInput
                      style={styles.searchInput}
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      placeholder="Cari kode paket atau mata pelajaran..."
                      placeholderTextColor="#94A3B8"
                    />
                  </View>

                  {filteredBanks.length > 0 && (
                    <View style={{ gap: 8, marginTop: 10 }}>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity
                          activeOpacity={0.8}
                          onPress={() => handleOpenPrintSheet(filteredBanks)}
                          style={[styles.btnSm, { flex: 1, justifyContent: 'center', backgroundColor: '#ECFDF5' }]}
                        >
                          <Printer size={14} color="#047857" />
                          <Text style={[styles.btnSmText, { color: '#047857' }]} numberOfLines={1}>
                            Cetak Semua ({filteredBanks.length})
                          </Text>
                        </TouchableOpacity>
                        {canManagePaket && (
                          <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => {
                              const s = filteredBanks[0];
                              const m = parsePaketMeta(s.deskripsi);
                              setSetBulk(true);
                              setSetTarget(null);
                              setSetAcakSoal(s.acak_soal !== false);
                              setSetAcakOpsi(s.acak_opsi !== false);
                              setSetWajibDijawab(Boolean(s.wajib_dijawab));
                              setSetModeBerkelanjutan(Boolean(s.mode_berkelanjutan));
                              setSetKeyboardAman(m.keyboard_aman);
                              setSetSkemaKonversi(s.skema_konversi || 'tanpa_konversi');
                              setSetMinSoal(String(m.paket_policy.minSoal));
                              setSetMaxSoal(String(m.paket_policy.maxSoal));
                              setSetJenisSoal([...m.paket_policy.jenisSoal]);
                              setSetMinKataEsai(String(m.paket_policy.minEsaiWords || 5));
                              setSetOpen(true);
                            }}
                            style={[styles.btnSm, { flex: 1, justifyContent: 'center', backgroundColor: '#ECEEFF' }]}
                          >
                            <Settings size={14} color="#1E257F" />
                            <Text style={[styles.btnSmText, { color: '#1E257F' }]} numberOfLines={1}>
                              Atur Semua ({filteredBanks.length})
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      {canManagePaket && (
                        <TouchableOpacity
                          activeOpacity={0.8}
                          onPress={handleBulkDelete}
                          style={[styles.btnSm, { justifyContent: 'center', backgroundColor: '#FEF2F2' }]}
                        >
                          <Trash2 size={14} color="#B91C1C" />
                          <Text style={[styles.btnSmText, { color: '#B91C1C' }]} numberOfLines={1}>
                            Hapus Semua ({filteredBanks.length} Paket)
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              </View>
            }
            ListEmptyComponent={
              <View style={styles.emptyCard}>
                <Layers size={40} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Belum Ada Paket Soal</Text>
                <Text style={styles.emptySub}>
                  Tekan tombol Generate di kanan atas untuk membuat paket soal otomatis sesuai urutan mapel.
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const mInfo = mapelMap.get(Number(item.mapel_id)) || item.data_mapel;
              const pMeta = parsePaketMeta(item.deskripsi);
              const totalSoal = Number(item.total_soal || 0);
              const minS = pMeta.paket_policy.minSoal || 30;
              const maxS = pMeta.paket_policy.maxSoal || 40;
              const pct = Math.min(100, Math.round((totalSoal / Math.max(1, minS)) * 100));
              const isOver = maxS > 0 && totalSoal > maxS;
              const isDone = totalSoal >= minS && !isOver;
              return (
                <View style={styles.card}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
                    <Text style={styles.kodePill}>{item.kode_bank}</Text>
                    <Text style={styles.brandPill}>Kls {item.tingkat_kelas || '-'}</Text>
                    {mInfo?.urutan ? <Text style={styles.metaPill}>Urut #{mInfo.urutan}</Text> : null}
                  </View>
                  <Text style={styles.cardTitle}>{item.judul}</Text>
                  <Text style={styles.cardSub}>{mInfo?.nama_mapel || '-'}</Text>

                  {/* Progress Bar Butir Soal */}
                  <View style={{ marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>
                        Progres: {totalSoal} / {minS}{maxS > minS ? `–${maxS}` : ''} soal
                      </Text>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: isOver ? '#92400E' : isDone ? '#047857' : '#1E257F' }}>
                        {pct}%
                      </Text>
                    </View>
                    <View style={{ height: 7, backgroundColor: '#F1F3F5', borderRadius: 999, overflow: 'hidden' }}>
                      <View
                        style={{
                          height: '100%',
                          width: `${pct}%`,
                          backgroundColor: isOver ? '#D97706' : isDone ? '#059669' : '#1E257F',
                          borderRadius: 999,
                        }}
                      />
                    </View>
                  </View>

                  <View style={styles.cardActions}>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() =>
                        router.push({
                          pathname: '/ujian/soal',
                          params: {
                            bankId: String(item.id),
                            mapelId: String(item.mapel_id || ''),
                            tingkat: String(item.tingkat_kelas || ''),
                            jenisUjian: String(item.jenis_ujian || ''),
                          },
                        } as any)
                      }
                      style={[styles.btnSm, { backgroundColor: '#ECEEFF' }]}
                    >
                      <BookOpen size={14} color="#1E257F" />
                      <Text style={[styles.btnSmText, { color: '#1E257F' }]}>Butir</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => handleOpenPrintSheet([item])}
                      style={[styles.btnSm, { backgroundColor: '#ECFDF5' }]}
                    >
                      <Printer size={14} color="#047857" />
                      <Text style={[styles.btnSmText, { color: '#047857' }]}>Cetak</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => {
                        setSetBulk(false);
                        setSetTarget(item);
                        setSetAcakSoal(item.acak_soal !== false);
                        setSetAcakOpsi(item.acak_opsi !== false);
                        setSetWajibDijawab(Boolean(item.wajib_dijawab));
                        setSetModeBerkelanjutan(Boolean(item.mode_berkelanjutan));
                        setSetKeyboardAman(pMeta.keyboard_aman);
                        setSetSkemaKonversi(item.skema_konversi || 'tanpa_konversi');
                        setSetMinSoal(String(minS));
                        setSetMaxSoal(String(maxS));
                        setSetJenisSoal([...pMeta.paket_policy.jenisSoal]);
                        setSetMinKataEsai(String(pMeta.paket_policy.minEsaiWords || 5));
                        setSetOpen(true);
                      }}
                      style={[styles.btnSm, { backgroundColor: '#F1F3F5' }]}
                    >
                      <Settings size={14} color="#334155" />
                      <Text style={[styles.btnSmText, { color: '#334155' }]}>Pengaturan</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => {
                        setEditTarget(item);
                        setEditKode(item.kode_bank || '');
                        setEditJudul(item.judul || '');
                        setEditOpen(true);
                      }}
                      style={[styles.btnSm, { backgroundColor: '#EFF6FF' }]}
                    >
                      <Edit3 size={14} color="#1D4ED8" />
                      <Text style={[styles.btnSmText, { color: '#1D4ED8' }]}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => handleDelete(item)}
                      style={[styles.btnSm, { backgroundColor: '#FEF2F2' }]}
                    >
                      <Trash2 size={14} color="#B91C1C" />
                      <Text style={[styles.btnSmText, { color: '#B91C1C' }]}>Hapus</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            }}
          />
        )}
      </KeyboardAvoidingView>

      {/* Bottom Sheet Generate (Mandiri) */}
      <Modal visible={genOpen} transparent animationType="slide" onRequestClose={() => !saving && setGenOpen(false)}>
        <KeyboardAvoidingView
          style={styles.sheetBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Generate Paket Soal</Text>
              <TouchableOpacity disabled={saving} onPress={() => setGenOpen(false)} hitSlop={8}>
                <X size={20} color="#334155" />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 420 }}>
              <Text style={styles.inputLabel}>Tahun Pelajaran</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {daftarTahun.map((tp) => (
                  <TouchableOpacity
                    key={tp}
                    onPress={() => setGenTahun(tp)}
                    style={[styles.chip, genTahun === tp && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, genTahun === tp && styles.chipTextActive]}>{tp}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.inputLabel}>Semester</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                {(['Ganjil', 'Genap'] as const).map((sem) => (
                  <TouchableOpacity
                    key={sem}
                    onPress={() => setGenSemester(sem)}
                    style={[styles.chip, { flex: 1, alignItems: 'center', marginRight: 0 }, genSemester === sem && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, genSemester === sem && styles.chipTextActive]}>{sem}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.inputLabel}>Jenis Ujian</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {['PSTS', 'PSAS', 'PSAT', 'PSAJ', 'Tugas'].map((j) => (
                  <TouchableOpacity
                    key={j}
                    onPress={() => setGenJenis(j)}
                    style={[styles.chip, genJenis === j && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, genJenis === j && styles.chipTextActive]}>{j}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.inputLabel}>Tingkat Kelas ({orderedMapels.length} mapel bernomor urut)</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
                {TINGKAT_OPTIONS.map((tk) => {
                  const active = genTingkat.includes(tk);
                  return (
                    <TouchableOpacity
                      key={tk}
                      onPress={() =>
                        setGenTingkat((prev) => (prev.includes(tk) ? prev.filter((x) => x !== tk) : [...prev, tk]))
                      }
                      style={[styles.chip, { flex: 1, alignItems: 'center', marginRight: 0, paddingVertical: 10 }, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>Kelas {tk}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
            <TouchableOpacity onPress={handleGenerate} disabled={saving} style={styles.primaryBtn}>
              {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Generate Sekarang</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet Edit */}
      <Modal visible={editOpen} transparent animationType="slide" onRequestClose={() => !saving && setEditOpen(false)}>
        <KeyboardAvoidingView
          style={styles.sheetBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Edit Paket Soal</Text>
              <TouchableOpacity disabled={saving} onPress={() => setEditOpen(false)} hitSlop={8}>
                <X size={20} color="#334155" />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 300 }}>
              <Text style={styles.inputLabel}>Kode Paket</Text>
              <TextInput style={styles.input} value={editKode} onChangeText={setEditKode} editable={!saving} />
              <Text style={styles.inputLabel}>Judul Paket</Text>
              <TextInput style={styles.input} value={editJudul} onChangeText={setEditJudul} editable={!saving} />
            </ScrollView>
            <TouchableOpacity onPress={handleSaveEdit} disabled={saving} style={[styles.primaryBtn, { marginTop: 8 }]}>
              {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryBtnText}>Simpan Perubahan</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet Pengaturan (Tunggal & Massal) */}
      <Modal visible={setOpen} transparent animationType="slide" onRequestClose={() => !saving && setSetOpen(false)}>
        <KeyboardAvoidingView
          style={styles.sheetBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {setBulk ? `Pengaturan Semua (${filteredBanks.length} Paket)` : 'Pengaturan Paket Soal'}
              </Text>
              <TouchableOpacity disabled={saving} onPress={() => setSetOpen(false)} hitSlop={8}>
                <X size={20} color="#334155" />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 420 }}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Minimal Soal</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={setMinSoal}
                    onChangeText={setSetMinSoal}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Maksimal Soal</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={setMaxSoal}
                    onChangeText={setSetMaxSoal}
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>Jenis Soal yang Digunakan</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                {JENIS_SOAL_OPTIONS.map((opt) => {
                  const active = setJenisSoal.includes(opt.id);
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      onPress={() =>
                        setSetJenisSoal((prev) =>
                          prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id]
                        )
                      }
                      style={[styles.chip, { flex: 1, alignItems: 'center', marginRight: 0 }, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.inputLabel, { marginBottom: 2 }]}>Minimal Kata Esai (Ketat)</Text>
                  <Text style={{ fontSize: 11, color: '#64748B' }}>
                    Isian maks. {Math.max(1, (Number(setMinKataEsai) || 5) - 1)} kata • Esai min. {Math.max(2, Number(setMinKataEsai) || 5)} kata
                  </Text>
                </View>
                <TextInput
                  style={[styles.input, { width: 72, textAlign: 'center', marginBottom: 0 }]}
                  keyboardType="numeric"
                  value={setMinKataEsai}
                  onChangeText={setSetMinKataEsai}
                />
              </View>

              {[
                { label: 'Acak Urutan Soal', val: setAcakSoal, set: setSetAcakSoal },
                { label: 'Acak Urutan Opsi (A–D)', val: setAcakOpsi, set: setSetAcakOpsi },
                { label: 'Wajib Jawab Semua', val: setWajibDijawab, set: setSetWajibDijawab },
                { label: 'Mode Berkelanjutan (Linear)', val: setModeBerkelanjutan, set: setSetModeBerkelanjutan },
              ].map((item) => (
                <View key={item.label} style={styles.switchRow}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#1A1818' }}>{item.label}</Text>
                  <Switch value={item.val} onValueChange={item.set} trackColor={{ false: '#CBD5E1', true: '#1E257F' }} />
                </View>
              ))}

              <Text style={[styles.inputLabel, { marginTop: 10 }]}>Skema Konversi Nilai</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                {[
                  { id: 'tanpa_konversi', label: 'Murni' },
                  { id: 'kompres_kkm', label: 'Kompres' },
                  { id: 'katrol_kkm', label: 'Katrol' },
                ].map((opt) => (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => setSetSkemaKonversi(opt.id)}
                    style={[styles.chip, { flex: 1, alignItems: 'center', marginRight: 0 }, setSkemaKonversi === opt.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, setSkemaKonversi === opt.id && styles.chipTextActive]}>{opt.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
            <TouchableOpacity onPress={handleSavePengaturan} disabled={saving} style={[styles.primaryBtn, { marginTop: 12 }]}>
              {saving ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {setBulk ? `Terapkan ke ${filteredBanks.length} Paket` : 'Simpan Pengaturan'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet Opsi Cetak PDF A4 */}
      <Modal
        visible={printOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !printingPdf && setPrintOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.sheetBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {printTargets.length > 1
                  ? `Cetak Semua (${printTargets.length} Paket)`
                  : `Cetak: ${printTargets[0]?.kode_bank || 'Paket Soal'}`}
              </Text>
              <TouchableOpacity
                disabled={printingPdf}
                onPress={() => setPrintOpen(false)}
                hitSlop={8}
              >
                <X size={20} color="#334155" />
              </TouchableOpacity>
            </View>

            <Text style={{ fontSize: 12.5, color: '#475569', lineHeight: 18, marginBottom: 14 }}>
              Akan mencetak <Text style={{ fontWeight: '800', color: '#1A1818' }}>{printTargets.length} kotak data paket soal</Text> (format A4 <Text style={{ fontWeight: '700' }}>Dokumen Rahasia</Text> berisi kode paket, mapel, kelas, semester, tahun pelajaran, &amp; komposisi jumlah soal).{'\n\n'}
              Untuk mencetak naskah butir soal dan kunci jawaban, buka halaman <Text style={{ fontWeight: '700', color: '#1E257F' }}>Butir Soal</Text>.
            </Text>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                disabled={printingPdf}
                onPress={() => handleExecutePrintPdf('share')}
                style={[
                  styles.primaryBtn,
                  {
                    flex: 1,
                    flexDirection: 'row',
                    gap: 6,
                    backgroundColor: '#ECEEFF',
                  },
                ]}
              >
                {printingPdf ? (
                  <ActivityIndicator color="#1E257F" />
                ) : (
                  <>
                    <Share2 size={15} color="#1E257F" />
                    <Text style={[styles.primaryBtnText, { color: '#1E257F' }]}>Bagikan PDF</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                disabled={printingPdf}
                onPress={() => handleExecutePrintPdf('print')}
                style={[styles.primaryBtn, { flex: 1, flexDirection: 'row', gap: 6 }]}
              >
                {printingPdf ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <>
                    <Printer size={15} color="#FFF" />
                    <Text style={styles.primaryBtnText}>Cetak / PDF</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#FFF', fontSize: 18, fontWeight: '700' },
  headerSub: { color: '#E0E7FF', fontSize: 12, marginTop: 2 },
  headerActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 12,
  },
  headerActionText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  skeletonCard: {
    backgroundColor: '#E2E8F0',
    borderRadius: 16,
  },
  kpiGrid: {
    gap: 10,
    marginBottom: 12,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  kpiLabel: { fontSize: 10, fontWeight: '700', color: '#6C757D', letterSpacing: 0.4 },
  kpiVal: { fontSize: 22, fontWeight: '800', color: '#1A1818', marginTop: 4 },
  filterCard: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 10,
  },
  filterCol: {
    flex: 1,
  },
  filterLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6C757D',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  pickerBox: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
    justifyContent: 'center',
    height: 44,
  },
  picker: {
    color: '#1A1818',
    height: 50,
    width: '100%',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F1F3F5',
    marginRight: 6,
  },
  chipActive: { backgroundColor: '#1E257F' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFF' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 42,
  },
  searchInput: { flex: 1, fontSize: 13, color: '#1A1818', padding: 0 },
  emptyCard: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1A1818', marginTop: 10 },
  emptySub: { fontSize: 12, color: '#6C757D', textAlign: 'center', marginTop: 4 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 10,
  },
  kodePill: {
    backgroundColor: '#1E257F',
    color: '#FFF',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  brandPill: {
    backgroundColor: '#ECEEFF',
    color: '#1E257F',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  metaPill: {
    backgroundColor: '#F1F3F5',
    color: '#334155',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#1A1818' },
  cardSub: { fontSize: 12, color: '#6C757D', marginTop: 2, marginBottom: 12 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btnSm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 10,
  },
  btnSmText: { fontSize: 12, fontWeight: '700' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 16,
    maxHeight: '90%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: '#1E257F' },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#1A1818',
    backgroundColor: '#F8F9FA',
    marginBottom: 12,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  primaryBtn: {
    backgroundColor: '#1E257F',
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFF', fontSize: 13, fontWeight: '700' },
});
