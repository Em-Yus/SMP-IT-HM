import React, { useState, useEffect, useMemo } from 'react';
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
  Platform,
  Modal,
  Image
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Picker } from '@react-native-picker/picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  ChevronLeft,
  ChevronDown,
  Filter,
  BookOpenCheck,
  Search,
  Download,
  Award,
  TrendingUp,
  Users,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Sparkles,
  RefreshCw,
  X,
  Save,
  Check,
  AlertCircle,
  SlidersHorizontal
} from 'lucide-react-native';
import { supabase } from '../../../services/supabaseClient';
import {
  calculateCbtFinalScore,
  resolveCbtSkemaKonversi,
  DEFAULT_CBT_KKM,
  fetchMapelKkm,
  getCbtKompresFloor,
  getSkemaKonversiLabel,
} from '../../services/cbt/scoringService';
import {
  evaluateShortAnswer,
  evaluateAnswersBatchWithAI,
  BatchGradingInputItem,
} from '../../services/cbt/aiGradingService';
import { autoFinalizeExpiredCbtSessions } from '../../services/cbt/cbtAutoFinalizeService';
import {
  extractRemedialBaseScore,
  countAnsweredQuestions,
  computeMinRegularPassingScoreFromRows,
  fetchMinRegularPassingScore,
  fetchRegularPassingContextForJadwals,
  applyRemedialSusulanScoreRule,
} from '../../utils/cbtRemedialSusulanHelper';
import CbtMobileMathText from '../../components/CbtMobileMathText';
import {
  groupAndNormalizeSoalList,
  countPlainWords,
  normalizeJenisSoal,
} from '../../utils/cbtSoalGroupingHelper';

const parseOpsiJawaban = (rawOpsi: any): Array<{ id: string; text: string; gambar_url?: string }> => {
  if (!rawOpsi) return [];
  let parsed = rawOpsi;
  if (typeof rawOpsi === 'string') {
    try {
      parsed = JSON.parse(rawOpsi);
    } catch (_e) {
      return [];
    }
  }
  if (Array.isArray(parsed)) {
    return parsed.map((item: any, idx: number) => ({
      id: String(item?.id || ['A', 'B', 'C', 'D'][idx] || idx + 1).toUpperCase(),
      text: item?.text ?? item?.teks ?? '',
      gambar_url: item?.gambar_url || undefined,
    }));
  }
  if (parsed && typeof parsed === 'object') {
    return Object.entries(parsed).map(([k, v]: [string, any]) => ({
      id: String(k).toUpperCase(),
      text: typeof v === 'object' ? (v?.text ?? v?.teks ?? '') : String(v ?? ''),
      gambar_url: typeof v === 'object' ? (v?.gambar_url || undefined) : undefined,
    }));
  }
  return [];
};

const ROMAN_TINGKAT_MAP: Record<string, string> = { VII: '7', VIII: '8', IX: '9' };
const TINGKAT_ROMAN_LABEL: Record<string, string> = { '7': 'VII', '8': 'VIII', '9': 'IX' };

function resolveTingkatAngkatan(kelasObj: any, kelasNama?: string): string {
  const rawTingkat = String(kelasObj?.tingkat ?? '').trim().toUpperCase();
  if (rawTingkat) {
    if (ROMAN_TINGKAT_MAP[rawTingkat]) return ROMAN_TINGKAT_MAP[rawTingkat];
    const m = rawTingkat.match(/([789])/);
    if (m) return m[1];
    return rawTingkat;
  }
  const nama = String(kelasNama || '').trim().toUpperCase();
  const romanMatch = nama.match(/^(VIII|VII|IX)\b/);
  if (romanMatch) return ROMAN_TINGKAT_MAP[romanMatch[1]];
  const numMatch = nama.match(/\b([789])\b/) || nama.match(/^([789])/);
  if (numMatch) return numMatch[1];
  return '';
}

function assignCompetitionRanks(items: any[], fieldName: 'peringkat_rombel' | 'peringkat_angkatan') {
  const finished = items
    .filter((x) => x.status === 'selesai')
    .sort((a, b) => {
      const diff = Math.round((b.nilai_akhir || 0) * 100) - Math.round((a.nilai_akhir || 0) * 100);
      if (diff !== 0) return diff;
      return String(a.nama || '').localeCompare(String(b.nama || ''));
    });

  let prevScoreKey: number | null = null;
  let currentRank = 0;
  finished.forEach((item, idx) => {
    const scoreKey = Math.round((item.nilai_akhir || 0) * 100);
    if (scoreKey !== prevScoreKey) {
      currentRank = idx + 1;
      prevScoreKey = scoreKey;
    }
    item[fieldName] = currentRank;
  });
}

export default function UjianNilai() {
  const insets = useSafeAreaInsets();
  const { jadwalId, kelasId } = useLocalSearchParams<{ jadwalId?: string; kelasId?: string }>();

  const [jadwalList, setJadwalList] = useState<any[]>([]);
  const [selectedJadwalId, setSelectedJadwalId] = useState<string>(jadwalId || '');
  const [selectedJadwal, setSelectedJadwal] = useState<any>(null);

  const [nilaiList, setNilaiList] = useState<any[]>([]);
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [selectedKelasFilter, setSelectedKelasFilter] = useState<string>(kelasId ? String(kelasId) : 'all');
  const [isKelasPickerOpen, setIsKelasPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  // State Modal Tinjau & Koreksi AI Guru
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<any>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [soalList, setSoalList] = useState<any[]>([]);
  const [studentAnswers, setStudentAnswers] = useState<any[]>([]);
  const [reviewFilterTab, setReviewFilterTab] = useState<'all' | 'pg' | 'isian' | 'esai' | 'wrong'>('all');
  const [tempScores, setTempScores] = useState<Record<number, string>>({});
  const [savingScores, setSavingScores] = useState(false);
  const [isAiRegradingStudent, setIsAiRegradingStudent] = useState(false);
  const [isBulkAiRegrading, setIsBulkAiRegrading] = useState(false);
  const [bulkAiProgressText, setBulkAiProgressText] = useState('');
  const [bankSkemaById, setBankSkemaById] = useState<Record<number, any>>({});
  const [mapelKkm, setMapelKkm] = useState<number>(DEFAULT_CBT_KKM);
  const [isRecalculatingScores, setIsRecalculatingScores] = useState(false);
  const [recalculatingStudentId, setRecalculatingStudentId] = useState<any>(null);
  const [isSkemaModalOpen, setIsSkemaModalOpen] = useState(false);
  const [skemaModalMode, setSkemaModalMode] = useState<'recalc' | 'ai' | 'single'>('recalc');
  const [singleRecalcTarget, setSingleRecalcTarget] = useState<any>(null);
  const [selectedRecalcScheme, setSelectedRecalcScheme] = useState<'bank' | 'asli' | 'kompres' | 'kkm'>('bank');

  useEffect(() => {
    fetchJadwalList();
  }, []);

  useEffect(() => {
    if (selectedJadwalId) {
      fetchNilaiData(selectedJadwalId);
    }
  }, [selectedJadwalId]);

  const fetchJadwalList = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('cbt_jadwal_ujian')
        .select('*, data_mapel(nama_mapel), data_kelas(nama_kelas), cbt_bank_soal(id, skema_konversi)')
        .order('tanggal_ujian', { ascending: false });

      if (error) throw error;
      setJadwalList(data || []);

      const chosen = selectedJadwalId || (data && data[0]?.id) || '';
      setSelectedJadwalId(chosen);
      if (data) {
        setSelectedJadwal(data.find(j => j.id === chosen) || null);
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal memuat jadwal ujian.');
    } finally {
      setLoading(false);
    }
  };

  const fetchNilaiData = async (jId: string) => {
    try {
      const [{ data: currentJadwal }, { data: allKelasData }] = await Promise.all([
        supabase
          .from('cbt_jadwal_ujian')
          .select('*, data_mapel(nama_mapel), data_kelas(nama_kelas), cbt_bank_soal(id, skema_konversi)')
          .eq('id', jId)
          .single(),
        supabase.from('data_kelas').select('id, nama_kelas, tingkat').order('nama_kelas'),
      ]);
      setSelectedJadwal(currentJadwal);
      const allKelas = allKelasData || [];
      setKelasList(allKelas);

      const nextBankMap: Record<number, any> = {};
      if (currentJadwal?.cbt_bank_soal?.id) {
        nextBankMap[Number(currentJadwal.cbt_bank_soal.id)] = currentJadwal.cbt_bank_soal;
      }
      if (currentJadwal?.mapel_id) {
        const [{ data: mapelBanks }, fetchedKkm] = await Promise.all([
          supabase
            .from('cbt_bank_soal')
            .select('id, tingkat_kelas, skema_konversi')
            .eq('mapel_id', currentJadwal.mapel_id)
            .order('id', { ascending: false }),
          fetchMapelKkm(supabase, currentJadwal.mapel_id, DEFAULT_CBT_KKM),
        ]);
        (mapelBanks || []).forEach((b: any) => {
          if (b?.id) nextBankMap[Number(b.id)] = b;
        });
        setMapelKkm(fetchedKkm);
      } else {
        setMapelKkm(DEFAULT_CBT_KKM);
      }
      setBankSkemaById(nextBankMap);

      // Ambil seluruh siswa aktif pada kelas target jadwal (atau semua kelas peserta bila jadwal lintas kelas)
      const targetKelas = currentJadwal?.data_kelas?.nama_kelas || null;
      let siswaQuery = supabase
        .from('data_siswa')
        .select('id, nama, nipd, nisn, kelas, status_keaktifan')
        .eq('status_keaktifan', 'Aktif')
        .neq('kelas', 'Calon Siswa')
        .order('nama', { ascending: true });
      if (targetKelas) {
        siswaQuery = siswaQuery.eq('kelas', targetKelas);
      }
      const { data: allSiswa } = await siswaQuery;

      // Selesaikan otomatis sesi pada jadwal ini yang sudah melewati batas waktu
      await autoFinalizeExpiredCbtSessions(supabase, { jadwalId: jId });

      // Ambil sesi nilai siswa beserta data siswa
      const { data: sesiData, error: sesiErr } = await supabase
        .from('cbt_sesi_siswa')
        .select(`
          *,
          data_siswa(id, nama, nipd, nisn, kelas, status_keaktifan)
        `)
        .eq('jadwal_id', jId);

      if (sesiErr) throw sesiErr;

      const sesiMap: Record<string, any> = {};
      sesiData?.forEach(s => {
        sesiMap[s.siswa_id] = s;
      });

      // Kumpulkan siswa: gabungkan siswa aktif dari kelas target dan siswa aktif yang sudah ada sesi ujiannya
      const studentMap = new Map();
      (allSiswa || []).forEach(sw => {
        studentMap.set(Number(sw.id), sw);
      });

      (sesiData || []).forEach(s => {
        if (s.data_siswa && (s.data_siswa.status_keaktifan || '').trim().toLowerCase() === 'aktif' && s.data_siswa.kelas !== 'Calon Siswa') {
          const matchKelas = targetKelas
            ? (s.data_siswa.kelas || '').trim().toLowerCase() === targetKelas.trim().toLowerCase()
            : true;
          if (matchKelas && !studentMap.has(Number(s.siswa_id))) {
            studentMap.set(Number(s.siswa_id), s.data_siswa);
          }
        }
      });

      const combined = Array.from(studentMap.values()).map(sw => {
        const s = sesiMap[sw.id];
        const kObj = allKelas.find(
          (k: any) => (k.nama_kelas || '').trim().toLowerCase() === (sw.kelas || '').trim().toLowerCase()
        );
        const kId = kObj?.id ? String(kObj.id) : String(sw.kelas || 'all');
        const kNama = sw.kelas || kObj?.nama_kelas || 'Kelas';
        const tingkat = resolveTingkatAngkatan(kObj, kNama);
        return {
          id: s?.id,
          siswa_id: sw.id,
          nama: sw.nama,
          nipd: sw.nipd,
          nisn: sw.nisn,
          kelas: kNama,
          kelas_id: kId,
          tingkat,
          status: s?.status || 'belum_mulai',
          is_remedial: Boolean(s?.is_remedial),
          is_susulan: Boolean(s?.is_susulan),
          catatan_pengawas: s?.catatan_pengawas || null,
          skor_pg: s?.skor_pg !== null && s?.skor_pg !== undefined ? parseFloat(s.skor_pg) : null,
          skor_isian: s?.skor_isian !== null && s?.skor_isian !== undefined ? parseFloat(s.skor_isian) : null,
          skor_esai: s?.skor_esai !== null && s?.skor_esai !== undefined ? parseFloat(s.skor_esai) : null,
          nilai_akhir: s?.nilai_akhir !== null && s?.nilai_akhir !== undefined ? parseFloat(s.nilai_akhir) : null,
          waktu_selesai: s?.waktu_selesai || null,
          peringkat_rombel: null as number | null,
          peringkat_angkatan: null as number | null,
          has_multi_rombel_angkatan: false,
        };
      });

      // Hitung jumlah rombel unik per angkatan (tingkat)
      const rombelSetByTingkat = new Map<string, Set<string>>();
      combined.forEach((item) => {
        if (!item.tingkat) return;
        const rombelKey = String(item.kelas_id || item.kelas || '').trim().toLowerCase();
        if (!rombelKey) return;
        if (!rombelSetByTingkat.has(item.tingkat)) rombelSetByTingkat.set(item.tingkat, new Set());
        rombelSetByTingkat.get(item.tingkat)!.add(rombelKey);
      });

      // 1) Peringkat Rombel (per rombel, competition ranking #1, #1, #3; hanya siswa selesai)
      const byRombel = new Map<string, any[]>();
      combined.forEach((item) => {
        const rombelKey = String(item.kelas_id || item.kelas || 'default').trim().toLowerCase();
        if (!byRombel.has(rombelKey)) byRombel.set(rombelKey, []);
        byRombel.get(rombelKey)!.push(item);
      });
      byRombel.forEach((group) => assignCompetitionRanks(group, 'peringkat_rombel'));

      // 2) Peringkat Angkatan (per tingkat, khusus angkatan > 1 rombel; hanya siswa selesai)
      const byTingkat = new Map<string, any[]>();
      combined.forEach((item) => {
        if (!item.tingkat) return;
        const isMulti = (rombelSetByTingkat.get(item.tingkat)?.size || 0) > 1;
        item.has_multi_rombel_angkatan = isMulti;
        if (!isMulti) return;
        if (!byTingkat.has(item.tingkat)) byTingkat.set(item.tingkat, []);
        byTingkat.get(item.tingkat)!.push(item);
      });
      byTingkat.forEach((group) => assignCompetitionRanks(group, 'peringkat_angkatan'));

      combined.sort((a, b) => {
        const aDone = a.status === 'selesai' ? 1 : 0;
        const bDone = b.status === 'selesai' ? 1 : 0;
        if (bDone !== aDone) return bDone - aDone;
        const diff = (b.nilai_akhir || 0) - (a.nilai_akhir || 0);
        if (diff !== 0) return diff;
        return String(a.nama || '').localeCompare(String(b.nama || ''));
      });

      setNilaiList(combined);
    } catch (e: any) {
      console.error('Error fetchNilaiData:', e);
    } finally {
      setRefreshing(false);
    }
  };

  const openReviewModal = async (item: any) => {
    try {
      setSelectedStudent(item);
      setReviewFilterTab('all');
      setIsReviewModalOpen(true);
      setReviewLoading(true);

      // 1. Ambil seluruh jawaban siswa segar dari cbt_jawaban_siswa untuk sesi ini terlebih dahulu
      let fetchedAnswers: any[] = [];
      if (item.id && !String(item.id).startsWith('draft_')) {
        const { data: aData } = await supabase
          .from('cbt_jawaban_siswa')
          .select('*')
          .eq('sesi_id', item.id);
        fetchedAnswers = aData || [];
      }
      setStudentAnswers(fetchedAnswers);

      // 2. Muat butir soal AKTUAL yang dikerjakan oleh siswa ini (prioritas dari soal_id di cbt_jawaban_siswa)
      let fetchedSoals: any[] = [];
      const answeredSoalIds = Array.from(
        new Set(
          fetchedAnswers
            .map((a: any) => Number(a.soal_id))
            .filter((id) => !Number.isNaN(id) && id > 0)
        )
      );

      if (answeredSoalIds.length > 0) {
        const { data: answeredSoalRows } = await supabase
          .from('cbt_soal')
          .select('*')
          .in('id', answeredSoalIds);

        const bankIds = Array.from(
          new Set((answeredSoalRows || []).map((r: any) => Number(r.bank_soal_id)).filter(Boolean))
        );

        if (bankIds.length > 0) {
          const { data: fullBankSoals } = await supabase
            .from('cbt_soal')
            .select('*')
            .in('bank_soal_id', bankIds)
            .order('nomor_urut', { ascending: true })
            .order('id', { ascending: true });

          const byId = new Map<number, any>();
          (fullBankSoals || []).forEach((s: any) => byId.set(Number(s.id), s));
          (answeredSoalRows || []).forEach((s: any) => {
            if (!byId.has(Number(s.id))) byId.set(Number(s.id), s);
          });
          fetchedSoals = Array.from(byId.values());
        } else {
          fetchedSoals = answeredSoalRows || [];
        }
      }

      // Fallback bila siswa belum punya baris jawaban: cocokkan bank soal berdasarkan tingkat kelas siswa
      if (fetchedSoals.length === 0) {
        const kelasStr = String(item.kelas || '');
        const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
        const tingkatMap: Record<string, string> = { VII: '7', VIII: '8', IX: '9' };
        const tingkatSiswa = tingkatMatch
          ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
          : '';

        let targetBankId = null;
        if (selectedJadwal?.mapel_id && tingkatSiswa) {
          const { data: gradeBank } = await supabase
            .from('cbt_bank_soal')
            .select('id')
            .eq('mapel_id', selectedJadwal.mapel_id)
            .or(`tingkat_kelas.eq.${tingkatSiswa},tingkat_kelas.eq.Semua`)
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (gradeBank?.id) targetBankId = gradeBank.id;
        }
        if (!targetBankId) targetBankId = selectedJadwal?.bank_soal_id || null;
        if (!targetBankId && selectedJadwal?.mapel_id) {
          const { data: qBank } = await supabase
            .from('cbt_bank_soal')
            .select('id')
            .eq('mapel_id', selectedJadwal.mapel_id)
            .order('id', { ascending: false })
            .limit(1);
          if (qBank && qBank.length > 0) {
            targetBankId = qBank[0].id;
          }
        }
        if (targetBankId) {
          const { data: qSoal } = await supabase
            .from('cbt_soal')
            .select('*')
            .eq('bank_soal_id', targetBankId)
            .order('nomor_urut', { ascending: true })
            .order('id', { ascending: true });
          fetchedSoals = qSoal || [];
        }
      }

      const { orderedList: groupedSoals } = groupAndNormalizeSoalList(fetchedSoals);
      setSoalList(groupedSoals);

      const initScores: Record<number, string> = {};
      groupedSoals.forEach((s: any) => {
        const a = fetchedAnswers.find((ans: any) => Number(ans.soal_id) === Number(s.id));
        const scoreVal = a?.skor_final_guru !== null && a?.skor_final_guru !== undefined
          ? parseFloat(a.skor_final_guru)
          : a?.skor_ai !== null && a?.skor_ai !== undefined
          ? parseFloat(a.skor_ai)
          : 0;
        initScores[s.id] = String(scoreVal);
      });
      setTempScores(initScores);
    } catch (e: any) {
      console.error('Error openReviewModal:', e);
      Alert.alert('Gagal Memuat Soal', e.message || 'Terjadi kesalahan sistem.');
    } finally {
      setReviewLoading(false);
    }
  };

  const handleSaveGuruReview = async () => {
    if (!selectedStudent) return;
    try {
      setSavingScores(true);
      let totalSkorPg = 0;
      let maxBobotPg = 0;
      let countPg = 0;

      let totalSkorIsian = 0;
      let maxBobotIsian = 0;
      let countIsian = 0;

      let totalSkorEsai = 0;
      let maxBobotEsai = 0;
      let countEsai = 0;

      for (const soal of soalList) {
        const jenis = normalizeJenisSoal(soal.jenis_soal);
        const bobot = parseFloat(soal.bobot_nilai || 1);
        const newScore = parseFloat(tempScores[soal.id] || '0') || 0;

        if (jenis === 'pg') {
          countPg++;
          maxBobotPg += bobot;
          totalSkorPg += newScore;
        } else if (jenis === 'isian') {
          countIsian++;
          maxBobotIsian += bobot;
          totalSkorIsian += newScore;
        } else {
          countEsai++;
          maxBobotEsai += bobot;
          totalSkorEsai += newScore;
        }

        const ans = studentAnswers.find((a: any) => Number(a.soal_id) === Number(soal.id));
        const isCorrectOverride = newScore >= bobot * 0.6;
        if (ans) {
          await supabase
            .from('cbt_jawaban_siswa')
            .update({
              skor_final_guru: newScore,
              is_benar: jenis === 'pg' ? ans.is_benar : isCorrectOverride,
              status_koreksi: 'manual_guru',
              updated_at: new Date().toISOString()
            })
            .eq('id', ans.id);
        } else if (selectedStudent.id && !String(selectedStudent.id).startsWith('draft_')) {
          await supabase
            .from('cbt_jawaban_siswa')
            .insert({
              sesi_id: selectedStudent.id,
              soal_id: soal.id,
              jawaban_siswa: '',
              is_benar: isCorrectOverride,
              skor_final_guru: newScore,
              status_koreksi: 'manual_guru',
              updated_at: new Date().toISOString()
            });
        }
      }

      const bankIdFromSoals = Number(soalList?.[0]?.bank_soal_id || 0);
      const kelasStr = String(selectedStudent?.kelas || '');
      const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
      const tingkatMap: Record<string, string> = { VII: '7', VIII: '8', IX: '9' };
      const tingkatSiswa = tingkatMatch
        ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
        : '';
      const matchedBankObj =
        (bankIdFromSoals ? bankSkemaById[bankIdFromSoals] : null) ||
        Object.values(bankSkemaById).find((b: any) => String(b.tingkat_kelas || '') === tingkatSiswa) ||
        Object.values(bankSkemaById).find((b: any) => String(b.tingkat_kelas || '') === 'Semua') ||
        null;
      const skema = resolveCbtSkemaKonversi({
        bankSkema: matchedBankObj?.skema_konversi,
        jadwalBankSkema: selectedJadwal?.cbt_bank_soal?.skema_konversi,
        jadwalSkema: selectedJadwal?.skema_konversi,
      });
      const activeKkm = await fetchMapelKkm(supabase, selectedJadwal?.mapel_id, mapelKkm);
      setMapelKkm(activeKkm);
      const scoreResult = calculateCbtFinalScore({
        skorPg: totalSkorPg,
        maxBobotPg: maxBobotPg,
        countPg: countPg,

        skorIsian: totalSkorIsian,
        maxBobotIsian: maxBobotIsian,
        countIsian: countIsian,

        skorEsai: totalSkorEsai,
        maxBobotEsai: maxBobotEsai,
        countEsai: countEsai,

        skemaKonversi: skema,
        kkm: activeKkm,
      });

      const isRemedialManual = Boolean(selectedStudent?.is_remedial);
      const isSusulanManual = Boolean(selectedStudent?.is_susulan);
      let final100 = scoreResult.finalScore;
      if (isRemedialManual || isSusulanManual) {
        let minPassInfo = computeMinRegularPassingScoreFromRows({
          sesiRows: nilaiList,
          targetKelas: String(selectedStudent?.kelas || ''),
          targetTingkat: String(selectedStudent?.tingkat || tingkatSiswa || ''),
          kkm: activeKkm,
        });
        if (minPassInfo.scope === 'none') {
          minPassInfo = await fetchMinRegularPassingScore(supabase, {
            jadwalId: selectedJadwal?.id || selectedJadwalId,
            siswaId: selectedStudent?.siswa_id,
            siswaKelas: String(selectedStudent?.kelas || ''),
            kkm: activeKkm,
          });
        }
        final100 = applyRemedialSusulanScoreRule({
          rawAverage: scoreResult.rawAverage,
          fallbackScore: scoreResult.finalScore,
          answeredCount: countAnsweredQuestions(studentAnswers),
          kkm: activeKkm,
          minPassingScore: minPassInfo.minPassingScore,
          minPassingScope: minPassInfo.scope,
          isRemedial: isRemedialManual,
          isSusulan: isSusulanManual,
          baseScore: extractRemedialBaseScore(selectedStudent?.catatan_pengawas),
        }).finalScore;
      }

      if (selectedStudent.id && !String(selectedStudent.id).startsWith('draft_')) {
        await supabase
          .from('cbt_sesi_siswa')
          .update({
            skor_pg: totalSkorPg,
            skor_isian: totalSkorIsian,
            skor_esai: totalSkorEsai,
            nilai_akhir: final100,
          })
          .eq('id', selectedStudent.id);
      }

      Alert.alert('Berhasil', `Koreksi tersimpan! Nilai akhir diperbarui menjadi ${final100}.`);
      setIsReviewModalOpen(false);
      fetchNilaiData(selectedJadwalId);
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setSavingScores(false);
    }
  };

  // Koreksi Ulang AI Semantik untuk 1 siswa (Jawaban Singkat & Esai) di dalam Modal Tinjau AI
  const handleRegradeStudentWithAI = async () => {
    if (!selectedStudent || isAiRegradingStudent) return;
    if (!selectedStudent.id || String(selectedStudent.id).startsWith('draft_')) {
      Alert.alert('Belum Ada Sesi', 'Siswa ini belum memulai ujian sehingga belum ada jawaban untuk dikoreksi AI.');
      return;
    }

    const targetSoals = soalList.filter((s: any) => {
      const jenis = normalizeJenisSoal(s.jenis_soal);
      return jenis === 'isian' || jenis === 'esai';
    });

    if (targetSoals.length === 0) {
      Alert.alert('Info', 'Paket ujian siswa ini tidak memiliki soal Jawaban Singkat maupun Esai.');
      return;
    }

    setIsAiRegradingStudent(true);
    try {
      const ansBySoalId = new Map<number, any>();
      studentAnswers.forEach((a: any) => ansBySoalId.set(Number(a.soal_id), a));

      const aiItems: BatchGradingInputItem[] = targetSoals.map((soal: any) => {
        const jenis = normalizeJenisSoal(soal.jenis_soal);
        const ans = ansBySoalId.get(Number(soal.id));
        return {
          itemId: String(soal.id),
          soalId: soal.id,
          jenisSoal: jenis === 'isian' ? 'isian' : 'esai',
          questionText: soal.pertanyaan || '',
          keyAnswer: soal.kunci_jawaban || '',
          rubricText: soal.rubrik_esai || '',
          studentAnswer: ans?.jawaban_siswa || '',
          maxScore: parseFloat(soal.bobot_nilai || 1),
        };
      });

      const batchRes = await evaluateAnswersBatchWithAI(aiItems, {
        timeoutMs: 30000,
        requireAI: true,
        subjectName: selectedJadwal?.data_mapel?.nama_mapel || selectedJadwal?.nama_ujian || '',
      });

      if (!batchRes.usedAI && batchRes.exactCount < aiItems.length && batchRes.errorMessage) {
        Alert.alert('Koreksi AI Belum Tersedia', batchRes.errorMessage);
        return;
      }

      const nowIso = new Date().toISOString();
      const upsertRows: any[] = [];
      const updatedAnswersMap = new Map<number, any>(ansBySoalId);
      const nextTempScores: Record<number, string> = { ...tempScores };

      let totalSkorPg = 0;
      let maxBobotPg = 0;
      let countPg = 0;
      let totalSkorIsian = 0;
      let maxBobotIsian = 0;
      let countIsian = 0;
      let totalSkorEsai = 0;
      let maxBobotEsai = 0;
      let countEsai = 0;

      for (const soal of soalList) {
        const jenis = normalizeJenisSoal(soal.jenis_soal);
        const bobot = parseFloat(soal.bobot_nilai || 1);
        const existingAns = updatedAnswersMap.get(Number(soal.id));

        if (jenis === 'pg') {
          countPg++;
          maxBobotPg += bobot;
          const pgScore =
            parseFloat(
              nextTempScores[soal.id] !== undefined
                ? nextTempScores[soal.id]
                : String(existingAns?.skor_final_guru ?? existingAns?.skor_ai ?? 0)
            ) || 0;
          totalSkorPg += pgScore;
        } else {
          const aiRes = batchRes.resultsMap.get(String(soal.id));
          const finalScore = aiRes ? aiRes.score : parseFloat(nextTempScores[soal.id] || '0') || 0;
          const finalCorrect = aiRes ? aiRes.isCorrect : finalScore >= bobot * 0.6;
          const finalFeedback = aiRes ? aiRes.feedback : existingAns?.feedback_ai || null;

          if (jenis === 'isian') {
            countIsian++;
            maxBobotIsian += bobot;
            totalSkorIsian += finalScore;
          } else {
            countEsai++;
            maxBobotEsai += bobot;
            totalSkorEsai += finalScore;
          }

          nextTempScores[soal.id] = String(finalScore);
          const rowPayload = {
            sesi_id: selectedStudent.id,
            soal_id: soal.id,
            jawaban_siswa: existingAns?.jawaban_siswa || '',
            is_benar: finalCorrect,
            skor_ai: finalScore,
            feedback_ai: finalFeedback,
            skor_final_guru: finalScore,
            status_koreksi: 'otomatis_ai',
            updated_at: nowIso,
          };
          upsertRows.push(rowPayload);
          updatedAnswersMap.set(Number(soal.id), {
            ...(existingAns || {}),
            ...rowPayload,
          });
        }
      }

      if (upsertRows.length > 0) {
        const { error: upErr } = await supabase
          .from('cbt_jawaban_siswa')
          .upsert(upsertRows, { onConflict: 'sesi_id,soal_id' });
        if (upErr) throw upErr;
      }

      const bankIdFromSoals = Number(soalList?.[0]?.bank_soal_id || 0);
      const kelasStr = String(selectedStudent?.kelas || '');
      const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
      const tingkatMap: Record<string, string> = { VII: '7', VIII: '8', IX: '9' };
      const tingkatSiswa = tingkatMatch
        ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
        : '';
      const matchedBankObj =
        (bankIdFromSoals ? bankSkemaById[bankIdFromSoals] : null) ||
        Object.values(bankSkemaById).find((b: any) => String(b.tingkat_kelas || '') === tingkatSiswa) ||
        Object.values(bankSkemaById).find((b: any) => String(b.tingkat_kelas || '') === 'Semua') ||
        null;
      const skema = resolveCbtSkemaKonversi({
        bankSkema: matchedBankObj?.skema_konversi,
        jadwalBankSkema: selectedJadwal?.cbt_bank_soal?.skema_konversi,
        jadwalSkema: selectedJadwal?.skema_konversi,
      });
      const activeKkm = await fetchMapelKkm(supabase, selectedJadwal?.mapel_id, mapelKkm);
      setMapelKkm(activeKkm);
      const scoreResult = calculateCbtFinalScore({
        skorPg: totalSkorPg,
        maxBobotPg: maxBobotPg,
        countPg: countPg,
        skorIsian: totalSkorIsian,
        maxBobotIsian: maxBobotIsian,
        countIsian: countIsian,
        skorEsai: totalSkorEsai,
        maxBobotEsai: maxBobotEsai,
        countEsai: countEsai,
        skemaKonversi: skema,
        kkm: activeKkm,
      });

      const isRemedialAiSingle = Boolean(selectedStudent?.is_remedial);
      const isSusulanAiSingle = Boolean(selectedStudent?.is_susulan);
      let final100 = scoreResult.finalScore;
      if (isRemedialAiSingle || isSusulanAiSingle) {
        let minPassInfo = computeMinRegularPassingScoreFromRows({
          sesiRows: nilaiList,
          targetKelas: String(selectedStudent?.kelas || ''),
          targetTingkat: String(selectedStudent?.tingkat || tingkatSiswa || ''),
          kkm: activeKkm,
        });
        if (minPassInfo.scope === 'none') {
          minPassInfo = await fetchMinRegularPassingScore(supabase, {
            jadwalId: selectedJadwal?.id || selectedJadwalId,
            siswaId: selectedStudent?.siswa_id,
            siswaKelas: String(selectedStudent?.kelas || ''),
            kkm: activeKkm,
          });
        }
        final100 = applyRemedialSusulanScoreRule({
          rawAverage: scoreResult.rawAverage,
          fallbackScore: scoreResult.finalScore,
          answeredCount: countAnsweredQuestions(updatedAnswersMap),
          kkm: activeKkm,
          minPassingScore: minPassInfo.minPassingScore,
          minPassingScope: minPassInfo.scope,
          isRemedial: isRemedialAiSingle,
          isSusulan: isSusulanAiSingle,
          baseScore: extractRemedialBaseScore(selectedStudent?.catatan_pengawas),
        }).finalScore;
      }
      const { error: sesiErr } = await supabase
        .from('cbt_sesi_siswa')
        .update({
          skor_pg: totalSkorPg,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          nilai_akhir: final100,
        })
        .eq('id', selectedStudent.id);
      if (sesiErr) throw sesiErr;

      const { data: refreshedAnswers } = await supabase
        .from('cbt_jawaban_siswa')
        .select('*')
        .eq('sesi_id', selectedStudent.id);

      setTempScores(nextTempScores);
      setStudentAnswers(
        Array.isArray(refreshedAnswers) && refreshedAnswers.length > 0
          ? refreshedAnswers
          : Array.from(updatedAnswersMap.values())
      );
      setSelectedStudent((prev: any) =>
        prev
          ? {
              ...prev,
              skor_pg: totalSkorPg,
              skor_isian: totalSkorIsian,
              skor_esai: totalSkorEsai,
              nilai_akhir: final100,
            }
          : prev
      );

      fetchNilaiData(selectedJadwalId);

      Alert.alert(
        'Koreksi AI Selesai!',
        `${batchRes.aiCount} butir dinilai AI semantik${
          batchRes.exactCount > 0 ? ` • ${batchRes.exactCount} cocok eksak/kosong` : ''
        }. Nilai akhir siswa: ${final100}.`
      );
    } catch (err: any) {
      console.error('Error handleRegradeStudentWithAI:', err);
      Alert.alert('Gagal Koreksi AI', err?.message || 'Terjadi kesalahan saat menjalankan koreksi AI.');
    } finally {
      setIsAiRegradingStudent(false);
    }
  };

  const matchesKelasFilter = (item: any, filterVal: string = selectedKelasFilter) => {
    if (!filterVal || filterVal === 'all') return true;
    if (filterVal.startsWith('angkatan:')) {
      const targetTingkat = filterVal.slice('angkatan:'.length);
      return String(item.tingkat || '') === targetTingkat;
    }
    const selKObj = kelasList.find((k) => String(k.id) === String(filterVal));
    const matchId = String(item.kelas_id) === String(filterVal);
    const matchName =
      selKObj &&
      String(item.kelas || '').trim().toLowerCase() === String(selKObj.nama_kelas || '').trim().toLowerCase();
    return Boolean(matchId || matchName);
  };

  const getActiveKelasFilterLabel = (filterVal: string = selectedKelasFilter) => {
    if (!filterVal || filterVal === 'all') return 'Semua Kelas';
    if (filterVal.startsWith('angkatan:')) {
      const t = filterVal.slice('angkatan:'.length);
      return `Angkatan Kelas ${TINGKAT_ROMAN_LABEL[t] || t}`;
    }
    const selKObj = kelasList.find((k) => String(k.id) === String(filterVal));
    return selKObj?.nama_kelas ? `Kelas ${selKObj.nama_kelas}` : 'Kelas Terpilih';
  };

  // Koreksi AI Massal ter-deduplikasi mengikuti filter kelas aktif + Skema Konversi
  const runBulkRegradeAllWithAI = async (
    finishedSessions: any[],
    chosenMode: 'bank' | 'asli' | 'kompres' | 'kkm' = 'bank'
  ) => {
    setIsSkemaModalOpen(false);
    setIsBulkAiRegrading(true);
    setBulkAiProgressText('Memuat lembar jawaban & paket soal siswa...');
    try {
      const sesiIds = finishedSessions.map((s) => s.id);
      const allSessionAnswers: any[] = [];
      for (let i = 0; i < sesiIds.length; i += 20) {
        const { data: chunkAns } = await supabase
          .from('cbt_jawaban_siswa')
          .select('*')
          .in('sesi_id', sesiIds.slice(i, i + 20));
        if (chunkAns && chunkAns.length > 0) allSessionAnswers.push(...chunkAns);
      }

      const answersBySesiId = new Map<string, any[]>();
      allSessionAnswers.forEach((a) => {
        const key = String(a.sesi_id);
        if (!answersBySesiId.has(key)) answersBySesiId.set(key, []);
        answersBySesiId.get(key)!.push(a);
      });

      const answeredSoalIds = Array.from(
        new Set(allSessionAnswers.map((a) => Number(a.soal_id)).filter((id) => !Number.isNaN(id) && id > 0))
      );
      const bankIdsSet = new Set<number>();
      if (selectedJadwal?.bank_soal_id) bankIdsSet.add(Number(selectedJadwal.bank_soal_id));

      if (answeredSoalIds.length > 0) {
        for (let i = 0; i < answeredSoalIds.length; i += 100) {
          const { data: sRows } = await supabase
            .from('cbt_soal')
            .select('id, bank_soal_id')
            .in('id', answeredSoalIds.slice(i, i + 100));
          (sRows || []).forEach((r: any) => {
            if (r.bank_soal_id) bankIdsSet.add(Number(r.bank_soal_id));
          });
        }
      }

      const soalsByBankId = new Map<number, any[]>();
      const soalIdToBankId = new Map<number, number>();
      const bankIds = Array.from(bankIdsSet);
      if (bankIds.length > 0) {
        const { data: allBankSoals } = await supabase
          .from('cbt_soal')
          .select('*')
          .in('bank_soal_id', bankIds)
          .order('nomor_urut', { ascending: true })
          .order('id', { ascending: true });
        (allBankSoals || []).forEach((sl: any) => {
          const bId = Number(sl.bank_soal_id);
          soalIdToBankId.set(Number(sl.id), bId);
          if (!soalsByBankId.has(bId)) soalsByBankId.set(bId, []);
          soalsByBankId.get(bId)!.push(sl);
        });
      }

      const sessionPlan: Array<{ sesi: any; sSoals: any[]; ansBySoal: Map<number, any> }> = [];
      const batchAiItems: BatchGradingInputItem[] = [];

      finishedSessions.forEach((sesi) => {
        const sAns = answersBySesiId.get(String(sesi.id)) || [];
        const ansBySoal = new Map<number, any>();
        sAns.forEach((a) => ansBySoal.set(Number(a.soal_id), a));

        let resolvedBankId: number | null = null;
        for (const a of sAns) {
          const bId = soalIdToBankId.get(Number(a.soal_id));
          if (bId) {
            resolvedBankId = bId;
            break;
          }
        }
        if (!resolvedBankId && selectedJadwal?.bank_soal_id) {
          resolvedBankId = Number(selectedJadwal.bank_soal_id);
        }
        const sSoals = (resolvedBankId ? soalsByBankId.get(resolvedBankId) : null) || [];
        if (sSoals.length === 0) return;

        sessionPlan.push({ sesi, sSoals, ansBySoal });

        sSoals.forEach((soal: any) => {
          const jenis = normalizeJenisSoal(soal.jenis_soal);
          if (jenis !== 'isian' && jenis !== 'esai') return;
          const existing = ansBySoal.get(Number(soal.id));
          if (existing?.status_koreksi === 'manual_guru') return;

          batchAiItems.push({
            itemId: `${sesi.id}_${soal.id}`,
            soalId: soal.id,
            jenisSoal: jenis,
            questionText: soal.pertanyaan || '',
            keyAnswer: soal.kunci_jawaban || '',
            rubricText: soal.rubrik_esai || '',
            studentAnswer: existing?.jawaban_siswa || '',
            maxScore: parseFloat(soal.bobot_nilai || 1),
          });
        });
      });

      if (batchAiItems.length === 0) {
        Alert.alert('Info', 'Tidak ada butir Jawaban Singkat atau Esai yang perlu dikoreksi ulang AI.');
        return;
      }

      setBulkAiProgressText(`Menganalisis ${batchAiItems.length} butir jawaban dengan AI Semantik...`);

      const batchRes = await evaluateAnswersBatchWithAI(batchAiItems, {
        timeoutMs: 35000,
        requireAI: true,
        subjectName: selectedJadwal?.data_mapel?.nama_mapel || selectedJadwal?.nama_ujian || '',
        onProgress: ({ chunkIndex, totalChunks, totalUnique }) => {
          setBulkAiProgressText(
            `Mengoreksi AI batch ${chunkIndex} / ${totalChunks} (${totalUnique} jawaban unik)...`
          );
        },
      });

      if (!batchRes.usedAI && batchRes.exactCount < batchAiItems.length && batchRes.errorMessage) {
        Alert.alert('Koreksi AI Belum Tersedia', batchRes.errorMessage);
        return;
      }

      setBulkAiProgressText('Menyimpan skor koreksi AI & memperbarui rekap nilai...');
      const nowIso = new Date().toISOString();
      const allUpsertRows: any[] = [];
      const sesiUpdates: Array<{
        id: any;
        skor_pg: number;
        skor_isian: number;
        skor_esai: number;
        nilai_akhir: number;
      }> = [];
      const bankSkemaLookup: Record<number, string> = {};
      Object.values(bankSkemaById).forEach((b: any) => {
        if (b?.id) bankSkemaLookup[Number(b.id)] = b.skema_konversi;
      });
      if (bankIds.length > 0) {
        const { data: freshBanks } = await supabase
          .from('cbt_bank_soal')
          .select('id, skema_konversi')
          .in('id', bankIds);
        (freshBanks || []).forEach((b: any) => {
          if (b?.id) bankSkemaLookup[Number(b.id)] = b.skema_konversi;
        });
      }

      const activeKkm = await fetchMapelKkm(supabase, selectedJadwal?.mapel_id, mapelKkm);
      setMapelKkm(activeKkm);
      const touchedBankIds = new Set<number>();
      const bulkAiComputedEntries: Array<{
        sesi: any;
        skor_pg: number;
        skor_isian: number;
        skor_esai: number;
        rawAverage: number;
        regularFinalScore: number;
        answeredCount: number;
      }> = [];

      sessionPlan.forEach(({ sesi, sSoals, ansBySoal }) => {
        const resolvedBankId = Number(sSoals?.[0]?.bank_soal_id || selectedJadwal?.bank_soal_id || 0);
        if (resolvedBankId) touchedBankIds.add(resolvedBankId);
        const skema =
          chosenMode === 'bank'
            ? resolveCbtSkemaKonversi({
                bankSkema: resolvedBankId ? bankSkemaLookup[resolvedBankId] : null,
                jadwalBankSkema: selectedJadwal?.cbt_bank_soal?.skema_konversi,
                jadwalSkema: selectedJadwal?.skema_konversi,
              })
            : chosenMode;
        let totalSkorPg = 0;
        let maxBobotPg = 0;
        let countPg = 0;
        let totalSkorIsian = 0;
        let maxBobotIsian = 0;
        let countIsian = 0;
        let totalSkorEsai = 0;
        let maxBobotEsai = 0;
        let countEsai = 0;

        sSoals.forEach((soal: any) => {
          const jenis = normalizeJenisSoal(soal.jenis_soal);
          const bobot = parseFloat(soal.bobot_nilai || 1);
          const existing = ansBySoal.get(Number(soal.id));

          if (jenis === 'pg') {
            countPg++;
            maxBobotPg += bobot;
            const userAns = String(existing?.jawaban_siswa || '').trim();
            const isBenar =
              typeof existing?.is_benar === 'boolean'
                ? existing.is_benar
                : userAns !== '' && userAns.toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
            const pgScore =
              existing?.skor_final_guru !== null && existing?.skor_final_guru !== undefined
                ? parseFloat(existing.skor_final_guru)
                : isBenar
                ? bobot
                : 0;
            totalSkorPg += pgScore || 0;
          } else {
            let itemScore = 0;
            if (existing?.status_koreksi === 'manual_guru') {
              itemScore = parseFloat(existing?.skor_final_guru ?? existing?.skor_ai ?? 0) || 0;
            } else {
              const aiRes = batchRes.resultsMap.get(`${sesi.id}_${soal.id}`);
              if (aiRes) {
                itemScore = aiRes.score;
                allUpsertRows.push({
                  sesi_id: sesi.id,
                  soal_id: soal.id,
                  jawaban_siswa: existing?.jawaban_siswa || '',
                  is_benar: aiRes.isCorrect,
                  skor_ai: aiRes.score,
                  feedback_ai: aiRes.feedback || null,
                  skor_final_guru: aiRes.score,
                  status_koreksi: 'otomatis_ai',
                  updated_at: nowIso,
                });
              } else {
                itemScore = parseFloat(existing?.skor_final_guru ?? existing?.skor_ai ?? 0) || 0;
              }
            }

            if (jenis === 'isian') {
              countIsian++;
              maxBobotIsian += bobot;
              totalSkorIsian += itemScore;
            } else {
              countEsai++;
              maxBobotEsai += bobot;
              totalSkorEsai += itemScore;
            }
          }
        });

        const scoreRes = calculateCbtFinalScore({
          skorPg: totalSkorPg,
          maxBobotPg: maxBobotPg,
          countPg: countPg,
          skorIsian: totalSkorIsian,
          maxBobotIsian: maxBobotIsian,
          countIsian: countIsian,
          skorEsai: totalSkorEsai,
          maxBobotEsai: maxBobotEsai,
          countEsai: countEsai,
          skemaKonversi: skema,
          kkm: activeKkm,
        });

        bulkAiComputedEntries.push({
          sesi,
          skor_pg: totalSkorPg,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          rawAverage: scoreRes.rawAverage,
          regularFinalScore: scoreRes.finalScore,
          answeredCount: countAnsweredQuestions(ansBySoal),
        });
      });

      // Pass 2: Hitung minLulus terbaru dari peserta reguler lalu kompresi untuk Remedial & Susulan
      const bulkAiRegMap = new Map<string, number>();
      bulkAiComputedEntries.forEach((entry) => {
        if (!entry.sesi?.is_remedial && !entry.sesi?.is_susulan) {
          bulkAiRegMap.set(String(entry.sesi.id), entry.regularFinalScore);
        }
      });
      const bulkAiRowsForMinPass = nilaiList.map((row) =>
        bulkAiRegMap.has(String(row.id))
          ? { ...row, nilai_akhir: bulkAiRegMap.get(String(row.id)) }
          : row
      );
      let bulkAiFallbackCtx: any = null;
      const targetJadwalIdAi = selectedJadwal?.id || selectedJadwalId;
      for (const entry of bulkAiComputedEntries) {
        const isRem = Boolean(entry.sesi?.is_remedial);
        const isSus = Boolean(entry.sesi?.is_susulan);
        let finalScoreBulk = entry.regularFinalScore;
        if (isRem || isSus) {
          const targetKls = String(entry.sesi?.kelas || '');
          let minPassInfo = computeMinRegularPassingScoreFromRows({
            sesiRows: bulkAiRowsForMinPass,
            targetKelas: targetKls,
            targetTingkat: String(entry.sesi?.tingkat || ''),
            kkm: activeKkm,
          });
          if (minPassInfo.scope === 'none') {
            if (!bulkAiFallbackCtx) {
              bulkAiFallbackCtx = await fetchRegularPassingContextForJadwals(supabase, [targetJadwalIdAi]);
            }
            const dbRows = (bulkAiFallbackCtx.sesiRowsByJadwal.get(String(targetJadwalIdAi)) || []).map((r: any) =>
              bulkAiRegMap.has(String(r.id))
                ? { ...r, nilai_akhir: bulkAiRegMap.get(String(r.id)) }
                : r
            );
            minPassInfo = computeMinRegularPassingScoreFromRows({
              sesiRows: dbRows,
              studentMetaById: bulkAiFallbackCtx.studentMetaById,
              kelasTingkatByName: bulkAiFallbackCtx.kelasTingkatByName,
              targetKelas: targetKls,
              targetTingkat: String(entry.sesi?.tingkat || ''),
              kkm: activeKkm,
            });
          }
          finalScoreBulk = applyRemedialSusulanScoreRule({
            rawAverage: entry.rawAverage,
            fallbackScore: entry.regularFinalScore,
            answeredCount: entry.answeredCount,
            kkm: activeKkm,
            minPassingScore: minPassInfo.minPassingScore,
            minPassingScope: minPassInfo.scope,
            isRemedial: isRem,
            isSusulan: isSus,
            baseScore: extractRemedialBaseScore(entry.sesi?.catatan_pengawas),
          }).finalScore;
        }
        sesiUpdates.push({
          id: entry.sesi.id,
          skor_pg: entry.skor_pg,
          skor_isian: entry.skor_isian,
          skor_esai: entry.skor_esai,
          nilai_akhir: finalScoreBulk,
        });
      }

      if (chosenMode !== 'bank') {
        const idsToUpdate = Array.from(touchedBankIds);
        if (idsToUpdate.length > 0) {
          await supabase
            .from('cbt_bank_soal')
            .update({ skema_konversi: chosenMode })
            .in('id', idsToUpdate);
        }
        if (selectedKelasFilter === 'all' && selectedJadwal?.id) {
          await supabase
            .from('cbt_jadwal_ujian')
            .update({ skema_konversi: null })
            .eq('id', selectedJadwal.id);
        }
      }

      for (let i = 0; i < allUpsertRows.length; i += 100) {
        const { error: upErr } = await supabase
          .from('cbt_jawaban_siswa')
          .upsert(allUpsertRows.slice(i, i + 100), { onConflict: 'sesi_id,soal_id' });
        if (upErr) throw upErr;
      }

      for (let i = 0; i < sesiUpdates.length; i += 15) {
        await Promise.all(
          sesiUpdates.slice(i, i + 15).map((u) =>
            supabase
              .from('cbt_sesi_siswa')
              .update({
                skor_pg: u.skor_pg,
                skor_isian: u.skor_isian,
                skor_esai: u.skor_esai,
                nilai_akhir: u.nilai_akhir,
              })
              .eq('id', u.id)
          )
        );
      }

      await fetchNilaiData(selectedJadwalId);

      const appliedLabel =
        chosenMode === 'bank'
          ? 'Sesuai Bank Soal'
          : getSkemaKonversiLabel(chosenMode, activeKkm);
      Alert.alert(
        'Koreksi AI Massal Selesai!',
        `${sesiUpdates.length} siswa (${getActiveKelasFilterLabel()}) diperbarui dengan skema ${appliedLabel} (${batchRes.aiCount} butir dinilai AI semantik, ${batchRes.exactCount} cocok eksak/kosong).`
      );
    } catch (err: any) {
      console.error('Error runBulkRegradeAllWithAI:', err);
      Alert.alert('Gagal Koreksi AI Massal', err?.message || 'Terjadi kesalahan sistem.');
    } finally {
      setIsBulkAiRegrading(false);
      setBulkAiProgressText('');
    }
  };

  const handleBulkRegradeAllWithAI = () => {
    if (isBulkAiRegrading || isRecalculatingScores) return;
    const finishedSessions = nilaiList.filter(
      (s) =>
        s.status === 'selesai' &&
        s.id &&
        !String(s.id).startsWith('draft_') &&
        matchesKelasFilter(s, selectedKelasFilter)
    );
    if (finishedSessions.length === 0) {
      Alert.alert(
        'Belum Ada Siswa Selesai',
        `Belum ada sesi siswa berstatus selesai pada filter ${getActiveKelasFilterLabel()} untuk dikoreksi AI.`
      );
      return;
    }

    setSelectedRecalcScheme('bank');
    setSkemaModalMode('ai');
    setIsSkemaModalOpen(true);
  };

  // Hitung Ulang Nilai Akhir Massal sesuai Skema Konversi (mengikuti filter kelas aktif, tanpa memanggil AI)
  const handleRecalculateScoresByScheme = async (chosenMode: 'bank' | 'asli' | 'kompres' | 'kkm') => {
    if (isRecalculatingScores || isBulkAiRegrading) return;
    const finishedSessions = nilaiList.filter(
      (s) =>
        s.status === 'selesai' &&
        s.id &&
        !String(s.id).startsWith('draft_') &&
        matchesKelasFilter(s, selectedKelasFilter)
    );
    if (finishedSessions.length === 0) {
      Alert.alert(
        'Belum Ada Siswa Selesai',
        `Belum ada sesi siswa berstatus selesai pada filter ${getActiveKelasFilterLabel()} untuk dihitung ulang.`
      );
      return;
    }

    setIsSkemaModalOpen(false);
    setIsRecalculatingScores(true);
    try {
      const sesiIds = finishedSessions.map((s) => s.id);
      const allSessionAnswers: any[] = [];
      for (let i = 0; i < sesiIds.length; i += 20) {
        const { data: chunkAns } = await supabase
          .from('cbt_jawaban_siswa')
          .select('*')
          .in('sesi_id', sesiIds.slice(i, i + 20));
        if (chunkAns && chunkAns.length > 0) allSessionAnswers.push(...chunkAns);
      }

      const answersBySesiId = new Map<string, any[]>();
      allSessionAnswers.forEach((a) => {
        const key = String(a.sesi_id);
        if (!answersBySesiId.has(key)) answersBySesiId.set(key, []);
        answersBySesiId.get(key)!.push(a);
      });

      const answeredSoalIds = Array.from(
        new Set(allSessionAnswers.map((a) => Number(a.soal_id)).filter((id) => !Number.isNaN(id) && id > 0))
      );
      const bankIdsSet = new Set<number>();
      if (selectedJadwal?.bank_soal_id) bankIdsSet.add(Number(selectedJadwal.bank_soal_id));
      Object.keys(bankSkemaById).forEach((id) => {
        if (Number(id) > 0) bankIdsSet.add(Number(id));
      });

      if (answeredSoalIds.length > 0) {
        for (let i = 0; i < answeredSoalIds.length; i += 100) {
          const { data: sRows } = await supabase
            .from('cbt_soal')
            .select('id, bank_soal_id')
            .in('id', answeredSoalIds.slice(i, i + 100));
          (sRows || []).forEach((r: any) => {
            if (r.bank_soal_id) bankIdsSet.add(Number(r.bank_soal_id));
          });
        }
      }

      const bankIds = Array.from(bankIdsSet);
      const soalsByBankId = new Map<number, any[]>();
      const soalIdToBankId = new Map<number, number>();
      const freshBankMap: Record<number, any> = {};

      if (bankIds.length > 0) {
        const [{ data: allBankSoals }, { data: freshBanks }] = await Promise.all([
          supabase
            .from('cbt_soal')
            .select('*')
            .in('bank_soal_id', bankIds)
            .order('nomor_urut', { ascending: true })
            .order('id', { ascending: true }),
          supabase
            .from('cbt_bank_soal')
            .select('id, tingkat_kelas, skema_konversi')
            .in('id', bankIds),
        ]);

        (allBankSoals || []).forEach((sl: any) => {
          const bId = Number(sl.bank_soal_id);
          soalIdToBankId.set(Number(sl.id), bId);
          if (!soalsByBankId.has(bId)) soalsByBankId.set(bId, []);
          soalsByBankId.get(bId)!.push(sl);
        });
        (freshBanks || []).forEach((b: any) => {
          if (b?.id) freshBankMap[Number(b.id)] = b;
        });
      }

      const activeKkm = await fetchMapelKkm(supabase, selectedJadwal?.mapel_id, mapelKkm);
      setMapelKkm(activeKkm);
      const touchedBankIds = new Set<number>();
      const sesiUpdates: Array<{
        id: any;
        skor_pg: number;
        skor_isian: number;
        skor_esai: number;
        nilai_akhir: number;
      }> = [];
      const recalcComputedEntries: Array<{
        sesi: any;
        skor_pg: number;
        skor_isian: number;
        skor_esai: number;
        rawAverage: number;
        regularFinalScore: number;
        answeredCount: number;
      }> = [];

      finishedSessions.forEach((sesi) => {
        const sAns = answersBySesiId.get(String(sesi.id)) || [];
        const ansBySoal = new Map<number, any>();
        sAns.forEach((a) => ansBySoal.set(Number(a.soal_id), a));

        let resolvedBankId: number | null = null;
        for (const a of sAns) {
          const bId = soalIdToBankId.get(Number(a.soal_id));
          if (bId) {
            resolvedBankId = bId;
            break;
          }
        }
        if (!resolvedBankId) {
          const kelasStr = String(sesi.kelas || '');
          const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
          const tingkatMap: Record<string, string> = { VII: '7', VIII: '8', IX: '9' };
          const tingkatSiswa = tingkatMatch
            ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
            : '';
          const matchedBank =
            Object.values(freshBankMap).find((b: any) => String(b.tingkat_kelas || '') === tingkatSiswa) ||
            Object.values(freshBankMap).find((b: any) => String(b.tingkat_kelas || '') === 'Semua') ||
            null;
          if (matchedBank?.id) resolvedBankId = Number(matchedBank.id);
        }
        if (!resolvedBankId && selectedJadwal?.bank_soal_id) resolvedBankId = Number(selectedJadwal.bank_soal_id);
        if (resolvedBankId) touchedBankIds.add(resolvedBankId);

        const sSoals = resolvedBankId ? soalsByBankId.get(resolvedBankId) || [] : [];
        if (sSoals.length === 0) return;

        let totalSkorPg = 0;
        let maxBobotPg = 0;
        let countPg = 0;
        let totalSkorIsian = 0;
        let maxBobotIsian = 0;
        let countIsian = 0;
        let totalSkorEsai = 0;
        let maxBobotEsai = 0;
        let countEsai = 0;

        sSoals.forEach((soal: any) => {
          const jenis = normalizeJenisSoal(soal.jenis_soal);
          const bobot = parseFloat(soal.bobot_nilai || 1);
          const existing = ansBySoal.get(Number(soal.id));

          if (jenis === 'pg') {
            countPg++;
            maxBobotPg += bobot;
            const userAns = String(existing?.jawaban_siswa || '').trim();
            const isBenar =
              typeof existing?.is_benar === 'boolean'
                ? existing.is_benar
                : userAns !== '' && userAns.toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
            const pgScore =
              existing?.skor_final_guru !== null && existing?.skor_final_guru !== undefined
                ? parseFloat(existing.skor_final_guru)
                : isBenar
                ? bobot
                : 0;
            totalSkorPg += pgScore || 0;
          } else {
            const itemScore = parseFloat(existing?.skor_final_guru ?? existing?.skor_ai ?? 0) || 0;
            if (jenis === 'isian') {
              countIsian++;
              maxBobotIsian += bobot;
              totalSkorIsian += itemScore;
            } else {
              countEsai++;
              maxBobotEsai += bobot;
              totalSkorEsai += itemScore;
            }
          }
        });

        const bankSkema = resolvedBankId ? freshBankMap[resolvedBankId]?.skema_konversi : null;
        const activeScheme =
          chosenMode === 'bank'
            ? resolveCbtSkemaKonversi({
                bankSkema,
                jadwalBankSkema: selectedJadwal?.cbt_bank_soal?.skema_konversi,
                jadwalSkema: selectedJadwal?.skema_konversi,
              })
            : chosenMode;

        const scoreRes = calculateCbtFinalScore({
          skorPg: totalSkorPg,
          maxBobotPg,
          countPg,
          skorIsian: totalSkorIsian,
          maxBobotIsian,
          countIsian,
          skorEsai: totalSkorEsai,
          maxBobotEsai,
          countEsai,
          skemaKonversi: activeScheme,
          kkm: activeKkm,
        });

        recalcComputedEntries.push({
          sesi,
          skor_pg: totalSkorPg,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          rawAverage: scoreRes.rawAverage,
          regularFinalScore: scoreRes.finalScore,
          answeredCount: countAnsweredQuestions(sAns),
        });
      });

      // Pass 2: Hitung minLulus terbaru dari peserta reguler lalu kompresi untuk Remedial & Susulan
      const recalcRegMap = new Map<string, number>();
      recalcComputedEntries.forEach((entry) => {
        if (!entry.sesi?.is_remedial && !entry.sesi?.is_susulan) {
          recalcRegMap.set(String(entry.sesi.id), entry.regularFinalScore);
        }
      });
      const recalcRowsForMinPass = nilaiList.map((row) =>
        recalcRegMap.has(String(row.id))
          ? { ...row, nilai_akhir: recalcRegMap.get(String(row.id)) }
          : row
      );
      let recalcFallbackCtx: any = null;
      const targetJadwalIdRecalc = selectedJadwal?.id || selectedJadwalId;
      for (const entry of recalcComputedEntries) {
        const isRem = Boolean(entry.sesi?.is_remedial);
        const isSus = Boolean(entry.sesi?.is_susulan);
        let finalScoreBulk = entry.regularFinalScore;
        if (isRem || isSus) {
          const targetKls = String(entry.sesi?.kelas || '');
          let minPassInfo = computeMinRegularPassingScoreFromRows({
            sesiRows: recalcRowsForMinPass,
            targetKelas: targetKls,
            targetTingkat: String(entry.sesi?.tingkat || ''),
            kkm: activeKkm,
          });
          if (minPassInfo.scope === 'none') {
            if (!recalcFallbackCtx) {
              recalcFallbackCtx = await fetchRegularPassingContextForJadwals(supabase, [targetJadwalIdRecalc]);
            }
            const dbRows = (recalcFallbackCtx.sesiRowsByJadwal.get(String(targetJadwalIdRecalc)) || []).map((r: any) =>
              recalcRegMap.has(String(r.id))
                ? { ...r, nilai_akhir: recalcRegMap.get(String(r.id)) }
                : r
            );
            minPassInfo = computeMinRegularPassingScoreFromRows({
              sesiRows: dbRows,
              studentMetaById: recalcFallbackCtx.studentMetaById,
              kelasTingkatByName: recalcFallbackCtx.kelasTingkatByName,
              targetKelas: targetKls,
              targetTingkat: String(entry.sesi?.tingkat || ''),
              kkm: activeKkm,
            });
          }
          finalScoreBulk = applyRemedialSusulanScoreRule({
            rawAverage: entry.rawAverage,
            fallbackScore: entry.regularFinalScore,
            answeredCount: entry.answeredCount,
            kkm: activeKkm,
            minPassingScore: minPassInfo.minPassingScore,
            minPassingScope: minPassInfo.scope,
            isRemedial: isRem,
            isSusulan: isSus,
            baseScore: extractRemedialBaseScore(entry.sesi?.catatan_pengawas),
          }).finalScore;
        }
        sesiUpdates.push({
          id: entry.sesi.id,
          skor_pg: entry.skor_pg,
          skor_isian: entry.skor_isian,
          skor_esai: entry.skor_esai,
          nilai_akhir: finalScoreBulk,
        });
      }

      if (chosenMode !== 'bank') {
        const idsToUpdate = Array.from(touchedBankIds);
        if (idsToUpdate.length > 0) {
          await supabase
            .from('cbt_bank_soal')
            .update({ skema_konversi: chosenMode })
            .in('id', idsToUpdate);
        }
        if (selectedKelasFilter === 'all' && selectedJadwal?.id) {
          await supabase
            .from('cbt_jadwal_ujian')
            .update({ skema_konversi: null })
            .eq('id', selectedJadwal.id);
        }
      }

      for (let i = 0; i < sesiUpdates.length; i += 10) {
        await Promise.all(
          sesiUpdates.slice(i, i + 10).map((u) =>
            supabase
              .from('cbt_sesi_siswa')
              .update({
                skor_pg: u.skor_pg,
                skor_isian: u.skor_isian,
                skor_esai: u.skor_esai,
                nilai_akhir: u.nilai_akhir,
              })
              .eq('id', u.id)
          )
        );
      }

      await fetchNilaiData(selectedJadwalId);
      const appliedLabel =
        chosenMode === 'bank'
          ? 'Sesuai Bank Soal'
          : getSkemaKonversiLabel(chosenMode, activeKkm);
      Alert.alert(
        'Nilai Berhasil Dihitung Ulang!',
        `${sesiUpdates.length} siswa selesai diperbarui menggunakan skema: ${appliedLabel}.`
      );
    } catch (err: any) {
      console.error('Error handleRecalculateScoresByScheme:', err);
      Alert.alert('Gagal Menghitung Ulang', err?.message || 'Terjadi kesalahan sistem.');
    } finally {
      setIsRecalculatingScores(false);
    }
  };

  // Hitung Ulang Nilai khusus 1 siswa tertentu (remedial / konversi individual tanpa mengubah skema Bank Soal)
  const handleRecalculateSingleStudentScore = async (
    sesi: any,
    chosenMode: 'bank' | 'asli' | 'kompres' | 'kkm'
  ) => {
    if (recalculatingStudentId || isRecalculatingScores || isBulkAiRegrading) return;
    if (!sesi || sesi.status !== 'selesai' || !sesi.id || String(sesi.id).startsWith('draft_')) {
      Alert.alert('Belum Selesai Ujian', 'Siswa ini belum menyelesaikan ujian sehingga nilainya belum dapat dihitung ulang.');
      return;
    }

    setIsSkemaModalOpen(false);
    setRecalculatingStudentId(sesi.id);
    try {
      const { data: sAns, error: ansErr } = await supabase
        .from('cbt_jawaban_siswa')
        .select('*')
        .eq('sesi_id', sesi.id);
      if (ansErr) throw ansErr;

      const answers: any[] = sAns || [];
      const ansBySoal = new Map<number, any>();
      answers.forEach((a) => ansBySoal.set(Number(a.soal_id), a));

      let resolvedBankId: number | null = null;
      const answeredSoalIds = Array.from(
        new Set(answers.map((a) => Number(a.soal_id)).filter((id) => !Number.isNaN(id) && id > 0))
      );

      if (answeredSoalIds.length > 0) {
        const { data: sRows } = await supabase
          .from('cbt_soal')
          .select('id, bank_soal_id')
          .in('id', answeredSoalIds.slice(0, 50));
        const firstBank = (sRows || []).find((r: any) => r.bank_soal_id)?.bank_soal_id;
        if (firstBank) resolvedBankId = Number(firstBank);
      }

      if (!resolvedBankId) {
        const kelasStr = String(sesi.kelas || '');
        const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
        const tingkatMap: Record<string, string> = { VII: '7', VIII: '8', IX: '9' };
        const tingkatSiswa = tingkatMatch
          ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
          : '';
        const matchedBank =
          Object.values(bankSkemaById).find((b: any) => String(b.tingkat_kelas || '') === tingkatSiswa) ||
          Object.values(bankSkemaById).find((b: any) => String(b.tingkat_kelas || '') === 'Semua') ||
          null;
        if (matchedBank?.id) resolvedBankId = Number(matchedBank.id);
      }
      if (!resolvedBankId && selectedJadwal?.bank_soal_id) {
        resolvedBankId = Number(selectedJadwal.bank_soal_id);
      }

      let sSoals: any[] = [];
      let freshBankSkema: any = null;
      if (resolvedBankId) {
        const [{ data: bankSoals }, { data: freshBank }] = await Promise.all([
          supabase
            .from('cbt_soal')
            .select('*')
            .eq('bank_soal_id', resolvedBankId)
            .order('nomor_urut', { ascending: true })
            .order('id', { ascending: true }),
          supabase
            .from('cbt_bank_soal')
            .select('id, skema_konversi')
            .eq('id', resolvedBankId)
            .maybeSingle(),
        ]);
        sSoals = bankSoals || [];
        freshBankSkema = freshBank?.skema_konversi || null;
      }

      if (sSoals.length === 0) {
        throw new Error('Daftar soal ujian untuk siswa ini tidak ditemukan.');
      }

      let totalSkorPg = 0;
      let maxBobotPg = 0;
      let countPg = 0;
      let totalSkorIsian = 0;
      let maxBobotIsian = 0;
      let countIsian = 0;
      let totalSkorEsai = 0;
      let maxBobotEsai = 0;
      let countEsai = 0;

      sSoals.forEach((soal: any) => {
        const jenis = normalizeJenisSoal(soal.jenis_soal);
        const bobot = parseFloat(soal.bobot_nilai || 1);
        const existing = ansBySoal.get(Number(soal.id));

        if (jenis === 'pg') {
          countPg++;
          maxBobotPg += bobot;
          const userAns = String(existing?.jawaban_siswa || '').trim();
          const isBenar =
            typeof existing?.is_benar === 'boolean'
              ? existing.is_benar
              : userAns !== '' &&
                userAns.toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
          const pgScore =
            existing?.skor_final_guru !== null && existing?.skor_final_guru !== undefined
              ? parseFloat(existing.skor_final_guru)
              : isBenar
              ? bobot
              : 0;
          totalSkorPg += pgScore || 0;
        } else {
          const itemScore = parseFloat(existing?.skor_final_guru ?? existing?.skor_ai ?? 0) || 0;
          if (jenis === 'isian') {
            countIsian++;
            maxBobotIsian += bobot;
            totalSkorIsian += itemScore;
          } else {
            countEsai++;
            maxBobotEsai += bobot;
            totalSkorEsai += itemScore;
          }
        }
      });

      const activeScheme =
        chosenMode === 'bank'
          ? resolveCbtSkemaKonversi({
              bankSkema: freshBankSkema,
              jadwalBankSkema: selectedJadwal?.cbt_bank_soal?.skema_konversi,
              jadwalSkema: selectedJadwal?.skema_konversi,
            })
          : chosenMode;

      const activeKkm = await fetchMapelKkm(supabase, selectedJadwal?.mapel_id, mapelKkm);
      setMapelKkm(activeKkm);
      const scoreRes = calculateCbtFinalScore({
        skorPg: totalSkorPg,
        maxBobotPg,
        countPg,
        skorIsian: totalSkorIsian,
        maxBobotIsian,
        countIsian,
        skorEsai: totalSkorEsai,
        maxBobotEsai,
        countEsai,
        skemaKonversi: activeScheme,
        kkm: activeKkm,
      });

      const isRemSingle = Boolean(sesi?.is_remedial);
      const isSusSingle = Boolean(sesi?.is_susulan);
      let finalScoreSingle = scoreRes.finalScore;
      let singleSpecialNote = '';
      if (isRemSingle || isSusSingle) {
        const targetKlsSingle = String(sesi?.kelas || '');
        let minPassInfo = computeMinRegularPassingScoreFromRows({
          sesiRows: nilaiList,
          targetKelas: targetKlsSingle,
          targetTingkat: String(sesi?.tingkat || ''),
          kkm: activeKkm,
        });
        if (minPassInfo.scope === 'none') {
          minPassInfo = await fetchMinRegularPassingScore(supabase, {
            jadwalId: selectedJadwal?.id || selectedJadwalId,
            siswaId: sesi?.siswa_id,
            siswaKelas: targetKlsSingle,
            kkm: activeKkm,
          });
        }
        const specialSingleRes = applyRemedialSusulanScoreRule({
          rawAverage: scoreRes.rawAverage,
          fallbackScore: scoreRes.finalScore,
          answeredCount: countAnsweredQuestions(answers),
          kkm: activeKkm,
          minPassingScore: minPassInfo.minPassingScore,
          minPassingScope: minPassInfo.scope,
          isRemedial: isRemSingle,
          isSusulan: isSusSingle,
          baseScore: extractRemedialBaseScore(sesi?.catatan_pengawas),
        });
        finalScoreSingle = specialSingleRes.finalScore;
        singleSpecialNote = specialSingleRes.appliedCompression
          ? ` • Kompresi ${isRemSingle ? 'Remedial' : 'Susulan'} (${specialSingleRes.lowerBound?.toFixed(2)}–${specialSingleRes.upperBound?.toFixed(2)})`
          : isRemSingle
          ? ' • Remedial'
          : ' • Susulan';
      }

      const nilaiLama = sesi.nilai_akhir !== null && sesi.nilai_akhir !== undefined ? Number(sesi.nilai_akhir).toFixed(1) : '0';
      const { error: updErr } = await supabase
        .from('cbt_sesi_siswa')
        .update({
          skor_pg: totalSkorPg,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          nilai_akhir: finalScoreSingle,
        })
        .eq('id', sesi.id);
      if (updErr) throw updErr;

      await fetchNilaiData(selectedJadwalId);
      const appliedLabel =
        chosenMode === 'bank'
          ? `Sesuai Bank Soal (${getSkemaKonversiLabel(activeScheme, activeKkm)})`
          : getSkemaKonversiLabel(chosenMode, activeKkm);
      Alert.alert(
        'Nilai Siswa Diperbarui!',
        `${sesi.nama}: ${nilaiLama} → ${finalScoreSingle} (${appliedLabel}${singleSpecialNote}).`
      );
    } catch (err: any) {
      console.error('Error handleRecalculateSingleStudentScore:', err);
      Alert.alert('Gagal Menghitung Ulang', err?.message || 'Terjadi kesalahan sistem.');
    } finally {
      setRecalculatingStudentId(null);
      setSingleRecalcTarget(null);
    }
  };

  // Daftar opsi Filter Kelas (Per Angkatan khusus >1 rombel + Per Rombel)
  const rombelFilterOptions = useMemo(() => {
    return kelasList
      .map((k: any) => {
        const count = nilaiList.filter(
          (s) =>
            String(s.kelas_id) === String(k.id) ||
            (s.kelas && String(s.kelas).trim().toLowerCase() === String(k.nama_kelas).trim().toLowerCase())
        ).length;
        if (count === 0) return null;
        return {
          id: String(k.id),
          nama_kelas: k.nama_kelas,
          tingkat: resolveTingkatAngkatan(k, k.nama_kelas),
          count,
        };
      })
      .filter(Boolean) as Array<{ id: string; nama_kelas: string; tingkat: string; count: number }>;
  }, [kelasList, nilaiList]);

  const angkatanFilterOptions = useMemo(() => {
    const map = new Map<string, { tingkat: string; rombels: string[]; count: number }>();
    rombelFilterOptions.forEach((r) => {
      if (!r.tingkat) return;
      if (!map.has(r.tingkat)) map.set(r.tingkat, { tingkat: r.tingkat, rombels: [], count: 0 });
      const entry = map.get(r.tingkat)!;
      entry.rombels.push(r.nama_kelas);
      entry.count += r.count;
    });
    return Array.from(map.values())
      .filter((a) => a.rombels.length > 1)
      .sort((a, b) => String(a.tingkat).localeCompare(String(b.tingkat), undefined, { numeric: true }));
  }, [rombelFilterOptions]);

  const kelasFilteredNilai = useMemo(() => {
    return nilaiList.filter((item) => matchesKelasFilter(item, selectedKelasFilter));
  }, [nilaiList, selectedKelasFilter, kelasList]);

  const finishedInScopeCount = useMemo(() => {
    return kelasFilteredNilai.filter(
      (s) => s.status === 'selesai' && s.id && !String(s.id).startsWith('draft_')
    ).length;
  }, [kelasFilteredNilai]);

  // Metrics (otomatis mengikuti filter kelas aktif)
  const stats = useMemo(() => {
    const completed = kelasFilteredNilai.filter((n) => n.status === 'selesai');
    const scores = completed
      .map((n) => n.nilai_akhir)
      .filter((v) => v !== null && v !== undefined && !isNaN(v));

    const total = scores.length;
    if (total === 0) {
      return { avg: 0, max: 0, min: 0, selesaiCount: 0, totalSiswa: kelasFilteredNilai.length };
    }

    const sum = scores.reduce((a, b) => a + Number(b), 0);
    const avg = (sum / total).toFixed(1);
    const max = Math.max(...scores.map(Number)).toFixed(1);
    const min = Math.min(...scores.map(Number)).toFixed(1);

    return { avg, max, min, selesaiCount: completed.length, totalSiswa: kelasFilteredNilai.length };
  }, [kelasFilteredNilai]);

  const filteredNilai = useMemo(() => {
    return kelasFilteredNilai.filter((item) => {
      if (searchQuery.trim() === '') return true;
      const q = searchQuery.toLowerCase();
      const nama = (item.nama || '').toLowerCase();
      const nisn = (item.nisn || '').toLowerCase();
      const nipd = (item.nipd || '').toLowerCase();
      return nama.includes(q) || nisn.includes(q) || nipd.includes(q);
    });
  }, [kelasFilteredNilai, searchQuery]);

  // Export CSV (mengikuti filter kelas aktif & menyertakan Peringkat Rombel + Peringkat Angkatan)
  const handleExportCsv = async () => {
    if (filteredNilai.length === 0) {
      Alert.alert('Info', 'Tidak ada data nilai untuk diekspor.');
      return;
    }

    try {
      setIsExporting(true);
      const examName = selectedJadwal?.nama_ujian || 'Ujian_CBT';
      const className = getActiveKelasFilterLabel().replace(/[^a-zA-Z0-9]/g, '_');
      const includeAngkatanRank = filteredNilai.some((item) => item.has_multi_rombel_angkatan);

      const headers = [
        'No',
        'Nama Siswa',
        'NISN',
        'NIPD',
        'Kelas',
        'Skor PG',
        'Skor Isian',
        'Skor Esai',
        'Nilai Akhir',
        'Peringkat Rombel',
        ...(includeAngkatanRank ? ['Peringkat Angkatan'] : []),
        'Status',
      ];
      const rows = filteredNilai.map((item, idx) =>
        [
          idx + 1,
          `"${item.nama}"`,
          `"${item.nisn || '-'}"`,
          `"${item.nipd || '-'}"`,
          `"${item.kelas || '-'}"`,
          item.skor_pg !== null ? Number(item.skor_pg).toFixed(1) : '-',
          item.skor_isian !== null ? Number(item.skor_isian).toFixed(1) : '-',
          item.skor_esai !== null ? Number(item.skor_esai).toFixed(1) : '-',
          item.status === 'selesai' && item.nilai_akhir !== null ? Number(item.nilai_akhir).toFixed(1) : '-',
          item.peringkat_rombel !== null ? item.peringkat_rombel : '-',
          ...(includeAngkatanRank
            ? [item.peringkat_angkatan !== null ? item.peringkat_angkatan : '-']
            : []),
          item.status === 'selesai'
            ? 'Selesai'
            : item.status === 'mengerjakan'
            ? 'Sedang Ujian'
            : 'Belum Ujian',
        ].join(',')
      );

      const csvContent = `${headers.join(',')}\n${rows.join('\n')}`;
      const fileName = `Rekap_Nilai_${examName.replace(/[^a-zA-Z0-9]/g, '_')}_${className}.csv`;
      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;

      await FileSystem.writeAsStringAsync(fileUri, csvContent, {
        encoding: FileSystem.EncodingType.UTF8
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          dialogTitle: 'Bagikan Rekap Nilai CBT',
          UTI: 'public.comma-separated-values-text'
        });
      } else {
        Alert.alert('Sukses', `File berhasil disimpan ke ${fileUri}`);
      }
    } catch (err: any) {
      Alert.alert('Gagal Ekspor', err.message);
    } finally {
      setIsExporting(false);
    }
  };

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
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>Laporan &amp; Leger Nilai CBT</Text>
            <Text style={[styles.headerSubtitle, { marginTop: 2 }]} numberOfLines={1}>
              Rekapitulasi skor &amp; koreksi hasil ujian siswa
            </Text>
          </View>
        </View>
      </View>

      {/* Dropdown Pemilih Jadwal Ujian (Golden Ratio: label 6px di atas kontrol, touch target >= 42px) */}
      {jadwalList.length > 0 && (
        <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
          <Text
            style={{
              fontSize: 10,
              fontWeight: '700',
              color: '#475569',
              textTransform: 'uppercase',
              letterSpacing: 0.4,
              marginBottom: 6,
            }}
          >
            Jadwal Ujian
          </Text>
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#E2E8F0',
              borderRadius: 10,
              overflow: 'hidden',
              height: 44,
              justifyContent: 'center',
            }}
          >
            <Picker
              selectedValue={selectedJadwalId}
              onValueChange={(val) => setSelectedJadwalId(val)}
              style={{ color: '#1E257F', height: 50, width: '100%' }}
              dropdownIconColor="#1E257F"
            >
              {jadwalList.map((j) => (
                <Picker.Item
                  key={j.id}
                  label={`${j.data_mapel?.nama_mapel || j.nama_ujian} (${j.data_kelas?.nama_kelas || 'Semua'})`}
                  value={j.id}
                />
              ))}
            </Picker>
          </View>
        </View>
      )}

      {/* Summary KPI Cards (Golden Ratio: kartu putih rata kiri, border #E2E8F0, gap 10) */}
      <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 16 }}>
        <View
          style={{
            flex: 1,
            backgroundColor: '#FFFFFF',
            borderRadius: 16,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            padding: 12,
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 }}>
            Rata-Rata
          </Text>
          <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: '800', color: '#1E257F', marginTop: 6, fontVariant: ['tabular-nums'] }}>
            {stats.avg}
          </Text>
        </View>
        <View
          style={{
            flex: 1,
            backgroundColor: '#FFFFFF',
            borderRadius: 16,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            padding: 12,
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 }}>
            Tertinggi
          </Text>
          <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: '800', color: '#047857', marginTop: 6, fontVariant: ['tabular-nums'] }}>
            {stats.max}
          </Text>
        </View>
        <View
          style={{
            flex: 1,
            backgroundColor: '#FFFFFF',
            borderRadius: 16,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            padding: 12,
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 }}>
            Selesai
          </Text>
          <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: '800', color: '#1E257F', marginTop: 6, fontVariant: ['tabular-nums'] }}>
            {stats.selesaiCount}/{stats.totalSiswa}
          </Text>
        </View>
      </View>

      {/* Info KKM Mapel & Skema Konversi Aktif */}
      {selectedJadwal && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, paddingTop: 10 }}>
          <View
            style={{
              backgroundColor: '#ECFDF5',
              borderWidth: 1,
              borderColor: '#A7F3D0',
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 4,
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: '700', color: '#047857', letterSpacing: 0.3 }}>
              KKM MAPEL: {mapelKkm}
            </Text>
          </View>
          {(() => {
            const uniqueSchemes = Array.from(
              new Set(Object.values(bankSkemaById).map((b: any) => b?.skema_konversi).filter(Boolean))
            );
            const badgeText =
              uniqueSchemes.length === 1
                ? getSkemaKonversiLabel(uniqueSchemes[0], mapelKkm)
                : uniqueSchemes.length > 1
                ? 'Sesuai Bank Soal (Per Tingkat)'
                : getSkemaKonversiLabel(
                    resolveCbtSkemaKonversi({
                      jadwalBankSkema: selectedJadwal?.cbt_bank_soal?.skema_konversi,
                      jadwalSkema: selectedJadwal?.skema_konversi,
                    }),
                    mapelKkm
                  );
            return (
              <View
                style={{
                  backgroundColor: '#ECEEFF',
                  borderWidth: 1,
                  borderColor: '#C7D2FE',
                  borderRadius: 999,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                }}
              >
                <Text style={{ fontSize: 10, fontWeight: '700', color: '#1E257F', letterSpacing: 0.3 }}>
                  SKEMA: {badgeText}
                </Text>
              </View>
            );
          })()}
        </View>
      )}

      {/* Dropdown Filter Kelas / Angkatan */}
      {rombelFilterOptions.length > 0 && (
        <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
          <TouchableOpacity
            onPress={() => setIsKelasPickerOpen(true)}
            activeOpacity={0.8}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: '#eef2ff',
              borderWidth: 1,
              borderColor: '#c7d2fe',
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 9,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Filter size={15} color="#1E257F" />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#1E257F' }} numberOfLines={1}>
                Filter Kelas: {getActiveKelasFilterLabel()} ({kelasFilteredNilai.length})
              </Text>
            </View>
            <ChevronDown size={16} color="#1E257F" />
          </TouchableOpacity>
        </View>
      )}

      {/* Search & Export Action */}
      <View style={styles.filterBar}>
        <View style={styles.searchBar}>
          <Search size={16} color="#9ca3af" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari siswa, NISN..."
            placeholderTextColor="#9ca3af"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
        <TouchableOpacity
          style={[styles.exportBtn, { backgroundColor: '#2563eb' }]}
          onPress={() => {
            setSelectedRecalcScheme('bank');
            setSkemaModalMode('recalc');
            setIsSkemaModalOpen(true);
          }}
          disabled={isRecalculatingScores || isBulkAiRegrading || loading}
        >
          {isRecalculatingScores ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <SlidersHorizontal size={15} color="#fff" />
              <Text style={styles.exportBtnText}>Skema</Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.exportBtn, { backgroundColor: '#6d28d9' }]}
          onPress={handleBulkRegradeAllWithAI}
          disabled={isBulkAiRegrading || isRecalculatingScores || loading}
        >
          {isBulkAiRegrading ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Sparkles size={15} color="#fff" />
              <Text style={styles.exportBtnText}>Koreksi AI</Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.exportBtn}
          onPress={handleExportCsv}
          disabled={isExporting}
        >
          {isExporting ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <FileSpreadsheet size={16} color="#fff" />
              <Text style={styles.exportBtnText}>Ekspor</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Content List */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#2a2c87" />
          <Text style={styles.loadingText}>Memuat rekap nilai...</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.content}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 28 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                fetchNilaiData(selectedJadwalId);
              }}
              colors={['#2a2c87']}
            />
          }
        >
          {filteredNilai.length === 0 ? (
            <View style={styles.emptyCard}>
              <Award size={48} color="#9ca3af" />
              <Text style={styles.emptyTitle}>Data Nilai Tidak Ditemukan</Text>
              <Text style={styles.emptySubtitle}>Tidak ada siswa yang sesuai dengan filter pencarian.</Text>
            </View>
          ) : (
            filteredNilai.map((item, idx) => {
              const KKM = mapelKkm;
              const isSelesai = item.status === 'selesai';
              const isMengerjakan = item.status === 'mengerjakan' || item.status === 'dijeda';
              const isLulus = isSelesai && item.nilai_akhir !== null && Number(item.nilai_akhir) >= KKM;
              const isBelumTuntas = isSelesai && !isLulus;

              const cardStatusStyle = isLulus
                ? { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' }
                : isBelumTuntas
                ? { backgroundColor: '#fff1f2', borderColor: '#fecdd3' }
                : isMengerjakan
                ? { backgroundColor: '#fffbeb', borderColor: '#fde68a' }
                : { backgroundColor: '#ffffff', borderColor: '#e2e8f0' };

              return (
                <View key={item.siswa_id} style={[styles.nilaiCard, cardStatusStyle]}>
                  <View style={styles.nilaiCardHeader}>
                    <View
                      style={[
                        styles.idxBadge,
                        isLulus
                          ? { backgroundColor: '#d1fae5' }
                          : isBelumTuntas
                          ? { backgroundColor: '#ffe4e6' }
                          : isMengerjakan
                          ? { backgroundColor: '#fef3c7' }
                          : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.idxBadgeText,
                          isLulus
                            ? { color: '#065f46' }
                            : isBelumTuntas
                            ? { color: '#9f1239' }
                            : isMengerjakan
                            ? { color: '#92400e' }
                            : null,
                        ]}
                      >
                        {idx + 1}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.studentName}>{item.nama}</Text>
                      <Text style={styles.studentMeta}>
                        NISN: {item.nisn || item.nipd || '-'} • Kelas: {item.kelas || '-'}
                      </Text>
                      {isSelesai && (item.peringkat_rombel !== null || item.peringkat_angkatan !== null) && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 }}>
                          {item.peringkat_rombel !== null && (
                            <View
                              style={{
                                backgroundColor: '#fffbeb',
                                borderWidth: 1,
                                borderColor: '#fde68a',
                                borderRadius: 999,
                                paddingHorizontal: 8,
                                paddingVertical: 2,
                              }}
                            >
                              <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#b45309' }}>
                                #{item.peringkat_rombel} Rombel
                              </Text>
                            </View>
                          )}
                          {item.peringkat_angkatan !== null && (
                            <View
                              style={{
                                backgroundColor: '#eef2ff',
                                borderWidth: 1,
                                borderColor: '#c7d2fe',
                                borderRadius: 999,
                                paddingHorizontal: 8,
                                paddingVertical: 2,
                              }}
                            >
                              <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#3730a3' }}>
                                #{item.peringkat_angkatan} Angkatan {TINGKAT_ROMAN_LABEL[item.tingkat] || item.tingkat}
                              </Text>
                            </View>
                          )}
                        </View>
                      )}
                    </View>

                    {/* Final Score Badge */}
                    {isSelesai && item.nilai_akhir !== null ? (
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        <View
                          style={[
                            styles.scoreBadge,
                            isLulus
                              ? { backgroundColor: '#d1fae5', borderColor: '#6ee7b7' }
                              : { backgroundColor: '#ffe4e6', borderColor: '#fda4af' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.scoreBadgeText,
                              { color: isLulus ? '#065f46' : '#be123c' },
                            ]}
                          >
                            {Number(item.nilai_akhir).toFixed(1)}
                          </Text>
                        </View>
                        <Text
                          style={{
                            fontSize: 9.5,
                            fontWeight: '800',
                            color: isLulus ? '#047857' : '#be123c',
                            textTransform: 'uppercase',
                          }}
                        >
                          {isLulus ? 'Lulus' : 'Belum Tuntas'}
                        </Text>
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.statusBadge,
                          isMengerjakan
                            ? { backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d' }
                            : { backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#e2e8f0' }
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            isMengerjakan ? { color: '#92400e' } : { color: '#64748b' }
                          ]}
                        >
                          {isMengerjakan ? 'Sedang Ujian' : 'Belum Ujian'}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Sub breakdown: PG, Isian, Esai */}
                  {isSelesai && (
                    <View style={[styles.breakdownRow, { backgroundColor: 'rgba(255,255,255,0.78)' }]}>
                      <View style={styles.breakdownItem}>
                        <Text style={styles.breakdownLabel}>Skor PG</Text>
                        <Text style={styles.breakdownVal}>
                          {item.skor_pg !== null ? Number(item.skor_pg).toFixed(1) : '-'}
                        </Text>
                      </View>
                      <View style={styles.breakdownDivider} />
                      <View style={styles.breakdownItem}>
                        <Text style={styles.breakdownLabel}>Skor Isian</Text>
                        <Text style={styles.breakdownVal}>
                          {item.skor_isian !== null ? Number(item.skor_isian).toFixed(1) : '-'}
                        </Text>
                      </View>
                      <View style={styles.breakdownDivider} />
                      <View style={styles.breakdownItem}>
                        <Text style={styles.breakdownLabel}>Skor Esai</Text>
                        <Text style={styles.breakdownVal}>
                          {item.skor_esai !== null ? Number(item.skor_esai).toFixed(1) : '-'}
                        </Text>
                      </View>
                    </View>
                  )}

                  {/* Tombol Aksi Guru Mapel: Tinjau AI & Hitung Ulang Nilai Per Siswa */}
                  {(isSelesai || item.status === 'mengerjakan' || item.status === 'dijeda') && item.id && (
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                      <TouchableOpacity
                        style={[styles.tinjauBtn, { flex: 1, marginTop: 0, backgroundColor: 'rgba(255,255,255,0.9)' }]}
                        onPress={() => openReviewModal(item)}
                      >
                        <Sparkles size={14} color="#3740A1" />
                        <Text style={styles.tinjauBtnText}>Tinjau AI</Text>
                      </TouchableOpacity>

                      {isSelesai && !String(item.id).startsWith('draft_') && (
                        <TouchableOpacity
                          style={[
                            styles.tinjauBtn,
                            {
                              flex: 1,
                              marginTop: 0,
                              backgroundColor: '#eff6ff',
                              borderColor: '#bfdbfe',
                              opacity: recalculatingStudentId === item.id ? 0.6 : 1,
                            },
                          ]}
                          disabled={
                            recalculatingStudentId === item.id ||
                            isRecalculatingScores ||
                            isBulkAiRegrading
                          }
                          onPress={() => {
                            setSingleRecalcTarget(item);
                            setSkemaModalMode('single');
                            setSelectedRecalcScheme('bank');
                            setIsSkemaModalOpen(true);
                          }}
                        >
                          {recalculatingStudentId === item.id ? (
                            <ActivityIndicator size="small" color="#1d4ed8" />
                          ) : (
                            <RefreshCw size={13} color="#1d4ed8" />
                          )}
                          <Text style={[styles.tinjauBtnText, { color: '#1d4ed8' }]}>
                            {recalculatingStudentId === item.id ? 'Menghitung...' : 'Hitung Ulang'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Modal Review & Koreksi AI oleh Guru */}
      <Modal
        visible={isReviewModalOpen}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setIsReviewModalOpen(false)}
      >
        <View style={styles.modalContainer}>
          <LinearGradient colors={['#2a2c87', '#3b3e9e']} style={styles.modalHeader}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={18} color="#fde047" />
                  <Text style={styles.modalTitleText}>Koreksi & Verifikasi Nilai AI</Text>
                </View>
                <Text style={styles.modalSubText}>
                  Siswa: {selectedStudent?.nama} ({selectedStudent?.nisn || selectedStudent?.nipd || '-'}) • {selectedStudent?.kelas || '-'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setIsReviewModalOpen(false)}
              >
                <X size={20} color="#fff" />
              </TouchableOpacity>
            </View>
          </LinearGradient>

          {reviewLoading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color="#2a2c87" />
              <Text style={styles.loadingText}>Memuat lembar pengerjaan siswa...</Text>
            </View>
          ) : (
            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent}>
              {soalList.length === 0 ? (
                <View style={styles.emptyCard}>
                  <AlertCircle size={40} color="#94a3b8" />
                  <Text style={styles.emptyTitle}>Soal Ujian Belum Dibuat</Text>
                  <Text style={styles.emptySubtitle}>Tidak ada butir soal pada jadwal ujian ini.</Text>
                </View>
              ) : (() => {
                const evaluateIsBenar = (soal: any, ans: any) => {
                  const rawAns = ans?.jawaban_siswa;
                  const hasAns = rawAns !== undefined && rawAns !== null && String(rawAns).trim() !== '';
                  if (!hasAns) return false;
                  if (typeof ans?.is_benar === 'boolean') return ans.is_benar;
                  const jenis = normalizeJenisSoal(soal.jenis_soal);
                  if (jenis === 'pg') {
                    return String(rawAns).trim().toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
                  }
                  if (jenis === 'isian') {
                    return evaluateShortAnswer(String(rawAns), soal.kunci_jawaban, parseFloat(soal.bobot_nilai || 1)).isCorrect;
                  }
                  const bobot = parseFloat(soal.bobot_nilai || 1);
                  const sc = parseFloat(ans?.skor_final_guru ?? ans?.skor_ai ?? 0);
                  return sc >= bobot * 0.6;
                };

                const totalAnsweredCount = soalList.filter((s: any) => {
                  const a = studentAnswers.find((x: any) => Number(x.soal_id) === Number(s.id));
                  return a?.jawaban_siswa !== undefined && a?.jawaban_siswa !== null && String(a.jawaban_siswa).trim() !== '';
                }).length;
                const pgTotal = soalList.filter((s: any) => normalizeJenisSoal(s.jenis_soal) === 'pg').length;
                const isianTotal = soalList.filter((s: any) => normalizeJenisSoal(s.jenis_soal) === 'isian').length;
                const esaiTotal = soalList.filter((s: any) => normalizeJenisSoal(s.jenis_soal) === 'esai').length;
                const wrongOrEmptyTotal = soalList.filter((s: any) => {
                  const a = studentAnswers.find((x: any) => Number(x.soal_id) === Number(s.id));
                  return !evaluateIsBenar(s, a);
                }).length;

                const visibleSoals = soalList.filter((s: any) => {
                  const jenis = normalizeJenisSoal(s.jenis_soal);
                  if (reviewFilterTab === 'pg') return jenis === 'pg';
                  if (reviewFilterTab === 'isian') return jenis === 'isian';
                  if (reviewFilterTab === 'esai') return jenis === 'esai';
                  if (reviewFilterTab === 'wrong') {
                    const a = studentAnswers.find((x: any) => Number(x.soal_id) === Number(s.id));
                    return !evaluateIsBenar(s, a);
                  }
                  return true;
                });

                const filterTabs: Array<{ key: 'all' | 'pg' | 'isian' | 'esai' | 'wrong'; label: string }> = [
                  { key: 'all', label: `Semua (${soalList.length})` },
                  ...(pgTotal > 0 ? [{ key: 'pg' as const, label: `PG (${pgTotal})` }] : []),
                  ...(isianTotal > 0 ? [{ key: 'isian' as const, label: `Singkat (${isianTotal})` }] : []),
                  ...(esaiTotal > 0 ? [{ key: 'esai' as const, label: `Esai (${esaiTotal})` }] : []),
                  { key: 'wrong', label: `Salah/Kosong (${wrongOrEmptyTotal})` },
                ];

                return (
                  <View style={{ gap: 10 }}>
                    {/* Ringkasan & Filter Cepat */}
                    <View
                      style={{
                        backgroundColor: '#eef2ff',
                        borderWidth: 1,
                        borderColor: '#c7d2fe',
                        borderRadius: 12,
                        padding: 10,
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <View>
                          <Text style={{ fontSize: 12, fontWeight: '800', color: '#1e1b4b' }}>
                            Terjawab: {totalAnsweredCount} / {soalList.length} Butir
                          </Text>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#3730a3' }}>
                            Nilai Akhir: {selectedStudent?.nilai_akhir ?? 0}
                          </Text>
                        </View>
                        {(isianTotal > 0 || esaiTotal > 0) &&
                          selectedStudent?.id &&
                          !String(selectedStudent.id).startsWith('draft_') && (
                            <TouchableOpacity
                              onPress={handleRegradeStudentWithAI}
                              disabled={isAiRegradingStudent}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 5,
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderRadius: 8,
                                backgroundColor: '#6d28d9',
                                opacity: isAiRegradingStudent ? 0.6 : 1,
                              }}
                            >
                              {isAiRegradingStudent ? (
                                <ActivityIndicator size="small" color="#fff" />
                              ) : (
                                <Sparkles size={13} color="#fde047" />
                              )}
                              <Text style={{ fontSize: 11, fontWeight: '800', color: '#ffffff' }}>
                                {isAiRegradingStudent ? 'Mengoreksi AI...' : 'Koreksi Ulang AI'}
                              </Text>
                            </TouchableOpacity>
                          )}
                      </View>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        {filterTabs.map((tab) => {
                          const isActive = reviewFilterTab === tab.key;
                          return (
                            <TouchableOpacity
                              key={tab.key}
                              onPress={() => setReviewFilterTab(tab.key)}
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                                borderRadius: 8,
                                backgroundColor: isActive ? '#1E257F' : '#ffffff',
                                borderWidth: 1,
                                borderColor: isActive ? '#1E257F' : '#cbd5e1',
                              }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '700', color: isActive ? '#ffffff' : '#334155' }}>
                                {tab.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>

                    {visibleSoals.map((soal: any) => {
                      const ans = studentAnswers.find((a: any) => Number(a.soal_id) === Number(soal.id));
                      const currentScore = tempScores[soal.id] !== undefined ? tempScores[soal.id] : '0';
                      const userAns = ans?.jawaban_siswa;
                      const hasAnswered = userAns !== undefined && userAns !== null && String(userAns).trim() !== '';
                      const isBenarEval = evaluateIsBenar(soal, ans);
                      const jenis = normalizeJenisSoal(soal.jenis_soal);
                      const displayNo = soal.displayNomor || soal.nomor_urut;
                      const sectionBadge = soal.sectionCode ? `Bagian ${soal.sectionCode} • ${soal.sectionLabel}` : jenis.toUpperCase();

                      const opsiList = parseOpsiJawaban(soal.opsi_jawaban);
                      const normalizedUserChoice = String(userAns || '').trim().toUpperCase();
                      const normalizedKeyChoice = String(soal.kunci_jawaban || '').trim().toUpperCase();
                      const chosenOpsi = opsiList.find(
                        (o) => String(o.id).trim().toUpperCase() === normalizedUserChoice
                      );
                      const keyOpsi = opsiList.find(
                        (o) => String(o.id).trim().toUpperCase() === normalizedKeyChoice
                      );

                      const isPg = jenis === 'pg';
                      const isIsian = jenis === 'isian';
                      const isEsai = jenis === 'esai';
                      const studentWordCount = countPlainWords(userAns);

                      return (
                        <View key={soal.id} style={styles.modalSoalCard}>
                          {/* Soal Header */}
                          <View style={styles.modalSoalCardHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                              <View style={styles.modalSoalNumBadge}>
                                <Text style={styles.modalSoalNumText}>{displayNo}</Text>
                              </View>
                              <Text style={styles.modalSoalMetaText} numberOfLines={2}>
                                {sectionBadge} • Bobot: {soal.bobot_nilai}
                              </Text>
                            </View>
                            <View style={styles.modalScoreInputWrap}>
                              <Text style={styles.modalScoreInputLabel}>Skor:</Text>
                              <TextInput
                                style={styles.modalScoreInput}
                                keyboardType="numeric"
                                value={currentScore}
                                onChangeText={(text) =>
                                  setTempScores({ ...tempScores, [soal.id]: text })
                                }
                              />
                            </View>
                          </View>

                          {/* Question Text & Image */}
                          <CbtMobileMathText text={soal.pertanyaan || ''} style={styles.modalPertanyaanText} />
                          {soal.gambar_url ? (
                            <Image source={{ uri: soal.gambar_url }} style={styles.modalSoalImage} resizeMode="contain" />
                          ) : null}

                          {/* PG Question View: Langsung warnai hijau untuk kunci benar & merah untuk pilihan siswa yang salah */}
                          {isPg && (
                            <View style={{ gap: 6, marginTop: 6 }}>
                              {!hasAnswered && (
                                <Text style={styles.notAnsweredText}>(Siswa tidak menjawab)</Text>
                              )}
                              {opsiList.length > 0 ? (
                                opsiList.map((op) => {
                                  const opId = String(op.id).toUpperCase();
                                  const isPicked = hasAnswered && opId === normalizedUserChoice;
                                  const isKey = opId === normalizedKeyChoice;
                                  return (
                                    <View
                                      key={opId}
                                      style={{
                                        flexDirection: 'row',
                                        alignItems: 'flex-start',
                                        gap: 8,
                                        paddingHorizontal: 10,
                                        paddingVertical: 8,
                                        borderRadius: 10,
                                        borderWidth: isPicked || isKey ? 1.5 : 1,
                                        backgroundColor:
                                          isPicked && isKey
                                            ? '#dcfce7'
                                            : isPicked && !isKey
                                            ? '#fee2e2'
                                            : isKey
                                            ? '#ecfdf5'
                                            : '#ffffff',
                                        borderColor:
                                          isPicked && isKey
                                            ? '#16a34a'
                                            : isPicked && !isKey
                                            ? '#dc2626'
                                            : isKey
                                            ? '#4ade80'
                                            : '#e2e8f0',
                                      }}
                                    >
                                      <View
                                        style={{
                                          width: 22,
                                          height: 22,
                                          borderRadius: 6,
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          backgroundColor: isKey
                                            ? '#16a34a'
                                            : isPicked
                                            ? '#dc2626'
                                            : '#f1f5f9',
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 11,
                                            fontWeight: '800',
                                            color: isKey || isPicked ? '#ffffff' : '#475569',
                                          }}
                                        >
                                          {opId}
                                        </Text>
                                      </View>
                                      <View style={{ flex: 1, gap: 4 }}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                                          <View style={{ flex: 1 }}>
                                            <CbtMobileMathText
                                              text={op.text || '-'}
                                              style={{
                                                fontSize: 12.5,
                                                fontWeight: isPicked || isKey ? '700' : '500',
                                                color: isKey ? '#14532d' : isPicked ? '#7f1d1d' : '#1e293b',
                                              }}
                                              inline
                                            />
                                          </View>
                                          {isKey ? (
                                            <Text style={{ fontSize: 13, fontWeight: '900', color: '#15803d' }}>✓</Text>
                                          ) : isPicked ? (
                                            <Text style={{ fontSize: 13, fontWeight: '900', color: '#dc2626' }}>✗</Text>
                                          ) : null}
                                        </View>
                                        {op.gambar_url ? (
                                          <Image source={{ uri: op.gambar_url }} style={{ height: 70, borderRadius: 6 }} resizeMode="contain" />
                                        ) : null}
                                      </View>
                                    </View>
                                  );
                                })
                              ) : (
                                <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>
                                  Pilihan Siswa: {hasAnswered ? normalizedUserChoice : '-'} • Kunci: {normalizedKeyChoice || '-'}
                                </Text>
                              )}
                            </View>
                          )}

                          {/* Isian Question View */}
                          {isIsian && (
                            <View style={{ gap: 8, marginTop: 6 }}>
                              <View
                                style={[
                                  styles.answerBox,
                                  {
                                    backgroundColor: !hasAnswered ? '#fef2f2' : isBenarEval ? '#ecfdf5' : '#fef2f2',
                                    borderColor: !hasAnswered ? '#fecaca' : isBenarEval ? '#86efac' : '#fca5a5',
                                  },
                                ]}
                              >
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                                  <Text style={[styles.answerBoxLabel, { color: '#1e293b', marginBottom: 0 }]}>
                                    Jawaban yang Diketik Siswa:
                                  </Text>
                                  {hasAnswered && (
                                    <View style={[styles.badgePill, isBenarEval ? styles.badgeSuccess : styles.badgeDanger]}>
                                      <Text style={[styles.badgePillText, isBenarEval ? styles.badgeSuccessText : styles.badgeDangerText]}>
                                        {isBenarEval ? 'Benar ✓' : 'Salah ✗'}
                                      </Text>
                                    </View>
                                  )}
                                </View>
                                {hasAnswered ? (
                                  <View style={{ backgroundColor: '#fff', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#e2e8f0' }}>
                                    <Text style={[styles.answerValueText, { fontWeight: '800', color: isBenarEval ? '#15803d' : '#b91c1c' }]}>
                                      "{userAns}"
                                    </Text>
                                    <Text style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>({studentWordCount} kata)</Text>
                                  </View>
                                ) : (
                                  <Text style={styles.notAnsweredText}>(Siswa tidak menjawab)</Text>
                                )}
                              </View>
                              <View style={styles.keyBox}>
                                <Text style={styles.keyBoxLabel}>Kunci Jawaban Resmi:</Text>
                                <Text style={styles.keyValueText}>"{soal.kunci_jawaban || '-'}"</Text>
                              </View>
                              <View style={styles.aiEvalBox}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, flexWrap: 'wrap', gap: 4 }}>
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                    <Sparkles size={13} color="#7c3aed" />
                                    <Text style={styles.aiEvalBoxLabel}>Evaluasi Semantik AI (Jawaban Singkat):</Text>
                                  </View>
                                  {ans?.skor_ai !== null && ans?.skor_ai !== undefined && (
                                    <View style={styles.aiScoreBadge}>
                                      <Text style={styles.aiScoreBadgeText}>
                                        Rekomendasi AI: {ans.skor_ai} / {soal.bobot_nilai} Poin
                                      </Text>
                                    </View>
                                  )}
                                </View>
                                <Text style={styles.aiEvalText}>
                                  {ans?.feedback_ai ||
                                    (ans?.skor_ai !== null && ans?.skor_ai !== undefined
                                      ? `AI mengevaluasi kesesuaian makna jawaban singkat siswa dengan kunci resmi dan memberikan skor ${ans.skor_ai} poin.`
                                      : 'Belum ada evaluasi AI untuk jawaban ini. Ketuk "Koreksi Ulang AI" di atas untuk menilai dengan AI.')}
                                </Text>
                              </View>
                            </View>
                          )}

                          {/* Esai Question View */}
                          {isEsai && (
                            <View style={{ gap: 8, marginTop: 6 }}>
                              <View
                                style={[
                                  styles.answerBox,
                                  {
                                    backgroundColor: '#eef2ff',
                                    borderColor: '#a5b4fc',
                                    borderWidth: 1.5,
                                  },
                                ]}
                              >
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                  <Text style={[styles.answerBoxLabel, { color: '#1e1b4b', marginBottom: 0 }]}>
                                    Jawaban Uraian yang Diketik Siswa:
                                  </Text>
                                  {hasAnswered && (
                                    <View style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: '#c7d2fe', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#3730a3' }}>
                                        {studentWordCount} kata
                                      </Text>
                                    </View>
                                  )}
                                </View>
                                {hasAnswered ? (
                                  <View style={{ backgroundColor: '#fff', borderRadius: 8, padding: 10, borderWidth: 1, borderColor: '#e0e7ff' }}>
                                    <CbtMobileMathText text={String(userAns)} style={styles.esaiAnswerText} />
                                  </View>
                                ) : (
                                  <Text style={styles.notAnsweredText}>(Siswa tidak menjawab)</Text>
                                )}
                              </View>
                              {soal.rubrik_esai ? (
                                <View style={styles.rubrikBox}>
                                  <Text style={styles.rubrikBoxLabel}>Rubrik / Kunci Jawaban Resmi Guru:</Text>
                                  <CbtMobileMathText text={soal.rubrik_esai} style={styles.rubrikValueText} />
                                </View>
                              ) : null}
                              <View style={styles.aiEvalBox}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, flexWrap: 'wrap', gap: 4 }}>
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                    <Sparkles size={13} color="#7c3aed" />
                                    <Text style={styles.aiEvalBoxLabel}>Evaluasi Semantik Model AI:</Text>
                                  </View>
                                  {ans?.skor_ai !== null && ans?.skor_ai !== undefined && (
                                    <View style={styles.aiScoreBadge}>
                                      <Text style={styles.aiScoreBadgeText}>
                                        Rekomendasi AI: {ans.skor_ai} / {soal.bobot_nilai} Poin
                                      </Text>
                                    </View>
                                  )}
                                </View>
                                <Text style={styles.aiEvalText}>
                                  {ans?.feedback_ai ||
                                    (ans?.skor_ai !== null && ans?.skor_ai !== undefined
                                      ? `Model AI mengevaluasi kesesuaian uraian siswa dengan kata kunci rubrik dan merekomendasikan skor ${ans.skor_ai} poin.`
                                      : 'Belum ada evaluasi AI untuk jawaban ini.')}
                                </Text>
                              </View>
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>
                );
              })()}
            </ScrollView>
          )}

          {/* Bottom Actions */}
          <View style={styles.modalBottomBar}>
            <TouchableOpacity
              style={styles.modalCancelBtn}
              onPress={() => setIsReviewModalOpen(false)}
            >
              <Text style={styles.modalCancelBtnText}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalSaveBtn}
              onPress={handleSaveGuruReview}
              disabled={savingScores}
            >
              {savingScores ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Save size={16} color="#fff" />
                  <Text style={styles.modalSaveBtnText}>Simpan Penilaian</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal Dropdown Filter Kelas / Angkatan */}
      <Modal
        visible={isKelasPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsKelasPickerOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'flex-end' }}>
          <View
            style={{
              backgroundColor: '#ffffff',
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: 18,
              paddingBottom: Math.max(insets.bottom, 16) + 12,
              maxHeight: '75%',
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>
                Pilih Filter Kelas
              </Text>
              <TouchableOpacity onPress={() => setIsKelasPickerOpen(false)} style={{ padding: 4 }}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ gap: 8 }}>
              <TouchableOpacity
                onPress={() => {
                  setSelectedKelasFilter('all');
                  setIsKelasPickerOpen(false);
                }}
                style={{
                  padding: 12,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: selectedKelasFilter === 'all' ? '#1E257F' : '#e2e8f0',
                  backgroundColor: selectedKelasFilter === 'all' ? '#eef2ff' : '#f8fafc',
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: selectedKelasFilter === 'all' ? '#1E257F' : '#1e293b' }}>
                  Semua Kelas ({nilaiList.length})
                </Text>
                {selectedKelasFilter === 'all' && <Check size={16} color="#1E257F" />}
              </TouchableOpacity>

              {rombelFilterOptions.map((r) => {
                const active = selectedKelasFilter === r.id;
                return (
                  <TouchableOpacity
                    key={r.id}
                    onPress={() => {
                      setSelectedKelasFilter(r.id);
                      setIsKelasPickerOpen(false);
                    }}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      borderWidth: 1.5,
                      borderColor: active ? '#1E257F' : '#e2e8f0',
                      backgroundColor: active ? '#eef2ff' : '#f8fafc',
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: active ? '#1E257F' : '#1e293b' }}>
                      {r.nama_kelas} ({r.count})
                    </Text>
                    {active && <Check size={16} color="#1E257F" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal Pilihan Skema Konversi (dipakai oleh Hitung Ulang Nilai & Koreksi AI Massal) */}
      <Modal
        visible={isSkemaModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsSkemaModalOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.55)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ backgroundColor: '#ffffff', borderRadius: 20, padding: 20, width: '100%', maxWidth: 380, gap: 12 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: '#0f172a' }}>
              {skemaModalMode === 'ai'
                ? 'Koreksi AI Massal & Skema Nilai'
                : skemaModalMode === 'single'
                ? 'Hitung Ulang Nilai Siswa'
                : 'Terapkan Skema & Hitung Ulang Nilai'}
            </Text>
            <View
              style={{
                backgroundColor: skemaModalMode === 'ai' ? '#eef2ff' : '#eff6ff',
                borderWidth: 1,
                borderColor: skemaModalMode === 'ai' ? '#c7d2fe' : '#bfdbfe',
                borderRadius: 10,
                padding: 10,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: skemaModalMode === 'ai' ? '#312e81' : '#1e3a8a' }}>
                {skemaModalMode === 'single'
                  ? `Siswa: ${singleRecalcTarget?.nama || '-'} (${singleRecalcTarget?.kelas || '-'}) • Nilai: ${singleRecalcTarget?.nilai_akhir !== null && singleRecalcTarget?.nilai_akhir !== undefined ? Number(singleRecalcTarget.nilai_akhir).toFixed(1) : '0'} • KKM: ${mapelKkm}`
                  : `Cakupan: ${getActiveKelasFilterLabel()} (${finishedInScopeCount} siswa selesai) • KKM Mapel: ${mapelKkm}`}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: '#475569', lineHeight: 18 }}>
              {skemaModalMode === 'ai'
                ? 'AI Semantik akan menilai ulang Jawaban Singkat & Esai sesuai filter kelas aktif (skor manual guru tetap aman), lalu menerapkan skema nilai berikut:'
                : skemaModalMode === 'single'
                ? 'Hitung ulang Nilai Akhir khusus untuk siswa ini saja (mis. pasca remedial) tanpa mengubah skema Bank Soal maupun nilai siswa lain.'
                : 'Hitung ulang Nilai Akhir siswa selesai sesuai filter kelas aktif tanpa memanggil ulang AI dan tanpa mengubah koreksi manual guru.'}
            </Text>

            <View style={{ gap: 8 }}>
              {[
                { key: 'bank' as const, title: 'Sesuai Bank Soal (Otomatis)', desc: 'Mengikuti pengaturan skema pada Bank Soal masing-masing kelas.' },
                { key: 'asli' as const, title: 'Nilai Asli (0–100)', desc: 'Skor murni tanpa penyesuaian lantai nilai.' },
                {
                  key: 'kompres' as const,
                  title: `Kompres (${getCbtKompresFloor(mapelKkm)}–100)`,
                  desc: `Nilai mentah 0 menjadi ${getCbtKompresFloor(mapelKkm)} (KKM - 10), benar semua tetap 100.`,
                },
                {
                  key: 'kkm' as const,
                  title: `Di atas KKM (${mapelKkm}–100)`,
                  desc: `Nilai mentah 0 menjadi ${mapelKkm} (batas tuntas KKM), benar semua tetap 100.`,
                },
              ].map((opt) => {
                const active = selectedRecalcScheme === opt.key;
                const accentBorder = skemaModalMode === 'ai' ? '#6d28d9' : '#2563eb';
                const accentBg = skemaModalMode === 'ai' ? '#f5f3ff' : '#eff6ff';
                const accentText = skemaModalMode === 'ai' ? '#5b21b6' : '#1d4ed8';
                return (
                  <TouchableOpacity
                    key={opt.key}
                    onPress={() => setSelectedRecalcScheme(opt.key)}
                    style={{
                      borderWidth: 1.5,
                      borderColor: active ? accentBorder : '#e2e8f0',
                      backgroundColor: active ? accentBg : '#f8fafc',
                      borderRadius: 12,
                      padding: 10,
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: active ? accentText : '#0f172a' }}>
                      {opt.title}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{opt.desc}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <TouchableOpacity
                onPress={() => setIsSkemaModalOpen(false)}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: '#f1f5f9', alignItems: 'center' }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#475569' }}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  if (skemaModalMode === 'ai') {
                    const targetFinished = nilaiList.filter(
                      (s) =>
                        s.status === 'selesai' &&
                        s.id &&
                        !String(s.id).startsWith('draft_') &&
                        matchesKelasFilter(s, selectedKelasFilter)
                    );
                    runBulkRegradeAllWithAI(targetFinished, selectedRecalcScheme);
                  } else if (skemaModalMode === 'single') {
                    handleRecalculateSingleStudentScore(singleRecalcTarget, selectedRecalcScheme);
                  } else {
                    handleRecalculateScoresByScheme(selectedRecalcScheme);
                  }
                }}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 12,
                  backgroundColor: skemaModalMode === 'ai' ? '#6d28d9' : '#2563eb',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#ffffff' }}>
                  {skemaModalMode === 'ai' ? 'Mulai Koreksi AI' : 'Hitung Ulang'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Overlay Progress Koreksi AI Massal */}
      <Modal visible={isBulkAiRegrading} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.55)', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#ffffff', borderRadius: 20, padding: 22, width: '100%', maxWidth: 340, alignItems: 'center', gap: 10 }}>
            <ActivityIndicator size="large" color="#6d28d9" />
            <Text style={{ fontSize: 15, fontWeight: '800', color: '#1e1b4b', textAlign: 'center' }}>
              Koreksi AI Semantik Berjalan
            </Text>
            <Text style={{ fontSize: 12, color: '#475569', textAlign: 'center', lineHeight: 18 }}>
              {bulkAiProgressText || 'Menganalisis kesesuaian makna Jawaban Singkat & Esai siswa...'}
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    paddingTop: Platform.OS === 'ios' ? 52 : 44,
    paddingBottom: 20,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 4,
    marginLeft: 42,
  },
  jadwalChipsBar: {
    backgroundColor: '#fff',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  jadwalChipsScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  jadwalChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
  },
  jadwalChipActive: {
    backgroundColor: '#2a2c87',
  },
  jadwalChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  jadwalChipTextActive: {
    color: '#fff',
  },
  kpiRow: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 4,
  },
  kpiLabel: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#1e293b',
    paddingVertical: 8,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16a34a',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  exportBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
    color: '#64748b',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 10,
    paddingBottom: 32,
  },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    marginTop: 40,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e293b',
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
  },
  nilaiCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  nilaiCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  idxBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  idxBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
  },
  studentName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  studentMeta: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  scoreBadge: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#86efac',
  },
  scoreBadgeText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#15803d',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    paddingVertical: 8,
    marginTop: 10,
  },
  breakdownItem: {
    flex: 1,
    alignItems: 'center',
  },
  breakdownLabel: {
    fontSize: 10,
    color: '#64748b',
  },
  breakdownVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
    marginTop: 2,
  },
  breakdownDivider: {
    width: 1,
    height: 20,
    backgroundColor: '#e2e8f0',
  },
  tinjauBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 8,
    paddingVertical: 7,
    marginTop: 10,
  },
  tinjauBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#3740A1',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  modalHeader: {
    paddingTop: Platform.OS === 'ios' ? 52 : 44,
    paddingBottom: 16,
    paddingHorizontal: 16,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  modalTitleText: {
    fontSize: 17,
    fontWeight: '800',
    color: '#fff',
  },
  modalSubText: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.85)',
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  modalScroll: {
    flex: 1,
  },
  modalScrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 30,
  },
  modalSoalCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  modalSoalCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    paddingBottom: 8,
  },
  modalSoalNumBadge: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#2a2c87',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSoalNumText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#fff',
  },
  modalSoalMetaText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  modalScoreInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  modalScoreInputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  modalScoreInput: {
    width: 50,
    backgroundColor: '#fff',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingVertical: 2,
    paddingHorizontal: 6,
    fontSize: 12,
    fontWeight: '800',
    color: '#2a2c87',
    textAlign: 'center',
  },
  modalPertanyaanText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
    lineHeight: 19,
  },
  modalSoalImage: {
    width: '100%',
    height: 160,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
  },
  answerBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4,
  },
  answerBoxLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  answerValueText: {
    fontSize: 12,
    color: '#1e293b',
    fontWeight: '600',
  },
  notAnsweredText: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#dc2626',
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  badgeSuccess: {
    backgroundColor: '#dcfce7',
  },
  badgeSuccessText: {
    color: '#15803d',
  },
  badgeDanger: {
    backgroundColor: '#fee2e2',
  },
  badgeDangerText: {
    color: '#b91c1c',
  },
  keyBox: {
    backgroundColor: '#f0fdf4',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    gap: 2,
  },
  keyBoxLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#166534',
    textTransform: 'uppercase',
  },
  keyValueText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#14532d',
  },
  rubrikBox: {
    backgroundColor: '#eff6ff',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    gap: 2,
  },
  rubrikBoxLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#1e40af',
    textTransform: 'uppercase',
  },
  rubrikValueText: {
    fontSize: 11,
    color: '#1e3a8a',
    lineHeight: 16,
  },
  aiEvalBox: {
    backgroundColor: '#faf5ff',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e9d5ff',
    gap: 3,
  },
  aiEvalBoxLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6b21a8',
    textTransform: 'uppercase',
  },
  aiScoreBadge: {
    backgroundColor: '#f3e8ff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  aiScoreBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6b21a8',
  },
  aiEvalText: {
    fontSize: 11,
    color: '#581c87',
    lineHeight: 16,
  },
  esaiAnswerText: {
    fontSize: 12,
    color: '#1e293b',
    lineHeight: 18,
    backgroundColor: '#fff',
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  modalBottomBar: {
    flexDirection: 'row',
    padding: 14,
    gap: 10,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
  },
  modalSaveBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#2a2c87',
  },
  modalSaveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
});
