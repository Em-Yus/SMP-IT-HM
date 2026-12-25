import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../services/supabaseClient';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import {
  Award, ArrowLeft, Download, CheckCircle2, AlertCircle, Edit3,
  BarChart3, Users, Star, Brain, Check, RefreshCw, Printer,
  Filter, ArrowUpDown, Clock, RotateCcw, UserCheck, AlertTriangle, Sparkles, SlidersHorizontal, Search
} from 'lucide-react';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import {
  calculatePsychometrics,
  evaluateShortAnswer,
  evaluateAnswersBatchWithAI,
} from '../../services/cbt/aiGradingService';
import {
  calculateCbtFinalScore,
  resolveCbtSkemaKonversi,
  DEFAULT_CBT_KKM,
  fetchMapelKkm,
  getCbtKompresFloor,
  getSkemaKonversiLabel,
} from '../../services/cbt/scoringService';
import CbtMathRenderer from '../../components/cbt/CbtMathRenderer';
import {
  groupAndNormalizeSoalList,
  countPlainWords,
  normalizeJenisSoal,
} from '../../utils/cbtSoalGroupingHelper';
import { autoFinalizeExpiredCbtSessions } from '../../services/cbt/cbtAutoFinalizeService';
import {
  extractRemedialBaseScore,
  countAnsweredQuestions,
  computeMinRegularPassingScoreFromRows,
  fetchMinRegularPassingScore,
  fetchRegularPassingContextForJadwals,
  applyRemedialSusulanScoreRule,
} from '../../utils/cbtRemedialSusulanHelper';

const ROMAN_TINGKAT_MAP = { VII: '7', VIII: '8', IX: '9' };
const TINGKAT_ROMAN_LABEL = { '7': 'VII', '8': 'VIII', '9': 'IX' };

function resolveTingkatAngkatan(kelasObj, kelasNama) {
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

function assignCompetitionRanks(items, fieldName) {
  const finished = items
    .filter((x) => x.status === 'selesai')
    .sort((a, b) => {
      const diff = Math.round((b.nilai_akhir || 0) * 100) - Math.round((a.nilai_akhir || 0) * 100);
      if (diff !== 0) return diff;
      return String(a.data_siswa?.nama_lengkap || '').localeCompare(
        String(b.data_siswa?.nama_lengkap || '')
      );
    });

  let prevScoreKey = null;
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

export default function CbtLegerNilai() {
  const { jadwalId } = useParams();
  const [searchParams] = useSearchParams();
  const queryKelasId = searchParams.get('kelasId');
  const navigate = useNavigate();
  const stickyHeaderRef = useStickyPageHeader();

  const [jadwal, setJadwal] = useState(null);
  const [searchSiswa, setSearchSiswa] = useState('');
  const [sesiList, setSesiList] = useState([]);
  const [soalList, setSoalList] = useState([]);
  const [jawabanList, setJawabanList] = useState([]);
  const [psychometrics, setPsychometrics] = useState([]);
  const [kelasList, setKelasList] = useState([]);
  const [ruangList, setRuangList] = useState([]);
  const [bankSkemaById, setBankSkemaById] = useState({});
  const [isRecalculatingScores, setIsRecalculatingScores] = useState(false);
  const [recalculatingStudentId, setRecalculatingStudentId] = useState(null);

  const [activeTab, setActiveTab] = useState('leger'); // 'leger' | 'analisis'
  const [loading, setLoading] = useState(true);

  // Filter & Urutan
  const [selectedKelasTab, setSelectedKelasTab] = useState(() => queryKelasId || 'all');
  const [filterRuang, setFilterRuang] = useState('');
  const [filterStatus, setFilterStatus] = useState(''); // '' | 'lulus' | 'belum_tuntas' | 'belum_mulai'
  const [sortBy, setSortBy] = useState('nilai_desc'); // 'nilai_desc' | 'peringkat_rombel_asc' | 'peringkat_rombel_desc' | 'peringkat_angkatan_asc' | 'peringkat_angkatan_desc' | 'nipd_asc' | 'nipd_desc' | 'nama_asc' | 'nama_desc' | 'ruang_asc'
  const [toggleRanking, setToggleRanking] = useState(true);

  const [mapelKkm, setMapelKkm] = useState(DEFAULT_CBT_KKM);
  const KKM = mapelKkm;

  // Modal Review & Koreksi AI oleh Guru
  const [selectedStudentAnswers, setSelectedStudentAnswers] = useState(null);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewFilterTab, setReviewFilterTab] = useState('all'); // 'all' | 'pg' | 'isian' | 'esai' | 'wrong'
  const [tempScores, setTempScores] = useState({});
  const [isAiRegradingStudent, setIsAiRegradingStudent] = useState(false);
  const [isBulkAiRegrading, setIsBulkAiRegrading] = useState(false);
  const [bulkAiProgressText, setBulkAiProgressText] = useState('');

  useEffect(() => {
    fetchLegerData();
  }, [jadwalId]);

  const fetchLegerData = async () => {
    setLoading(true);
    try {
      // Selesaikan otomatis sesi pada jadwal ini yang sudah melewati batas waktu
      await autoFinalizeExpiredCbtSessions(supabase, { jadwalId });

      // 1. Ambil jadwal
      const { data: jData, error: jErr } = await supabase
        .from('cbt_jadwal_ujian')
        .select(`
          *,
          data_kelas(id, nama_kelas),
          data_mapel(nama_mapel),
          data_ruang(id, nama_ruang),
          guru_pengampu:data_guru!cbt_jadwal_ujian_guru_id_fkey(nama),
          cbt_bank_soal(id, total_soal, skema_konversi)
        `)
        .eq('id', jadwalId)
        .single();

      if (jErr) throw jErr;
      setJadwal(jData);

      // Ambil daftar kelas, ruang, bank soal mapel, & KKM akademik mapel secara paralel
      const [kRes, rRes, bRes, fetchedKkm] = await Promise.all([
        supabase.from('data_kelas').select('id, nama_kelas, tingkat').order('nama_kelas'),
        supabase.from('data_ruang').select('id, nama_ruang').order('nama_ruang'),
        jData.mapel_id
          ? supabase
            .from('cbt_bank_soal')
            .select('id, tingkat_kelas, skema_konversi')
            .eq('mapel_id', jData.mapel_id)
            .order('id', { ascending: false })
          : Promise.resolve({ data: [] }),
        fetchMapelKkm(supabase, jData.mapel_id, DEFAULT_CBT_KKM),
      ]);
      const activeKkm = fetchedKkm;
      setMapelKkm(activeKkm);
      const allKelas = kRes.data || [];
      const allRuang = rRes.data || [];
      if (kRes.data) setKelasList(kRes.data);
      if (rRes.data) setRuangList(rRes.data);
      const nextBankMap = {};
      if (jData.cbt_bank_soal?.id) {
        nextBankMap[Number(jData.cbt_bank_soal.id)] = jData.cbt_bank_soal;
      }
      (bRes?.data || []).forEach((b) => {
        if (b?.id) nextBankMap[Number(b.id)] = b;
      });
      setBankSkemaById(nextBankMap);

      // 2. Ambil butir soal
      let sData = [];
      let targetBankId = jData.bank_soal_id;
      if (!targetBankId && jData.mapel_id) {
        const { data: qBank } = await supabase
          .from('cbt_bank_soal')
          .select('id')
          .eq('mapel_id', jData.mapel_id)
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
          .order('nomor_urut');
        sData = qSoal || [];
      }
      setSoalList(sData);

      // 3. Ambil seluruh sesi siswa yang sudah ada di cbt_sesi_siswa
      const { data: sList, error: sErr } = await supabase
        .from('cbt_sesi_siswa')
        .select(`
          *,
          data_siswa(id, nama, nisn, nipd, kelas, status_keaktifan)
        `)
        .eq('jadwal_id', jadwalId);

      if (sErr) throw sErr;

      // 4. Ambil alokasi ruangan siswa di cbt_peserta_ruang jika ada
      let { data: prList } = await supabase
        .from('cbt_peserta_ruang')
        .select('siswa_id, ruang_id, nomor_meja, data_ruang(nama_ruang)')
        .eq('jadwal_id', jadwalId);

      if (!prList || prList.length === 0) {
        const { data: latestPR } = await supabase
          .from('cbt_peserta_ruang')
          .select('jadwal_id')
          .order('id', { ascending: false })
          .limit(1);
        if (latestPR && latestPR.length > 0) {
          const { data: fbPR } = await supabase
            .from('cbt_peserta_ruang')
            .select('siswa_id, ruang_id, nomor_meja, data_ruang(nama_ruang)')
            .eq('jadwal_id', latestPR[0].jadwal_id);
          if (fbPR && fbPR.length > 0) prList = fbPR;
        }
      }

      const prMap = new Map();
      (prList || []).forEach(pr => prMap.set(Number(pr.siswa_id), pr));

      // 5. Kumpulkan siswa: Masukkan semua yang sudah ikut ujian, ditambah siswa sekelas/alokasi (Hanya yang Aktif)
      const studentMap = new Map();

      // Prioritas 1: Masukkan semua siswa yang memiliki sesi nilai dan berstatus aktif
      (sList || []).forEach((s) => {
        if (s.data_siswa && (s.data_siswa.status_keaktifan || '').trim().toLowerCase() === 'aktif' && s.data_siswa.kelas !== 'Calon Siswa') {
          studentMap.set(Number(s.siswa_id), s.data_siswa);
        }
      });

      // Prioritas 2: Siswa dari kelas target atau alokasi ruang yang belum mulai ujian (Hanya yang Aktif)
      if (jData.kelas_id) {
        const kObj = allKelas.find(k => Number(k.id) === Number(jData.kelas_id));
        const targetKelasNama = kObj?.nama_kelas;
        if (targetKelasNama) {
          const { data: siswaKls } = await supabase
            .from('data_siswa')
            .select('id, nama, nisn, nipd, kelas, status_keaktifan')
            .eq('status_keaktifan', 'Aktif')
            .neq('kelas', 'Calon Siswa')
            .eq('kelas', targetKelasNama)
            .order('nama');
          (siswaKls || []).forEach(sw => {
            if (!studentMap.has(Number(sw.id))) {
              studentMap.set(Number(sw.id), sw);
            }
          });
        }
      } else if (prList && prList.length > 0) {
        const enrolledSiswaIds = prList.map(pr => Number(pr.siswa_id)).filter(Boolean);
        if (enrolledSiswaIds.length > 0) {
          const { data: enrolledStudents } = await supabase
            .from('data_siswa')
            .select('id, nama, nisn, nipd, kelas, status_keaktifan')
            .eq('status_keaktifan', 'Aktif')
            .neq('kelas', 'Calon Siswa')
            .in('id', enrolledSiswaIds)
            .order('nama');
          (enrolledStudents || []).forEach(sw => {
            if (!studentMap.has(Number(sw.id))) {
              studentMap.set(Number(sw.id), sw);
            }
          });
        }
      } else if (studentMap.size > 0) {
        // Ambil juga teman sekelas dari siswa yang sudah mulai/selesai ujian (Hanya yang Aktif)
        const classesInSessions = Array.from(new Set(Array.from(studentMap.values()).map(s => s.kelas).filter(Boolean)));
        if (classesInSessions.length > 0) {
          const { data: classmates } = await supabase
            .from('data_siswa')
            .select('id, nama, nisn, nipd, kelas, status_keaktifan')
            .eq('status_keaktifan', 'Aktif')
            .neq('kelas', 'Calon Siswa')
            .in('kelas', classesInSessions)
            .order('nama');
          (classmates || []).forEach(sw => {
            if (!studentMap.has(Number(sw.id))) {
              studentMap.set(Number(sw.id), sw);
            }
          });
        }
      }

      const sesiMap = new Map();
      (sList || []).forEach((s) => sesiMap.set(Number(s.siswa_id), s));

      // Gabungkan siswa dengan sesi pengerjaannya
      const mergedList = Array.from(studentMap.values()).map((siswa) => {
        const s = sesiMap.get(Number(siswa.id));
        const nilai = s?.nilai_akhir !== null && s?.nilai_akhir !== undefined ? parseFloat(s.nilai_akhir) : 0;
        const statusSesi = s?.status || 'belum_mulai';

        let statusKelulusan = 'belum_mulai';
        if (statusSesi === 'selesai') {
          statusKelulusan = nilai >= activeKkm ? 'lulus' : 'belum_tuntas';
        } else if (statusSesi === 'mengerjakan' || statusSesi === 'dijeda') {
          statusKelulusan = 'mengerjakan';
        } else {
          statusKelulusan = 'belum_mulai';
        }

        const pr = prMap.get(Number(siswa.id));
        const ruangNama = pr?.data_ruang?.nama_ruang || jData?.data_ruang?.nama_ruang || 'Lab CBT';
        const ruangId = pr?.ruang_id || jData?.ruang_id;

        const kObj = allKelas.find(k => (k.nama_kelas || '').trim().toLowerCase() === (siswa.kelas || '').trim().toLowerCase());
        const kelasId = kObj?.id ? String(kObj.id) : (siswa.kelas || 'all');
        const kelasNama = siswa.kelas || kObj?.nama_kelas || 'Kelas';
        const tingkat = resolveTingkatAngkatan(kObj, kelasNama);

        return {
          id: s?.id || `draft_${siswa.id}`,
          siswa_id: siswa.id,
          data_siswa: {
            ...siswa,
            nama_lengkap: siswa.nama || siswa.nama_lengkap,
          },
          nilai_akhir: nilai,
          skor_pg: s?.skor_pg ? parseFloat(s.skor_pg) : 0,
          skor_isian: s?.skor_isian ? parseFloat(s.skor_isian) : 0,
          skor_esai: s?.skor_esai ? parseFloat(s.skor_esai) : 0,
          status: statusSesi,
          status_kelulusan: statusKelulusan,
          is_remedial: Boolean(s?.is_remedial),
          is_susulan: Boolean(s?.is_susulan),
          catatan_pengawas: s?.catatan_pengawas || null,
          total_pelanggaran: s?.total_pelanggaran || 0,
          ruang_nama: ruangNama,
          ruang_id: ruangId,
          kelas_nama: kelasNama,
          kelas_id: kelasId,
          tingkat,
          peringkat_rombel: null,
          peringkat_angkatan: null,
          has_multi_rombel_angkatan: false,
        };
      });

      // Hitung jumlah rombel unik per angkatan (tingkat) untuk menentukan apakah Peringkat Angkatan berlaku
      const rombelSetByTingkat = new Map();
      mergedList.forEach((item) => {
        if (!item.tingkat) return;
        const rombelKey = String(item.kelas_id || item.kelas_nama || '').trim().toLowerCase();
        if (!rombelKey) return;
        if (!rombelSetByTingkat.has(item.tingkat)) rombelSetByTingkat.set(item.tingkat, new Set());
        rombelSetByTingkat.get(item.tingkat).add(rombelKey);
      });

      // 1) Peringkat Rombel (per rombel, competition ranking #1, #1, #3; hanya siswa selesai)
      const byRombel = new Map();
      mergedList.forEach((item) => {
        const rombelKey = String(item.kelas_id || item.kelas_nama || 'default').trim().toLowerCase();
        if (!byRombel.has(rombelKey)) byRombel.set(rombelKey, []);
        byRombel.get(rombelKey).push(item);
      });
      byRombel.forEach((group) => assignCompetitionRanks(group, 'peringkat_rombel'));

      // 2) Peringkat Angkatan (per tingkat, khusus angkatan yang punya > 1 rombel; hanya siswa selesai)
      const byTingkat = new Map();
      mergedList.forEach((item) => {
        if (!item.tingkat) return;
        const isMulti = (rombelSetByTingkat.get(item.tingkat)?.size || 0) > 1;
        item.has_multi_rombel_angkatan = isMulti;
        if (!isMulti) return;
        if (!byTingkat.has(item.tingkat)) byTingkat.set(item.tingkat, []);
        byTingkat.get(item.tingkat).push(item);
      });
      byTingkat.forEach((group) => assignCompetitionRanks(group, 'peringkat_angkatan'));

      // Urutan awal berdasar status selesai & nilai_akhir tertinggi
      const sortedInitial = [...mergedList].sort((a, b) => {
        const aDone = a.status === 'selesai' ? 1 : 0;
        const bDone = b.status === 'selesai' ? 1 : 0;
        if (bDone !== aDone) return bDone - aDone;
        const diff = (b.nilai_akhir || 0) - (a.nilai_akhir || 0);
        if (diff !== 0) return diff;
        return String(a.data_siswa?.nama_lengkap || '').localeCompare(
          String(b.data_siswa?.nama_lengkap || '')
        );
      });

      setSesiList(sortedInitial);

      // 6. Ambil jawaban siswa untuk analisis (di-chunk per 20 sesi agar tidak terpotong batas 1.000 baris default Supabase)
      const sesiIds = (sList || []).map((s) => s.id).filter(Boolean);
      let allAnswers = [];
      if (sesiIds.length > 0) {
        const CHUNK_SIZE = 20;
        for (let i = 0; i < sesiIds.length; i += CHUNK_SIZE) {
          const idChunk = sesiIds.slice(i, i + CHUNK_SIZE);
          const { data: aData } = await supabase
            .from('cbt_jawaban_siswa')
            .select('*')
            .in('sesi_id', idChunk);
          if (aData && aData.length > 0) {
            allAnswers.push(...aData);
          }
        }
      }
      setJawabanList(allAnswers);

      // 7. Hitung Psikometrik
      const psycho = calculatePsychometrics({
        soals: sData || [],
        sessions: sList || [],
        answers: allAnswers,
      });
      setPsychometrics(psycho);
    } catch (err) {
      console.error('Error fetching leger data:', err);
      Swal.fire('Error', err.message || 'Gagal memuat leger nilai.', 'error');
    } finally {
      setLoading(false);
    }
  };



  // Modal Review Jawaban Siswa (selalu muat jawaban segar & paket soal aktual siswa agar 100% sinkron lintas tingkat kelas)
  const openReviewModal = async (sesi) => {
    setReviewFilterTab('all');
    setIsReviewModalOpen(true);
    setReviewLoading(true);
    setSelectedStudentAnswers({
      sesi,
      siswa: sesi.data_siswa,
      answers: [],
      soals: [],
    });

    try {
      // 1. Selalu ambil seluruh jawaban siswa segar dari database untuk sesi ini (anti-terpotong limit 1000 baris)
      let studentAnswers = [];
      if (sesi.id && !String(sesi.id).startsWith('draft_')) {
        const { data: freshAns, error: ansErr } = await supabase
          .from('cbt_jawaban_siswa')
          .select('*')
          .eq('sesi_id', sesi.id);
        if (!ansErr && Array.isArray(freshAns)) {
          studentAnswers = freshAns;
        }
      }
      if (studentAnswers.length === 0 && sesi.id && !String(sesi.id).startsWith('draft_')) {
        studentAnswers = jawabanList.filter((a) => Number(a.sesi_id) === Number(sesi.id));
      }

      // 2. Muat butir soal AKTUAL yang dikerjakan oleh siswa ini (prioritas dari soal_id di cbt_jawaban_siswa)
      let reviewSoals = [];
      const answeredSoalIds = Array.from(
        new Set(
          studentAnswers
            .map((a) => Number(a.soal_id))
            .filter((id) => !Number.isNaN(id) && id > 0)
        )
      );

      if (answeredSoalIds.length > 0) {
        const { data: answeredSoalRows } = await supabase
          .from('cbt_soal')
          .select('*')
          .in('id', answeredSoalIds);

        const bankIds = Array.from(
          new Set((answeredSoalRows || []).map((r) => Number(r.bank_soal_id)).filter(Boolean))
        );

        if (bankIds.length > 0) {
          const { data: fullBankSoals } = await supabase
            .from('cbt_soal')
            .select('*')
            .in('bank_soal_id', bankIds)
            .order('nomor_urut', { ascending: true })
            .order('id', { ascending: true });

          const byId = new Map();
          (fullBankSoals || []).forEach((item) => byId.set(Number(item.id), item));
          (answeredSoalRows || []).forEach((item) => {
            if (!byId.has(Number(item.id))) byId.set(Number(item.id), item);
          });
          reviewSoals = Array.from(byId.values());
        } else {
          reviewSoals = answeredSoalRows || [];
        }
      }

      // Fallback bila siswa belum memiliki baris jawaban: cocokkan bank soal berdasarkan tingkat kelas siswa
      if (reviewSoals.length === 0) {
        const kelasStr = String(sesi.kelas_nama || sesi.data_siswa?.kelas || '');
        const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
        const tingkatMap = { VII: '7', VIII: '8', IX: '9' };
        const tingkatSiswa = tingkatMatch
          ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
          : '';

        let matchedBankId = null;
        if (jadwal?.mapel_id && tingkatSiswa) {
          const { data: gradeBank } = await supabase
            .from('cbt_bank_soal')
            .select('id')
            .eq('mapel_id', jadwal.mapel_id)
            .or(`tingkat_kelas.eq.${tingkatSiswa},tingkat_kelas.eq.Semua`)
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (gradeBank?.id) matchedBankId = gradeBank.id;
        }
        if (!matchedBankId) matchedBankId = jadwal?.bank_soal_id || null;

        if (matchedBankId) {
          const { data: bankSoals } = await supabase
            .from('cbt_soal')
            .select('*')
            .eq('bank_soal_id', matchedBankId)
            .order('nomor_urut', { ascending: true })
            .order('id', { ascending: true });
          reviewSoals = bankSoals || [];
        }
        if (reviewSoals.length === 0) {
          reviewSoals = soalList || [];
        }
      }

      const { orderedList: groupedReviewSoals } = groupAndNormalizeSoalList(reviewSoals);

      const scoreInit = {};
      groupedReviewSoals.forEach((s) => {
        const a = studentAnswers.find((ans) => Number(ans.soal_id) === Number(s.id));
        scoreInit[s.id] =
          a?.skor_final_guru !== null && a?.skor_final_guru !== undefined
            ? a.skor_final_guru
            : a?.skor_ai !== null && a?.skor_ai !== undefined
              ? a.skor_ai
              : 0;
      });

      setTempScores(scoreInit);
      setSelectedStudentAnswers({
        sesi,
        siswa: sesi.data_siswa,
        answers: studentAnswers,
        soals: groupedReviewSoals,
      });
    } catch (err) {
      console.error('Error openReviewModal:', err);
      Swal.fire('Gagal Memuat', err?.message || 'Gagal memuat lembar jawaban siswa.', 'error');
    } finally {
      setReviewLoading(false);
    }
  };

  const handleSaveGuruReview = async () => {
    if (!selectedStudentAnswers) return;

    try {
      const activeReviewSoals =
        selectedStudentAnswers.soals && selectedStudentAnswers.soals.length > 0
          ? selectedStudentAnswers.soals
          : soalList;

      let totalSkorPG = 0;
      let maxBobotPG = 0;
      let countPG = 0;

      let totalSkorIsian = 0;
      let maxBobotIsian = 0;
      let countIsian = 0;

      let totalSkorEsai = 0;
      let maxBobotEsai = 0;
      let countEsai = 0;

      for (const soal of activeReviewSoals) {
        const jenis = normalizeJenisSoal(soal.jenis_soal);
        const bobot = parseFloat(soal.bobot_nilai || 1);
        const newScore = parseFloat(tempScores[soal.id] || 0);

        if (jenis === 'pg') {
          countPG++;
          maxBobotPG += bobot;
          totalSkorPG += newScore;
        } else if (jenis === 'isian') {
          countIsian++;
          maxBobotIsian += bobot;
          totalSkorIsian += newScore;
        } else {
          countEsai++;
          maxBobotEsai += bobot;
          totalSkorEsai += newScore;
        }

        const ans = selectedStudentAnswers.answers.find((a) => Number(a.soal_id) === Number(soal.id));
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
        } else if (selectedStudentAnswers.sesi?.id && !String(selectedStudentAnswers.sesi.id).startsWith('draft_')) {
          await supabase
            .from('cbt_jawaban_siswa')
            .insert({
              sesi_id: selectedStudentAnswers.sesi.id,
              soal_id: soal.id,
              jawaban_siswa: '',
              is_benar: isCorrectOverride,
              skor_final_guru: newScore,
              status_koreksi: 'manual_guru',
              updated_at: new Date().toISOString()
            });
        }
      }

      const bankIdFromSoals = Number(selectedStudentAnswers?.soals?.[0]?.bank_soal_id || 0);
      const kelasStr = String(selectedStudentAnswers?.sesi?.kelas_nama || selectedStudentAnswers?.siswa?.kelas || '');
      const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
      const tingkatMap = { VII: '7', VIII: '8', IX: '9' };
      const tingkatSiswa = tingkatMatch
        ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
        : '';
      const matchedBankObj =
        (bankIdFromSoals ? bankSkemaById[bankIdFromSoals] : null) ||
        Object.values(bankSkemaById).find((b) => String(b.tingkat_kelas || '') === tingkatSiswa) ||
        Object.values(bankSkemaById).find((b) => String(b.tingkat_kelas || '') === 'Semua') ||
        null;
      const skema = resolveCbtSkemaKonversi({
        bankSkema: matchedBankObj?.skema_konversi,
        jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
        jadwalSkema: jadwal?.skema_konversi,
      });
      const activeKkm = await fetchMapelKkm(supabase, jadwal?.mapel_id, KKM);
      setMapelKkm(activeKkm);
      const scoreResult = calculateCbtFinalScore({
        skorPg: totalSkorPG,
        maxBobotPg: maxBobotPG,
        countPg: countPG,

        skorIsian: totalSkorIsian,
        maxBobotIsian: maxBobotIsian,
        countIsian: countIsian,

        skorEsai: totalSkorEsai,
        maxBobotEsai: maxBobotEsai,
        countEsai: countEsai,

        skemaKonversi: skema,
        kkm: activeKkm,
      });

      const targetSesiManual = selectedStudentAnswers?.sesi;
      const isRemedialManual = Boolean(targetSesiManual?.is_remedial);
      const isSusulanManual = Boolean(targetSesiManual?.is_susulan);
      let final100 = scoreResult.finalScore;
      if (isRemedialManual || isSusulanManual) {
        let minPassInfo = computeMinRegularPassingScoreFromRows({
          sesiRows: sesiList,
          targetKelas: kelasStr,
          targetTingkat: targetSesiManual?.tingkat || tingkatSiswa,
          kkm: activeKkm,
        });
        if (minPassInfo.scope === 'none') {
          minPassInfo = await fetchMinRegularPassingScore(supabase, {
            jadwalId: jadwal?.id || jadwalId,
            siswaId: targetSesiManual?.siswa_id,
            siswaKelas: kelasStr,
            kkm: activeKkm,
          });
        }
        final100 = applyRemedialSusulanScoreRule({
          rawAverage: scoreResult.rawAverage,
          fallbackScore: scoreResult.finalScore,
          answeredCount: countAnsweredQuestions(selectedStudentAnswers?.answers || []),
          kkm: activeKkm,
          minPassingScore: minPassInfo.minPassingScore,
          minPassingScope: minPassInfo.scope,
          isRemedial: isRemedialManual,
          isSusulan: isSusulanManual,
          baseScore: extractRemedialBaseScore(targetSesiManual?.catatan_pengawas),
        }).finalScore;
      }

      await supabase
        .from('cbt_sesi_siswa')
        .update({
          skor_pg: totalSkorPG,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          nilai_akhir: final100,
        })
        .eq('id', selectedStudentAnswers.sesi.id);

      Swal.fire({
        icon: 'success',
        title: 'Koreksi Disimpan!',
        text: `Nilai akhir siswa diperbarui menjadi ${final100}.`,
        timer: 1500,
        showConfirmButton: false,
      });

      setIsReviewModalOpen(false);
      fetchLegerData();
    } catch (err) {
      Swal.fire('Gagal Menyimpan', err.message, 'error');
    }
  };

  // Koreksi Ulang AI Semantik untuk 1 siswa (Jawaban Singkat & Esai) di dalam Modal Tinjau AI
  const handleRegradeStudentWithAI = async () => {
    if (!selectedStudentAnswers || isAiRegradingStudent) return;
    const sesi = selectedStudentAnswers.sesi;
    if (!sesi?.id || String(sesi.id).startsWith('draft_')) {
      Swal.fire('Belum Ada Sesi', 'Siswa ini belum memulai ujian sehingga belum ada jawaban untuk dikoreksi AI.', 'info');
      return;
    }

    const activeReviewSoals =
      selectedStudentAnswers.soals && selectedStudentAnswers.soals.length > 0
        ? selectedStudentAnswers.soals
        : soalList;

    const targetSoals = activeReviewSoals.filter((s) => {
      const jenis = normalizeJenisSoal(s.jenis_soal);
      return jenis === 'isian' || jenis === 'esai';
    });

    if (targetSoals.length === 0) {
      Swal.fire('Info', 'Paket ujian siswa ini tidak memiliki soal Jawaban Singkat maupun Esai.', 'info');
      return;
    }

    setIsAiRegradingStudent(true);
    try {
      const ansBySoalId = new Map();
      (selectedStudentAnswers.answers || []).forEach((a) => ansBySoalId.set(Number(a.soal_id), a));

      const aiItems = targetSoals.map((soal) => {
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
        subjectName: jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || '',
      });

      if (!batchRes.usedAI && batchRes.exactCount < aiItems.length && batchRes.errorMessage) {
        Swal.fire('Koreksi AI Belum Tersedia', batchRes.errorMessage, 'warning');
        return;
      }

      const nowIso = new Date().toISOString();
      const upsertRows = [];
      const updatedAnswersMap = new Map(ansBySoalId);
      const nextTempScores = { ...tempScores };

      let totalSkorPG = 0;
      let maxBobotPG = 0;
      let countPG = 0;
      let totalSkorIsian = 0;
      let maxBobotIsian = 0;
      let countIsian = 0;
      let totalSkorEsai = 0;
      let maxBobotEsai = 0;
      let countEsai = 0;

      for (const soal of activeReviewSoals) {
        const jenis = normalizeJenisSoal(soal.jenis_soal);
        const bobot = parseFloat(soal.bobot_nilai || 1);
        const existingAns = updatedAnswersMap.get(Number(soal.id));

        if (jenis === 'pg') {
          countPG++;
          maxBobotPG += bobot;
          const pgScore = parseFloat(
            nextTempScores[soal.id] !== undefined
              ? nextTempScores[soal.id]
              : existingAns?.skor_final_guru ?? existingAns?.skor_ai ?? 0
          ) || 0;
          totalSkorPG += pgScore;
        } else {
          const aiRes = batchRes.resultsMap.get(String(soal.id));
          const finalScore = aiRes ? aiRes.score : parseFloat(nextTempScores[soal.id] || 0) || 0;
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

          nextTempScores[soal.id] = finalScore;
          const rowPayload = {
            sesi_id: sesi.id,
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

      const bankIdFromSoals = Number(activeReviewSoals?.[0]?.bank_soal_id || 0);
      const kelasStr = String(sesi?.kelas_nama || selectedStudentAnswers?.siswa?.kelas || '');
      const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
      const tingkatMap = { VII: '7', VIII: '8', IX: '9' };
      const tingkatSiswa = tingkatMatch
        ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
        : '';
      const matchedBankObj =
        (bankIdFromSoals ? bankSkemaById[bankIdFromSoals] : null) ||
        Object.values(bankSkemaById).find((b) => String(b.tingkat_kelas || '') === tingkatSiswa) ||
        Object.values(bankSkemaById).find((b) => String(b.tingkat_kelas || '') === 'Semua') ||
        null;
      const skema = resolveCbtSkemaKonversi({
        bankSkema: matchedBankObj?.skema_konversi,
        jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
        jadwalSkema: jadwal?.skema_konversi,
      });
      const activeKkm = await fetchMapelKkm(supabase, jadwal?.mapel_id, KKM);
      setMapelKkm(activeKkm);
      const scoreResult = calculateCbtFinalScore({
        skorPg: totalSkorPG,
        maxBobotPg: maxBobotPG,
        countPg: countPG,
        skorIsian: totalSkorIsian,
        maxBobotIsian: maxBobotIsian,
        countIsian: countIsian,
        skorEsai: totalSkorEsai,
        maxBobotEsai: maxBobotEsai,
        countEsai: countEsai,
        skemaKonversi: skema,
        kkm: activeKkm,
      });

      const isRemedialAiSingle = Boolean(sesi?.is_remedial);
      const isSusulanAiSingle = Boolean(sesi?.is_susulan);
      let final100 = scoreResult.finalScore;
      if (isRemedialAiSingle || isSusulanAiSingle) {
        let minPassInfo = computeMinRegularPassingScoreFromRows({
          sesiRows: sesiList,
          targetKelas: kelasStr,
          targetTingkat: sesi?.tingkat || tingkatSiswa,
          kkm: activeKkm,
        });
        if (minPassInfo.scope === 'none') {
          minPassInfo = await fetchMinRegularPassingScore(supabase, {
            jadwalId: jadwal?.id || jadwalId,
            siswaId: sesi?.siswa_id,
            siswaKelas: kelasStr,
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
          baseScore: extractRemedialBaseScore(sesi?.catatan_pengawas),
        }).finalScore;
      }
      const { error: sesiErr } = await supabase
        .from('cbt_sesi_siswa')
        .update({
          skor_pg: totalSkorPG,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          nilai_akhir: final100,
        })
        .eq('id', sesi.id);
      if (sesiErr) throw sesiErr;

      // Muat ulang baris jawaban segar agar ID row baru sinkron
      const { data: refreshedAnswers } = await supabase
        .from('cbt_jawaban_siswa')
        .select('*')
        .eq('sesi_id', sesi.id);

      setTempScores(nextTempScores);
      setSelectedStudentAnswers((prev) =>
        prev
          ? {
            ...prev,
            sesi: {
              ...prev.sesi,
              skor_pg: totalSkorPG,
              skor_isian: totalSkorIsian,
              skor_esai: totalSkorEsai,
              nilai_akhir: final100,
            },
            answers: Array.isArray(refreshedAnswers) && refreshedAnswers.length > 0
              ? refreshedAnswers
              : Array.from(updatedAnswersMap.values()),
          }
          : prev
      );

      fetchLegerData();

      Swal.fire({
        icon: 'success',
        title: 'Koreksi AI Selesai!',
        text: `${batchRes.aiCount} butir dinilai AI semantik${batchRes.exactCount > 0 ? ` • ${batchRes.exactCount} cocok eksak/kosong` : ''
          }. Nilai akhir siswa: ${final100}.`,
        timer: 2200,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Error handleRegradeStudentWithAI:', err);
      Swal.fire('Gagal Koreksi AI', err?.message || 'Terjadi kesalahan saat menjalankan koreksi AI.', 'error');
    } finally {
      setIsAiRegradingStudent(false);
    }
  };

  // Helper pencocokan filter kelas (Semua Kelas / Per Angkatan / Per Rombel)
  const matchesKelasFilter = (item, filterVal = selectedKelasTab) => {
    if (!filterVal || filterVal === 'all') return true;
    if (String(filterVal).startsWith('angkatan:')) {
      const targetTingkat = String(filterVal).slice('angkatan:'.length);
      return String(item.tingkat || '') === targetTingkat;
    }
    const selKObj = kelasList.find((k) => String(k.id) === String(filterVal));
    const matchId = String(item.kelas_id) === String(filterVal);
    const matchName =
      selKObj &&
      String(item.kelas_nama || '').trim().toLowerCase() ===
        String(selKObj.nama_kelas || '').trim().toLowerCase();
    return matchId || matchName;
  };

  const getActiveKelasFilterLabel = (filterVal = selectedKelasTab) => {
    if (!filterVal || filterVal === 'all') return 'Semua Kelas';
    if (String(filterVal).startsWith('angkatan:')) {
      const t = String(filterVal).slice('angkatan:'.length);
      return `Angkatan Kelas ${TINGKAT_ROMAN_LABEL[t] || t}`;
    }
    const selKObj = kelasList.find((k) => String(k.id) === String(filterVal));
    return selKObj?.nama_kelas ? `Kelas ${selKObj.nama_kelas}` : 'Kelas Terpilih';
  };

  // Koreksi AI Massal ter-deduplikasi mengikuti filter kelas aktif + pilihan Skema Konversi
  const handleBulkRegradeAllWithAI = async () => {
    if (isBulkAiRegrading || isRecalculatingScores) return;
    const finishedSessions = sesiList.filter(
      (s) =>
        s.status === 'selesai' &&
        s.id &&
        !String(s.id).startsWith('draft_') &&
        matchesKelasFilter(s, selectedKelasTab)
    );
    if (finishedSessions.length === 0) {
      Swal.fire(
        'Belum Ada Siswa Selesai',
        `Belum ada sesi siswa berstatus selesai pada filter ${getActiveKelasFilterLabel()} untuk dikoreksi AI.`,
        'info'
      );
      return;
    }

    const activeScopeLabel = getActiveKelasFilterLabel();
    const relevantTingkats = new Set(finishedSessions.map((s) => String(s.tingkat || '')).filter(Boolean));
    const relevantBankValues = Object.values(bankSkemaById).filter((b) => {
      if (relevantTingkats.size === 0 || !b?.tingkat_kelas || b.tingkat_kelas === 'Semua') return true;
      return relevantTingkats.has(String(b.tingkat_kelas));
    });
    const uniqueBankSchemes = Array.from(
      new Set((relevantBankValues.length > 0 ? relevantBankValues : Object.values(bankSkemaById)).map((b) => b?.skema_konversi).filter(Boolean))
    );
      const activeKkm = await fetchMapelKkm(supabase, jadwal?.mapel_id, KKM);
      setMapelKkm(activeKkm);
      const activeKompresFloor = getCbtKompresFloor(activeKkm);
      const activeBankSummary =
        uniqueBankSchemes.length === 1
          ? getSkemaKonversiLabel(uniqueBankSchemes[0], activeKkm)
          : uniqueBankSchemes.length > 1
          ? 'Berbeda per tingkat kelas (sesuai Bank Soal)'
          : getSkemaKonversiLabel(jadwal?.cbt_bank_soal?.skema_konversi || 'asli', activeKkm);

    const { value: chosenScheme, isConfirmed } = await Swal.fire({
      title: 'Koreksi AI Massal & Skema Nilai',
      html: `
        <div class="text-left text-xs text-gray-600 space-y-3">
          <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-2.5 text-indigo-900">
            Cakupan Koreksi: <b>${activeScopeLabel}</b> (<b>${finishedSessions.length} siswa selesai</b>)<br/>
            KKM Mapel: <b>${activeKkm}</b> &bull; Skema Bank Soal: <b>${activeBankSummary}</b>
          </div>
          <p>
            AI Semantik akan menilai ulang seluruh <b>Jawaban Singkat</b> &amp; <b>Esai</b> untuk cakupan di atas (jawaban identik otomatis digabung, skor manual guru tetap aman), lalu menghitung Nilai Akhir sesuai skema yang dipilih:
          </p>
          <div>
            <label for="swal-ai-skema-konversi" class="block font-bold text-gray-800 mb-1">Pilih Skema Konversi Nilai:</label>
            <select id="swal-ai-skema-konversi" class="w-full border border-gray-300 rounded-xl px-3 py-2 text-xs font-semibold bg-white">
              <option value="bank">Sesuai Pengaturan Bank Soal Masing-Masing (Otomatis)</option>
              <option value="asli">Nilai Asli (Skala Murni 0–100)</option>
              <option value="kompres">Kompres (Rentang ${activeKompresFloor}–100 / KKM - 10 s.d. 100)</option>
              <option value="kkm">Di atas KKM (Rentang ${activeKkm}–100 / Semua Tuntas)</option>
            </select>
          </div>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Mulai Koreksi AI',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#4f46e5',
      preConfirm: () => {
        const el = document.getElementById('swal-ai-skema-konversi');
        return el ? el.value : 'bank';
      },
    });
    if (!isConfirmed || !chosenScheme) return;

    setIsBulkAiRegrading(true);
    setBulkAiProgressText('Memuat lembar jawaban & paket soal siswa...');
    try {
      const sesiIds = finishedSessions.map((s) => s.id);
      const allSessionAnswers = [];
      for (let i = 0; i < sesiIds.length; i += 20) {
        const { data: chunkAns } = await supabase
          .from('cbt_jawaban_siswa')
          .select('*')
          .in('sesi_id', sesiIds.slice(i, i + 20));
        if (chunkAns && chunkAns.length > 0) allSessionAnswers.push(...chunkAns);
      }

      const answersBySesiId = new Map();
      allSessionAnswers.forEach((a) => {
        const key = String(a.sesi_id);
        if (!answersBySesiId.has(key)) answersBySesiId.set(key, []);
        answersBySesiId.get(key).push(a);
      });

      // Muat semua bank soal terkait (lintas tingkat kelas 7/8/9)
      const answeredSoalIds = Array.from(
        new Set(allSessionAnswers.map((a) => Number(a.soal_id)).filter((id) => !Number.isNaN(id) && id > 0))
      );
      const bankIdsSet = new Set();
      if (jadwal?.bank_soal_id) bankIdsSet.add(Number(jadwal.bank_soal_id));

      if (answeredSoalIds.length > 0) {
        for (let i = 0; i < answeredSoalIds.length; i += 100) {
          const { data: sRows } = await supabase
            .from('cbt_soal')
            .select('id, bank_soal_id')
            .in('id', answeredSoalIds.slice(i, i + 100));
          (sRows || []).forEach((r) => {
            if (r.bank_soal_id) bankIdsSet.add(Number(r.bank_soal_id));
          });
        }
      }

      const soalsByBankId = new Map();
      const soalIdToBankId = new Map();
      const bankIds = Array.from(bankIdsSet);
      if (bankIds.length > 0) {
        const { data: allBankSoals } = await supabase
          .from('cbt_soal')
          .select('*')
          .in('bank_soal_id', bankIds)
          .order('nomor_urut', { ascending: true })
          .order('id', { ascending: true });
        (allBankSoals || []).forEach((sl) => {
          const bId = Number(sl.bank_soal_id);
          soalIdToBankId.set(Number(sl.id), bId);
          if (!soalsByBankId.has(bId)) soalsByBankId.set(bId, []);
          soalsByBankId.get(bId).push(sl);
        });
      }

      // Kumpulkan item Jawaban Singkat & Esai (skip manual_guru)
      const sessionPlan = [];
      const batchAiItems = [];

      finishedSessions.forEach((sesi) => {
        const sAns = answersBySesiId.get(String(sesi.id)) || [];
        const ansBySoal = new Map();
        sAns.forEach((a) => ansBySoal.set(Number(a.soal_id), a));

        let resolvedBankId = null;
        for (const a of sAns) {
          const bId = soalIdToBankId.get(Number(a.soal_id));
          if (bId) {
            resolvedBankId = bId;
            break;
          }
        }
        if (!resolvedBankId && jadwal?.bank_soal_id) resolvedBankId = Number(jadwal.bank_soal_id);
        const sSoals = (resolvedBankId ? soalsByBankId.get(resolvedBankId) : null) || soalList || [];
        if (sSoals.length === 0) return;

        sessionPlan.push({ sesi, sSoals, ansBySoal });

        sSoals.forEach((soal) => {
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
        Swal.fire('Info', 'Tidak ada butir Jawaban Singkat atau Esai yang perlu dikoreksi ulang AI.', 'info');
        return;
      }

      setBulkAiProgressText(`Menganalisis ${batchAiItems.length} butir jawaban dengan AI Semantik...`);

      const batchRes = await evaluateAnswersBatchWithAI(batchAiItems, {
        timeoutMs: 35000,
        requireAI: true,
        subjectName: jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || '',
        onProgress: ({ chunkIndex, totalChunks, totalUnique }) => {
          setBulkAiProgressText(
            `Mengoreksi AI batch ${chunkIndex} / ${totalChunks} (${totalUnique} jawaban unik ter-deduplikasi)...`
          );
        },
      });

      if (!batchRes.usedAI && batchRes.exactCount < batchAiItems.length && batchRes.errorMessage) {
        Swal.fire('Koreksi AI Belum Tersedia', batchRes.errorMessage, 'warning');
        return;
      }

      setBulkAiProgressText('Menyimpan skor koreksi AI & memperbarui leger nilai...');
      const nowIso = new Date().toISOString();
      const allUpsertRows = [];
      const sesiUpdates = [];
      const bankSkemaLookup = {};
      Object.values(bankSkemaById).forEach((b) => {
        if (b?.id) bankSkemaLookup[Number(b.id)] = b.skema_konversi;
      });
      if (bankIds.length > 0) {
        const { data: freshBanks } = await supabase
          .from('cbt_bank_soal')
          .select('id, skema_konversi')
          .in('id', bankIds);
        (freshBanks || []).forEach((b) => {
          if (b?.id) bankSkemaLookup[Number(b.id)] = b.skema_konversi;
        });
      }

      const touchedBankIds = new Set();
      const bulkAiComputedEntries = [];

      sessionPlan.forEach(({ sesi, sSoals, ansBySoal }) => {
        const resolvedBankId = Number(sSoals?.[0]?.bank_soal_id || jadwal?.bank_soal_id || 0);
        if (resolvedBankId) touchedBankIds.add(resolvedBankId);
        const skema =
          chosenScheme === 'bank'
            ? resolveCbtSkemaKonversi({
                bankSkema: resolvedBankId ? bankSkemaLookup[resolvedBankId] : null,
                jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
                jadwalSkema: jadwal?.skema_konversi,
              })
            : chosenScheme;
        let totalSkorPG = 0;
        let maxBobotPG = 0;
        let countPG = 0;
        let totalSkorIsian = 0;
        let maxBobotIsian = 0;
        let countIsian = 0;
        let totalSkorEsai = 0;
        let maxBobotEsai = 0;
        let countEsai = 0;

        sSoals.forEach((soal) => {
          const jenis = normalizeJenisSoal(soal.jenis_soal);
          const bobot = parseFloat(soal.bobot_nilai || 1);
          const existing = ansBySoal.get(Number(soal.id));

          if (jenis === 'pg') {
            countPG++;
            maxBobotPG += bobot;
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
            totalSkorPG += pgScore || 0;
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
          skorPg: totalSkorPG,
          maxBobotPg: maxBobotPG,
          countPg: countPG,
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
          skor_pg: totalSkorPG,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          rawAverage: scoreRes.rawAverage,
          regularFinalScore: scoreRes.finalScore,
          answeredCount: countAnsweredQuestions(ansBySoal),
        });
      });

      // Pass 2: Hitung minLulus terbaru dari hasil peserta reguler lalu terapkan kompresi untuk Remedial & Susulan
      const bulkAiRegMap = new Map();
      bulkAiComputedEntries.forEach((entry) => {
        if (!entry.sesi?.is_remedial && !entry.sesi?.is_susulan) {
          bulkAiRegMap.set(String(entry.sesi.id), entry.regularFinalScore);
        }
      });
      const bulkAiRowsForMinPass = sesiList.map((row) =>
        bulkAiRegMap.has(String(row.id))
          ? { ...row, nilai_akhir: bulkAiRegMap.get(String(row.id)) }
          : row
      );
      let bulkAiFallbackCtx = null;
      for (const entry of bulkAiComputedEntries) {
        const isRem = Boolean(entry.sesi?.is_remedial);
        const isSus = Boolean(entry.sesi?.is_susulan);
        let finalScoreBulk = entry.regularFinalScore;
        if (isRem || isSus) {
          const targetKls = entry.sesi.kelas_nama || entry.sesi.data_siswa?.kelas || '';
          let minPassInfo = computeMinRegularPassingScoreFromRows({
            sesiRows: bulkAiRowsForMinPass,
            targetKelas: targetKls,
            targetTingkat: entry.sesi.tingkat || '',
            kkm: activeKkm,
          });
          if (minPassInfo.scope === 'none') {
            if (!bulkAiFallbackCtx) {
              bulkAiFallbackCtx = await fetchRegularPassingContextForJadwals(supabase, [jadwal?.id || jadwalId]);
            }
            const dbRows = (bulkAiFallbackCtx.sesiRowsByJadwal.get(String(jadwal?.id || jadwalId)) || []).map((r) =>
              bulkAiRegMap.has(String(r.id))
                ? { ...r, nilai_akhir: bulkAiRegMap.get(String(r.id)) }
                : r
            );
            minPassInfo = computeMinRegularPassingScoreFromRows({
              sesiRows: dbRows,
              studentMetaById: bulkAiFallbackCtx.studentMetaById,
              kelasTingkatByName: bulkAiFallbackCtx.kelasTingkatByName,
              targetKelas: targetKls,
              targetTingkat: entry.sesi.tingkat || '',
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

      if (chosenScheme !== 'bank') {
        const idsToUpdate = Array.from(touchedBankIds);
        if (idsToUpdate.length > 0) {
          await supabase
            .from('cbt_bank_soal')
            .update({ skema_konversi: chosenScheme })
            .in('id', idsToUpdate);
        }
        if (selectedKelasTab === 'all' && jadwal?.id) {
          await supabase
            .from('cbt_jadwal_ujian')
            .update({ skema_konversi: null })
            .eq('id', jadwal.id);
        }
      }

      // Bulk upsert jawaban per 100 baris
      for (let i = 0; i < allUpsertRows.length; i += 100) {
        const { error: upErr } = await supabase
          .from('cbt_jawaban_siswa')
          .upsert(allUpsertRows.slice(i, i + 100), { onConflict: 'sesi_id,soal_id' });
        if (upErr) throw upErr;
      }

      // Update nilai sesi siswa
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

      await fetchLegerData();

      const appliedLabel =
        chosenScheme === 'bank'
          ? 'Sesuai Bank Soal'
          : getSkemaKonversiLabel(chosenScheme, activeKkm);
      Swal.fire({
        icon: 'success',
        title: 'Koreksi AI Massal Selesai!',
        text: `${sesiUpdates.length} siswa (${activeScopeLabel}) diperbarui dengan skema ${appliedLabel} (${batchRes.aiCount} butir dinilai AI semantik, ${batchRes.exactCount} cocok eksak/kosong).`,
      });
    } catch (err) {
      console.error('Error handleBulkRegradeAllWithAI:', err);
      Swal.fire('Gagal Koreksi AI Massal', err?.message || 'Terjadi kesalahan sistem.', 'error');
    } finally {
      setIsBulkAiRegrading(false);
      setBulkAiProgressText('');
    }
  };

  // Hitung Ulang Nilai Akhir Massal sesuai Skema Konversi (tanpa memanggil AI & mempertahankan skor manual guru)
  const handleRecalculateScoresByScheme = async () => {
    if (isRecalculatingScores || isBulkAiRegrading) return;

    const targetSessions = sesiList.filter(
      (s) =>
        s.status === 'selesai' &&
        s.id &&
        !String(s.id).startsWith('draft_') &&
        matchesKelasFilter(s, selectedKelasTab)
    );

    if (targetSessions.length === 0) {
      Swal.fire(
        'Belum Ada Siswa Selesai',
        `Belum ada siswa berstatus selesai pada filter ${getActiveKelasFilterLabel()} untuk dihitung ulang nilainya.`,
        'info'
      );
      return;
    }

    const activeScopeLabel = getActiveKelasFilterLabel();
    const relevantTingkats = new Set(targetSessions.map((s) => String(s.tingkat || '')).filter(Boolean));
    const bankValues = Object.values(bankSkemaById).filter((b) => {
      if (relevantTingkats.size === 0 || !b?.tingkat_kelas || b.tingkat_kelas === 'Semua') return true;
      return relevantTingkats.has(String(b.tingkat_kelas));
    });
    const uniqueBankSchemes = Array.from(
      new Set(
        (bankValues.length > 0 ? bankValues : Object.values(bankSkemaById))
          .map((b) => b?.skema_konversi)
          .filter(Boolean)
      )
    );
    const activeKkm = await fetchMapelKkm(supabase, jadwal?.mapel_id, KKM);
    setMapelKkm(activeKkm);
    const activeKompresFloor = getCbtKompresFloor(activeKkm);
    const activeBankSummary =
      uniqueBankSchemes.length === 1
        ? getSkemaKonversiLabel(uniqueBankSchemes[0], activeKkm)
        : uniqueBankSchemes.length > 1
          ? 'Berbeda per tingkat kelas (sesuai Bank Soal)'
          : getSkemaKonversiLabel(jadwal?.cbt_bank_soal?.skema_konversi || 'asli', activeKkm);

    const { value: chosenScheme, isConfirmed } = await Swal.fire({
      title: 'Terapkan Skema & Hitung Ulang Nilai',
      html: `
        <div class="text-left text-xs text-gray-600 space-y-3">
          <div class="bg-blue-50 border border-blue-200 rounded-xl p-2.5 text-blue-900">
            Cakupan: <b>${activeScopeLabel}</b> (<b>${targetSessions.length} siswa selesai</b>)<br/>
            KKM Mapel: <b>${activeKkm}</b> &bull; Skema Bank Soal: <b>${activeBankSummary}</b>
          </div>
          <p>
            Menghitung ulang <b>Nilai Akhir</b> tanpa mengulang koreksi AI dan tanpa mengubah nilai manual guru.
          </p>
          <div>
            <label for="swal-skema-konversi" class="block font-bold text-gray-800 mb-1">Pilih Skema Konversi:</label>
            <select id="swal-skema-konversi" class="w-full border border-gray-300 rounded-xl px-3 py-2 text-xs font-semibold bg-white">
              <option value="bank">Sesuai Pengaturan Bank Soal Masing-Masing (Otomatis)</option>
              <option value="asli">Nilai Asli (Skala Murni 0–100)</option>
              <option value="kompres">Kompres (Rentang ${activeKompresFloor}–100 / KKM - 10 s.d. 100)</option>
              <option value="kkm">Di atas KKM (Rentang ${activeKkm}–100 / Semua Tuntas)</option>
            </select>
          </div>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Hitung Ulang Sekarang',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#2563eb',
      preConfirm: () => {
        const el = document.getElementById('swal-skema-konversi');
        return el ? el.value : 'bank';
      },
    });

    if (!isConfirmed || !chosenScheme) return;

    setIsRecalculatingScores(true);
    try {
      const sesiIds = targetSessions.map((s) => s.id);
      const allSessionAnswers = [];
      for (let i = 0; i < sesiIds.length; i += 20) {
        const { data: chunkAns } = await supabase
          .from('cbt_jawaban_siswa')
          .select('*')
          .in('sesi_id', sesiIds.slice(i, i + 20));
        if (chunkAns && chunkAns.length > 0) allSessionAnswers.push(...chunkAns);
      }

      const answersBySesiId = new Map();
      allSessionAnswers.forEach((a) => {
        const key = String(a.sesi_id);
        if (!answersBySesiId.has(key)) answersBySesiId.set(key, []);
        answersBySesiId.get(key).push(a);
      });

      const answeredSoalIds = Array.from(
        new Set(allSessionAnswers.map((a) => Number(a.soal_id)).filter((id) => !Number.isNaN(id) && id > 0))
      );
      const bankIdsSet = new Set();
      if (jadwal?.bank_soal_id) bankIdsSet.add(Number(jadwal.bank_soal_id));
      Object.keys(bankSkemaById).forEach((id) => {
        if (Number(id) > 0) bankIdsSet.add(Number(id));
      });

      if (answeredSoalIds.length > 0) {
        for (let i = 0; i < answeredSoalIds.length; i += 100) {
          const { data: sRows } = await supabase
            .from('cbt_soal')
            .select('id, bank_soal_id')
            .in('id', answeredSoalIds.slice(i, i + 100));
          (sRows || []).forEach((r) => {
            if (r.bank_soal_id) bankIdsSet.add(Number(r.bank_soal_id));
          });
        }
      }

      const bankIds = Array.from(bankIdsSet);
      const soalsByBankId = new Map();
      const soalIdToBankId = new Map();
      const freshBankMap = {};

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

        (allBankSoals || []).forEach((sl) => {
          const bId = Number(sl.bank_soal_id);
          soalIdToBankId.set(Number(sl.id), bId);
          if (!soalsByBankId.has(bId)) soalsByBankId.set(bId, []);
          soalsByBankId.get(bId).push(sl);
        });
        (freshBanks || []).forEach((b) => {
          if (b?.id) freshBankMap[Number(b.id)] = b;
        });
      }

      const touchedBankIds = new Set();
      const sesiUpdates = [];
      const recalcComputedEntries = [];

      targetSessions.forEach((sesi) => {
        const sAns = answersBySesiId.get(String(sesi.id)) || [];
        const ansBySoal = new Map();
        sAns.forEach((a) => ansBySoal.set(Number(a.soal_id), a));

        let resolvedBankId = null;
        for (const a of sAns) {
          const bId = soalIdToBankId.get(Number(a.soal_id));
          if (bId) {
            resolvedBankId = bId;
            break;
          }
        }
        if (!resolvedBankId) {
          const kelasStr = String(sesi.kelas_nama || sesi.data_siswa?.kelas || '');
          const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
          const tingkatMap = { VII: '7', VIII: '8', IX: '9' };
          const tingkatSiswa = tingkatMatch
            ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
            : '';
          const matchedBank =
            Object.values(freshBankMap).find((b) => String(b.tingkat_kelas || '') === tingkatSiswa) ||
            Object.values(freshBankMap).find((b) => String(b.tingkat_kelas || '') === 'Semua') ||
            null;
          if (matchedBank?.id) resolvedBankId = Number(matchedBank.id);
        }
        if (!resolvedBankId && jadwal?.bank_soal_id) resolvedBankId = Number(jadwal.bank_soal_id);
        if (resolvedBankId) touchedBankIds.add(resolvedBankId);

        const sSoals = (resolvedBankId ? soalsByBankId.get(resolvedBankId) : null) || soalList || [];
        if (sSoals.length === 0) return;

        let totalSkorPG = 0;
        let maxBobotPG = 0;
        let countPG = 0;
        let totalSkorIsian = 0;
        let maxBobotIsian = 0;
        let countIsian = 0;
        let totalSkorEsai = 0;
        let maxBobotEsai = 0;
        let countEsai = 0;

        sSoals.forEach((soal) => {
          const jenis = normalizeJenisSoal(soal.jenis_soal);
          const bobot = parseFloat(soal.bobot_nilai || 1);
          const existing = ansBySoal.get(Number(soal.id));

          if (jenis === 'pg') {
            countPG++;
            maxBobotPG += bobot;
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
            totalSkorPG += pgScore || 0;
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
          chosenScheme === 'bank'
            ? resolveCbtSkemaKonversi({
              bankSkema,
              jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
              jadwalSkema: jadwal?.skema_konversi,
            })
            : chosenScheme;

        const scoreRes = calculateCbtFinalScore({
          skorPg: totalSkorPG,
          maxBobotPg: maxBobotPG,
          countPg: countPG,
          skorIsian: totalSkorIsian,
          maxBobotIsian: maxBobotIsian,
          countIsian: countIsian,
          skorEsai: totalSkorEsai,
          maxBobotEsai: maxBobotEsai,
          countEsai: countEsai,
          skemaKonversi: activeScheme,
          kkm: activeKkm,
        });

        recalcComputedEntries.push({
          sesi,
          skor_pg: totalSkorPG,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          rawAverage: scoreRes.rawAverage,
          regularFinalScore: scoreRes.finalScore,
          answeredCount: countAnsweredQuestions(sAns),
        });
      });

      // Pass 2: Hitung minLulus terbaru dari hasil peserta reguler lalu terapkan kompresi untuk Remedial & Susulan
      const recalcRegMap = new Map();
      recalcComputedEntries.forEach((entry) => {
        if (!entry.sesi?.is_remedial && !entry.sesi?.is_susulan) {
          recalcRegMap.set(String(entry.sesi.id), entry.regularFinalScore);
        }
      });
      const recalcRowsForMinPass = sesiList.map((row) =>
        recalcRegMap.has(String(row.id))
          ? { ...row, nilai_akhir: recalcRegMap.get(String(row.id)) }
          : row
      );
      let recalcFallbackCtx = null;
      for (const entry of recalcComputedEntries) {
        const isRem = Boolean(entry.sesi?.is_remedial);
        const isSus = Boolean(entry.sesi?.is_susulan);
        let finalScoreBulk = entry.regularFinalScore;
        if (isRem || isSus) {
          const targetKls = entry.sesi.kelas_nama || entry.sesi.data_siswa?.kelas || '';
          let minPassInfo = computeMinRegularPassingScoreFromRows({
            sesiRows: recalcRowsForMinPass,
            targetKelas: targetKls,
            targetTingkat: entry.sesi.tingkat || '',
            kkm: activeKkm,
          });
          if (minPassInfo.scope === 'none') {
            if (!recalcFallbackCtx) {
              recalcFallbackCtx = await fetchRegularPassingContextForJadwals(supabase, [jadwal?.id || jadwalId]);
            }
            const dbRows = (recalcFallbackCtx.sesiRowsByJadwal.get(String(jadwal?.id || jadwalId)) || []).map((r) =>
              recalcRegMap.has(String(r.id))
                ? { ...r, nilai_akhir: recalcRegMap.get(String(r.id)) }
                : r
            );
            minPassInfo = computeMinRegularPassingScoreFromRows({
              sesiRows: dbRows,
              studentMetaById: recalcFallbackCtx.studentMetaById,
              kelasTingkatByName: recalcFallbackCtx.kelasTingkatByName,
              targetKelas: targetKls,
              targetTingkat: entry.sesi.tingkat || '',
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

      if (chosenScheme !== 'bank') {
        const idsToUpdate = Array.from(touchedBankIds);
        if (idsToUpdate.length > 0) {
          await supabase
            .from('cbt_bank_soal')
            .update({ skema_konversi: chosenScheme })
            .in('id', idsToUpdate);
        }
        if (selectedKelasTab === 'all' && jadwal?.id) {
          await supabase
            .from('cbt_jadwal_ujian')
            .update({ skema_konversi: null })
            .eq('id', jadwal.id);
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

      await fetchLegerData();
      const appliedLabel =
        chosenScheme === 'bank'
          ? 'Sesuai Bank Soal'
          : getSkemaKonversiLabel(chosenScheme, activeKkm);
      Swal.fire({
        icon: 'success',
        title: 'Nilai Berhasil Dihitung Ulang!',
        text: `${sesiUpdates.length} siswa selesai diperbarui menggunakan skema: ${appliedLabel}.`,
      });
    } catch (err) {
      console.error('Error handleRecalculateScoresByScheme:', err);
      Swal.fire('Gagal Menghitung Ulang', err?.message || 'Terjadi kesalahan sistem.', 'error');
    } finally {
      setIsRecalculatingScores(false);
    }
  };

  // Hitung Ulang Nilai untuk 1 siswa tertentu (mis. pasca remedial) tanpa mengubah skema Bank Soal siswa lain
  const handleRecalculateSingleStudentScore = async (sesi) => {
    if (recalculatingStudentId || isRecalculatingScores || isBulkAiRegrading) return;
    if (!sesi || sesi.status !== 'selesai' || !sesi.id || String(sesi.id).startsWith('draft_')) {
      Swal.fire(
        'Belum Selesai Ujian',
        'Siswa ini belum menyelesaikan ujian sehingga nilainya belum dapat dihitung ulang.',
        'info'
      );
      return;
    }

    const namaSiswa = sesi.data_siswa?.nama_lengkap || sesi.data_siswa?.nama || 'Siswa';
    const kelasSiswa = sesi.kelas_nama || sesi.data_siswa?.kelas || '-';
    const nilaiLama = sesi.nilai_akhir ?? 0;

    const kelasStr = String(kelasSiswa || '');
    const tingkatMatch = kelasStr.match(/\b([789])\b/) || kelasStr.match(/^(VII|VIII|IX)/i);
    const tingkatMap = { VII: '7', VIII: '8', IX: '9' };
    const tingkatSiswa = tingkatMatch
      ? tingkatMap[String(tingkatMatch[1]).toUpperCase()] || String(tingkatMatch[1])
      : '';
    const matchedBankPreview =
      Object.values(bankSkemaById).find((b) => String(b.tingkat_kelas || '') === tingkatSiswa) ||
      Object.values(bankSkemaById).find((b) => String(b.tingkat_kelas || '') === 'Semua') ||
      null;
    const activeBankScheme = resolveCbtSkemaKonversi({
      bankSkema: matchedBankPreview?.skema_konversi,
      jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
      jadwalSkema: jadwal?.skema_konversi,
    });
    const activeKkm = await fetchMapelKkm(supabase, jadwal?.mapel_id, KKM);
    setMapelKkm(activeKkm);
    const activeKompresFloor = getCbtKompresFloor(activeKkm);
    const activeBankLabel = getSkemaKonversiLabel(activeBankScheme, activeKkm);

    const { value: chosenScheme, isConfirmed } = await Swal.fire({
      title: 'Hitung Ulang Nilai Siswa',
      html: `
        <div class="text-left text-xs text-gray-600 space-y-3">
          <div class="bg-blue-50 border border-blue-200 rounded-xl p-2.5 text-blue-900">
            Siswa: <b>${namaSiswa}</b> (${kelasSiswa})<br/>
            Nilai saat ini: <b>${nilaiLama}</b> &bull; KKM Mapel: <b>${activeKkm}</b> &bull; Skema Bank Soal: <b>${activeBankLabel}</b>
          </div>
          <p>
            Menghitung ulang <b>Nilai Akhir khusus siswa ini saja</b> (misalnya penyesuaian pasca remedial) tanpa mengulang koreksi AI, tanpa mengubah nilai manual guru, dan tanpa mengubah skema nilai siswa lain.
          </p>
          <div>
            <label for="swal-single-skema-konversi" class="block font-bold text-gray-800 mb-1">Pilih Skema Konversi:</label>
            <select id="swal-single-skema-konversi" class="w-full border border-gray-300 rounded-xl px-3 py-2 text-xs font-semibold bg-white">
              <option value="bank">Sesuai Pengaturan Bank Soal (${activeBankLabel})</option>
              <option value="asli">Nilai Asli (Skala Murni 0–100)</option>
              <option value="kompres">Kompres (Rentang ${activeKompresFloor}–100 / KKM - 10 s.d. 100)</option>
              <option value="kkm">Di atas KKM (Rentang ${activeKkm}–100 / Semua Tuntas)</option>
            </select>
          </div>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Hitung Ulang',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#2563eb',
      preConfirm: () => {
        const el = document.getElementById('swal-single-skema-konversi');
        return el ? el.value : 'bank';
      },
    });

    if (!isConfirmed || !chosenScheme) return;

    setRecalculatingStudentId(sesi.id);
    try {
      const { data: sAns, error: ansErr } = await supabase
        .from('cbt_jawaban_siswa')
        .select('*')
        .eq('sesi_id', sesi.id);
      if (ansErr) throw ansErr;

      const answers = sAns || [];
      const ansBySoal = new Map();
      answers.forEach((a) => ansBySoal.set(Number(a.soal_id), a));

      let resolvedBankId = null;
      const answeredSoalIds = Array.from(
        new Set(answers.map((a) => Number(a.soal_id)).filter((id) => !Number.isNaN(id) && id > 0))
      );

      if (answeredSoalIds.length > 0) {
        const { data: sRows } = await supabase
          .from('cbt_soal')
          .select('id, bank_soal_id')
          .in('id', answeredSoalIds.slice(0, 50));
        const firstBank = (sRows || []).find((r) => r.bank_soal_id)?.bank_soal_id;
        if (firstBank) resolvedBankId = Number(firstBank);
      }

      if (!resolvedBankId && matchedBankPreview?.id) {
        resolvedBankId = Number(matchedBankPreview.id);
      }
      if (!resolvedBankId && jadwal?.bank_soal_id) {
        resolvedBankId = Number(jadwal.bank_soal_id);
      }

      let sSoals = soalList || [];
      let freshBankSkema = matchedBankPreview?.skema_konversi || null;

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
        if (bankSoals && bankSoals.length > 0) sSoals = bankSoals;
        if (freshBank?.skema_konversi) freshBankSkema = freshBank.skema_konversi;
      }

      if (sSoals.length === 0) {
        throw new Error('Daftar soal ujian untuk siswa ini tidak ditemukan.');
      }

      let totalSkorPG = 0;
      let maxBobotPG = 0;
      let countPG = 0;
      let totalSkorIsian = 0;
      let maxBobotIsian = 0;
      let countIsian = 0;
      let totalSkorEsai = 0;
      let maxBobotEsai = 0;
      let countEsai = 0;

      sSoals.forEach((soal) => {
        const jenis = normalizeJenisSoal(soal.jenis_soal);
        const bobot = parseFloat(soal.bobot_nilai || 1);
        const existing = ansBySoal.get(Number(soal.id));

        if (jenis === 'pg') {
          countPG++;
          maxBobotPG += bobot;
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
          totalSkorPG += pgScore || 0;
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
        chosenScheme === 'bank'
          ? resolveCbtSkemaKonversi({
              bankSkema: freshBankSkema,
              jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
              jadwalSkema: jadwal?.skema_konversi,
            })
          : chosenScheme;

      const scoreRes = calculateCbtFinalScore({
        skorPg: totalSkorPG,
        maxBobotPg: maxBobotPG,
        countPg: countPG,
        skorIsian: totalSkorIsian,
        maxBobotIsian: maxBobotIsian,
        countIsian: countIsian,
        skorEsai: totalSkorEsai,
        maxBobotEsai: maxBobotEsai,
        countEsai: countEsai,
        skemaKonversi: activeScheme,
        kkm: activeKkm,
      });

      const isRemSingle = Boolean(sesi?.is_remedial);
      const isSusSingle = Boolean(sesi?.is_susulan);
      let finalScoreSingle = scoreRes.finalScore;
      let singleSpecialNote = '';
      if (isRemSingle || isSusSingle) {
        const targetKlsSingle = sesi?.kelas_nama || sesi?.data_siswa?.kelas || '';
        let minPassInfo = computeMinRegularPassingScoreFromRows({
          sesiRows: sesiList,
          targetKelas: targetKlsSingle,
          targetTingkat: sesi?.tingkat || '',
          kkm: activeKkm,
        });
        if (minPassInfo.scope === 'none') {
          minPassInfo = await fetchMinRegularPassingScore(supabase, {
            jadwalId: jadwal?.id || jadwalId,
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

      const { error: updErr } = await supabase
        .from('cbt_sesi_siswa')
        .update({
          skor_pg: totalSkorPG,
          skor_isian: totalSkorIsian,
          skor_esai: totalSkorEsai,
          nilai_akhir: finalScoreSingle,
        })
        .eq('id', sesi.id);
      if (updErr) throw updErr;

      await fetchLegerData();
      const appliedLabel =
        chosenScheme === 'bank'
          ? `Sesuai Bank Soal (${getSkemaKonversiLabel(activeScheme, activeKkm)})`
          : getSkemaKonversiLabel(chosenScheme, activeKkm);
      Swal.fire({
        icon: 'success',
        title: 'Nilai Siswa Diperbarui!',
        text: `${namaSiswa}: ${nilaiLama} → ${finalScoreSingle} (${appliedLabel}${singleSpecialNote}).`,
        timer: 2600,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Error handleRecalculateSingleStudentScore:', err);
      Swal.fire('Gagal Menghitung Ulang', err?.message || 'Terjadi kesalahan sistem.', 'error');
    } finally {
      setRecalculatingStudentId(null);
    }
  };

  const parseOptions = (raw) => {
    if (!raw) return [];
    let parsed = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch (_e) {
        return [];
      }
    }
    if (Array.isArray(parsed)) {
      return parsed.map((item, idx) => ({
        id: String(item?.id || ['A', 'B', 'C', 'D'][idx] || idx + 1).toUpperCase(),
        text: item?.text ?? item?.teks ?? '',
        gambar_url: item?.gambar_url || null,
      }));
    }
    if (parsed && typeof parsed === 'object') {
      return Object.entries(parsed).map(([k, v]) => ({
        id: String(k).toUpperCase(),
        text: typeof v === 'object' ? (v?.text ?? v?.teks ?? '') : String(v ?? ''),
        gambar_url: typeof v === 'object' ? (v?.gambar_url || null) : null,
      }));
    }
    return [];
  };

  // Daftar opsi dropdown Filter Kelas (Per Angkatan khusus >1 rombel + Per Rombel)
  const rombelFilterOptions = kelasList
    .map((k) => {
      const count = sesiList.filter(
        (s) =>
          String(s.kelas_id) === String(k.id) ||
          (s.kelas_nama && String(s.kelas_nama).trim().toLowerCase() === String(k.nama_kelas).trim().toLowerCase())
      ).length;
      if (count === 0) return null;
      return {
        id: String(k.id),
        nama_kelas: k.nama_kelas,
        tingkat: resolveTingkatAngkatan(k, k.nama_kelas),
        count,
      };
    })
    .filter(Boolean);

  const angkatanFilterOptions = (() => {
    const map = new Map();
    rombelFilterOptions.forEach((r) => {
      if (!r.tingkat) return;
      if (!map.has(r.tingkat)) map.set(r.tingkat, { tingkat: r.tingkat, rombels: [], count: 0 });
      const entry = map.get(r.tingkat);
      entry.rombels.push(r.nama_kelas);
      entry.count += r.count;
    });
    return Array.from(map.values())
      .filter((a) => a.rombels.length > 1)
      .sort((a, b) => String(a.tingkat).localeCompare(String(b.tingkat), undefined, { numeric: true }));
  })();

  // Data setelah filter kelas & ruang (dipakai oleh Kartu Ringkasan KPI agar akurat mengikuti filter)
  const sesiByScope = sesiList.filter((item) => {
    if (!matchesKelasFilter(item, selectedKelasTab)) return false;
    if (filterRuang && String(item.ruang_id) !== String(filterRuang)) return false;
    return true;
  });

  // Filter & Urutkan Tabel
  const filteredAndSortedSesi = sesiByScope
    .filter((item) => {
      if (filterStatus) {
        if (filterStatus === 'lulus' && item.status_kelulusan !== 'lulus') return false;
        if (filterStatus === 'belum_tuntas' && item.status_kelulusan !== 'belum_tuntas') return false;
        if (filterStatus === 'belum_mulai' && item.status_kelulusan !== 'belum_mulai') return false;
      }
      const q = searchSiswa.trim().toLowerCase();
      if (q) {
        const hay = `${item.data_siswa?.nama_lengkap || ''} ${item.data_siswa?.nipd || ''} ${item.data_siswa?.nisn || ''} ${item.kelas_nama || ''} ${item.ruang_nama || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aDone = a.status === 'selesai' ? 1 : 0;
      const bDone = b.status === 'selesai' ? 1 : 0;
      if (sortBy === 'nipd_asc') return (a.data_siswa?.nipd || '').localeCompare(b.data_siswa?.nipd || '');
      if (sortBy === 'nipd_desc') return (b.data_siswa?.nipd || '').localeCompare(a.data_siswa?.nipd || '');
      if (sortBy === 'nama_asc') return (a.data_siswa?.nama_lengkap || '').localeCompare(b.data_siswa?.nama_lengkap || '');
      if (sortBy === 'nama_desc') return (b.data_siswa?.nama_lengkap || '').localeCompare(a.data_siswa?.nama_lengkap || '');
      if (sortBy === 'ruang_asc') return (a.ruang_nama || '').localeCompare(b.ruang_nama || '');
      if (sortBy === 'ruang_desc') return (b.ruang_nama || '').localeCompare(a.ruang_nama || '');
      if (sortBy === 'nilai_desc') {
        if (bDone !== aDone) return bDone - aDone;
        const diff = (b.nilai_akhir || 0) - (a.nilai_akhir || 0);
        if (diff !== 0) return diff;
        return (a.data_siswa?.nama_lengkap || '').localeCompare(b.data_siswa?.nama_lengkap || '');
      }
      if (sortBy === 'peringkat_rombel_asc' || sortBy === 'peringkat_asc') {
        if (bDone !== aDone) return bDone - aDone;
        const rDiff = (a.peringkat_rombel ?? 999999) - (b.peringkat_rombel ?? 999999);
        if (rDiff !== 0) return rDiff;
        const vDiff = (b.nilai_akhir || 0) - (a.nilai_akhir || 0);
        if (vDiff !== 0) return vDiff;
        return (a.kelas_nama || '').localeCompare(b.kelas_nama || '');
      }
      if (sortBy === 'peringkat_rombel_desc' || sortBy === 'peringkat_desc') {
        if (bDone !== aDone) return bDone - aDone;
        const rDiff = (b.peringkat_rombel ?? -1) - (a.peringkat_rombel ?? -1);
        if (rDiff !== 0) return rDiff;
        return (a.nilai_akhir || 0) - (b.nilai_akhir || 0);
      }
      if (sortBy === 'peringkat_angkatan_asc') {
        if (bDone !== aDone) return bDone - aDone;
        const rDiff = (a.peringkat_angkatan ?? 999999) - (b.peringkat_angkatan ?? 999999);
        if (rDiff !== 0) return rDiff;
        return (b.nilai_akhir || 0) - (a.nilai_akhir || 0);
      }
      if (sortBy === 'peringkat_angkatan_desc') {
        if (bDone !== aDone) return bDone - aDone;
        const aHas = a.peringkat_angkatan !== null ? 1 : 0;
        const bHas = b.peringkat_angkatan !== null ? 1 : 0;
        if (bHas !== aHas) return bHas - aHas;
        const rDiff = (b.peringkat_angkatan ?? -1) - (a.peringkat_angkatan ?? -1);
        if (rDiff !== 0) return rDiff;
        return (a.nilai_akhir || 0) - (b.nilai_akhir || 0);
      }
      return 0;
    });

  const hasMultiRombelInSchedule = angkatanFilterOptions.length > 0;
  const showAngkatanRankCol =
    toggleRanking &&
    (filteredAndSortedSesi.some((s) => s.has_multi_rombel_angkatan) ||
      (selectedKelasTab === 'all' && hasMultiRombelInSchedule));
  const totalTableCols = 9 + (toggleRanking ? 1 : 0) + (showAngkatanRankCol ? 1 : 0);

  // Export Excel
  const handleExportExcel = () => {
    const exportData = filteredAndSortedSesi.map((s, idx) => {
      const row = {
        No: idx + 1,
        NIPD: s.data_siswa?.nipd || '-',
        NISN: s.data_siswa?.nisn || '-',
        'Nama Siswa': s.data_siswa?.nama_lengkap || '-',
        Kelas: s.kelas_nama,
        'Ruang Ujian': s.ruang_nama,
        'Nilai Akhir': s.status === 'selesai' ? s.nilai_akhir || 0 : '-',
      };
      if (toggleRanking) {
        row['Peringkat Rombel'] = s.peringkat_rombel ?? '-';
        if (showAngkatanRankCol) {
          row['Peringkat Angkatan'] = s.peringkat_angkatan ?? '-';
        }
      }
      row.Keterangan = s.status_kelulusan.toUpperCase();
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Leger_Nilai');
    const scopeSuffix =
      selectedKelasTab === 'all' ? 'Semua_Kelas' : getActiveKelasFilterLabel().replace(/\s+/g, '_');
    XLSX.writeFile(wb, `Leger_Nilai_${jadwal?.nama_ujian || 'CBT'}_${scopeSuffix}.xlsx`);
  };

  const completedSessions = sesiByScope.filter((s) => s.status === 'selesai');
  const avgScore =
    completedSessions.length > 0
      ? (
        completedSessions.reduce((acc, s) => acc + (s.nilai_akhir || 0), 0) /
        completedSessions.length
      ).toFixed(1)
      : '0';

  const hasActiveFilter = Boolean(
    searchSiswa.trim() || selectedKelasTab !== 'all' || filterRuang || filterStatus
  );

  const handleResetFilters = () => {
    setSearchSiswa('');
    setSelectedKelasTab('all');
    setFilterRuang('');
    setFilterStatus('');
  };

  return (
    <div className="min-h-screen pb-16 space-y-[26px]">
      {/* Sticky Page Header (Standar SMP IT HM 4B + Golden Ratio Action Hierarchy) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/cbt/jadwal')}
              className="w-[42px] h-[42px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 flex items-center justify-center shrink-0 transition cursor-pointer"
              title="Kembali ke Jadwal Ujian"
              aria-label="Kembali ke Jadwal Ujian"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Award size={20} />
            </div>
            <div className="min-w-0">
              <h1 id="leger-nilai-heading" className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] font-bold text-primary tracking-[-0.015em] truncate">
                Laporan Hasil Ujian &amp; Leger Nilai CBT
              </h1>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-1 flex flex-wrap items-center gap-2">
                <span className="truncate">
                  <strong className="text-gray-900">{jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || '-'}</strong> • Pengampu: <strong className="text-gray-900">{jadwal?.guru_pengampu?.nama || jadwal?.guru_pengampu?.nama_guru || '-'}</strong>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold uppercase tracking-wider">
                  KKM: {KKM}
                </span>
                {(() => {
                  const uniqueSchemes = Array.from(
                    new Set(Object.values(bankSkemaById).map((b) => b?.skema_konversi).filter(Boolean))
                  );
                  const badgeText =
                    uniqueSchemes.length === 1
                      ? getSkemaKonversiLabel(uniqueSchemes[0], KKM)
                      : uniqueSchemes.length > 1
                        ? 'Sesuai Bank Soal (Per Tingkat)'
                        : getSkemaKonversiLabel(
                            resolveCbtSkemaKonversi({
                              jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
                              jadwalSkema: jadwal?.skema_konversi,
                            }),
                            KKM
                          );
                  return (
                    <span className="px-2.5 py-0.5 rounded-full bg-primaryContainer text-primary text-[10px] font-bold uppercase tracking-wider">
                      Skema: {badgeText}
                    </span>
                  );
                })()}
              </p>
            </div>
          </div>

          {/* Action Hierarchy: Maksimal 1 Primary CTA Solid (Ekspor Excel), lainnya Secondary */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleRecalculateScoresByScheme}
              disabled={isRecalculatingScores || isBulkAiRegrading || loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] leading-none font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 disabled:opacity-60 rounded-[10px] transition cursor-pointer"
              title="Terapkan skema konversi dan hitung ulang nilai akhir siswa selesai"
            >
              <SlidersHorizontal size={15} className={isRecalculatingScores ? 'animate-spin' : ''} />
              <span>{isRecalculatingScores ? 'Menghitung...' : 'Hitung Ulang'}</span>
            </button>

            <button
              type="button"
              onClick={handleBulkRegradeAllWithAI}
              disabled={isBulkAiRegrading || isRecalculatingScores || loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] leading-none font-semibold text-primary bg-primaryContainer hover:bg-indigo-100 border border-indigo-200 disabled:opacity-60 rounded-[10px] transition cursor-pointer"
              title="Koreksi ulang Jawaban Singkat & Esai semua siswa selesai dengan AI Semantik"
            >
              <Sparkles size={15} className={isBulkAiRegrading ? 'animate-spin' : ''} />
              <span>{isBulkAiRegrading ? 'Mengoreksi...' : 'Koreksi AI'}</span>
            </button>

            <button
              type="button"
              onClick={fetchLegerData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] leading-none font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-[10px] transition cursor-pointer"
              title="Muat Ulang Data"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] leading-none font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-[10px] transition cursor-pointer"
              title="Cetak Leger Nilai"
            >
              <Printer size={15} />
              <span>Cetak</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-primary hover:bg-indigo-900 text-white text-[13px] leading-none font-bold rounded-[10px] shadow-xs transition cursor-pointer"
            >
              <Download size={15} />
              <span>Ekspor Excel</span>
            </button>
          </div>
        </div>
      </header>

      {/* 4 Kartu KPI Seragam Putih (Golden Ratio: padding 26px, angka 26px/34px, proximity 6px) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 sm:p-[26px] rounded-[16px] border border-gray-200 shadow-sm">
          <p className="text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600">Rata-Rata Nilai</p>
          <p className="text-[26px] leading-[34px] font-extrabold text-primary tabular-nums mt-1.5">{avgScore}</p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Peserta selesai ujian</p>
        </div>
        <div className="bg-white p-4 sm:p-[26px] rounded-[16px] border border-gray-200 shadow-sm">
          <p className="text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600">Siswa Lulus (&ge;{KKM})</p>
          <p className="text-[26px] leading-[34px] font-extrabold text-emerald-700 tabular-nums mt-1.5">
            {sesiByScope.filter((s) => s.status_kelulusan === 'lulus').length}
          </p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Mencapai KKM mapel</p>
        </div>
        <div className="bg-white p-4 sm:p-[26px] rounded-[16px] border border-gray-200 shadow-sm">
          <p className="text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600">Belum Tuntas (&lt;{KKM})</p>
          <p className="text-[26px] leading-[34px] font-extrabold text-rose-700 tabular-nums mt-1.5">
            {sesiByScope.filter((s) => s.status_kelulusan === 'belum_tuntas').length}
          </p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Perlu tindak lanjut remedial</p>
        </div>
        <div className="bg-white p-4 sm:p-[26px] rounded-[16px] border border-gray-200 shadow-sm">
          <p className="text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600">Belum Ujian</p>
          <p className="text-[26px] leading-[34px] font-extrabold text-gray-900 tabular-nums mt-1.5">
            {sesiByScope.filter((s) => s.status_kelulusan === 'belum_mulai').length}
          </p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Belum memulai sesi CBT</p>
        </div>
      </div>

      {/* Panel Filter & Pengurutan (Law of Proximity: label 6px di atas kontrol, padding asimetris) */}
      <div className="bg-white p-4 sm:p-[26px] rounded-[16px] shadow-sm border border-gray-200 space-y-4 print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="filter-search-siswa" className="block text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600 mb-1.5">
              Cari Siswa
            </label>
            <div className="relative flex items-center">
              <Search size={15} className="absolute left-3.5 text-gray-400 pointer-events-none" />
              <input
                id="filter-search-siswa"
                type="text"
                value={searchSiswa}
                onChange={(e) => setSearchSiswa(e.target.value)}
                placeholder="Nama / NIPD / NISN..."
                className="w-full pl-9 pr-4 py-2.5 text-[13px] leading-[21px] border border-gray-200 rounded-[10px] bg-gray-50 focus:bg-white outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>

          <div>
            <label htmlFor="filter-kelas-cbt" className="block text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600 mb-1.5">
              Kelas / Rombel
            </label>
            <select
              id="filter-kelas-cbt"
              value={selectedKelasTab}
              onChange={(e) => setSelectedKelasTab(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] leading-[21px] border border-indigo-200 rounded-[10px] bg-primaryContainer/60 text-primary font-bold outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="all">Semua Kelas ({sesiList.length})</option>
              {rombelFilterOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nama_kelas} ({r.count})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-ruang-cbt" className="block text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600 mb-1.5">
              Ruang Ujian
            </label>
            <select
              id="filter-ruang-cbt"
              value={filterRuang}
              onChange={(e) => setFilterRuang(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] leading-[21px] border border-gray-200 rounded-[10px] bg-gray-50 focus:bg-white font-medium text-gray-800 outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="">Semua Ruang</option>
              {ruangList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nama_ruang}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-status-cbt" className="block text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600 mb-1.5">
              Status Kelulusan
            </label>
            <select
              id="filter-status-cbt"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] leading-[21px] border border-gray-200 rounded-[10px] bg-gray-50 focus:bg-white font-medium text-gray-800 outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="">Semua Status</option>
              <option value="lulus">Lulus (&ge; {KKM})</option>
              <option value="belum_tuntas">Belum Tuntas (&lt; {KKM})</option>
              <option value="belum_mulai">Belum Mulai</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-sort-cbt" className="block text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600 mb-1.5">
              Urutkan Berdasarkan
            </label>
            <select
              id="filter-sort-cbt"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[13px] leading-[21px] border border-gray-200 rounded-[10px] bg-gray-50 focus:bg-white font-medium text-gray-800 outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="nilai_desc">Nilai Tertinggi</option>
              <option value="peringkat_rombel_asc">Peringkat Rombel (Terbaik)</option>
              <option value="peringkat_rombel_desc">Peringkat Rombel (Terbawah)</option>
              {hasMultiRombelInSchedule && (
                <>
                  <option value="peringkat_angkatan_asc">Peringkat Angkatan (Terbaik)</option>
                  <option value="peringkat_angkatan_desc">Peringkat Angkatan (Terbawah)</option>
                </>
              )}
              <option value="nama_asc">Nama Siswa (A–Z)</option>
              <option value="nama_desc">Nama Siswa (Z–A)</option>
              <option value="nipd_asc">NIPD (Menaik)</option>
              <option value="nipd_desc">NIPD (Menurun)</option>
              <option value="ruang_asc">Ruang Ujian (Menaik)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100">
          <label className="inline-flex items-center gap-2 text-[13px] font-semibold text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={toggleRanking}
              onChange={(e) => setToggleRanking(e.target.checked)}
              className="rounded text-primary focus:ring-primary h-4 w-4"
            />
            <span>Tampilkan Kolom Peringkat</span>
          </label>

          <div className="flex items-center gap-3">
            <span className="text-[13px] text-gray-600 tabular-nums">
              Menampilkan <strong className="text-gray-900">{filteredAndSortedSesi.length}</strong> dari <strong className="text-gray-900">{sesiList.length}</strong> peserta
            </span>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold text-primary hover:bg-primaryContainer rounded-[10px] transition cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Reset Filter</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* TABEL DATA SISWA LENGKAP (Standar Pola 1 seperti CbtKisiKisi: overflow-clip langsung + .sticky-page-thead) */}
      <div
        role="region"
        aria-labelledby="leger-nilai-heading"
        className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip print:overflow-visible"
      >
        <table className="w-full text-left text-xs border-separate border-spacing-0">
          <caption className="sr-only">
            Laporan Hasil Ujian dan Leger Nilai CBT {jadwal?.nama_ujian || ''}
          </caption>
          <thead className="sticky-page-thead bg-primary text-white uppercase font-bold tracking-wider print:static">
            <tr>
              <th scope="col" className="py-3 px-2 text-center border-b border-indigo-900/40 whitespace-nowrap w-10">No</th>
              <th scope="col" className="py-3 px-2 border-b border-indigo-900/40 whitespace-nowrap">NIPD</th>
              <th scope="col" className="py-3 px-2 border-b border-indigo-900/40 whitespace-nowrap">NISN</th>
              <th scope="col" className="py-3 px-3 border-b border-indigo-900/40 whitespace-nowrap">Nama Siswa</th>
                <th scope="col" className="py-3 px-2 border-b border-indigo-900/40 whitespace-nowrap">Kelas</th>
                <th scope="col" className="py-3 px-2 border-b border-indigo-900/40 leading-tight">Ruang<br />Ujian</th>
                <th scope="col" className="py-3 px-2 text-center border-b border-indigo-900/40 whitespace-nowrap">Nilai</th>
                {toggleRanking && (
                  <th scope="col" className="py-3 px-2 text-center border-b border-indigo-900/40 leading-tight">
                    Peringkat<br />Rombel
                  </th>
                )}
                {showAngkatanRankCol && (
                  <th scope="col" className="py-3 px-2 text-center border-b border-indigo-900/40 leading-tight">
                    Peringkat<br />Angkatan
                  </th>
                )}
                <th scope="col" className="py-3 px-2 text-center border-b border-indigo-900/40 whitespace-nowrap">Keterangan</th>
                <th scope="col" className="py-3 px-2.5 text-center border-b border-indigo-900/40 leading-tight print:hidden">Aksi Guru<br />Mapel</th>
              </tr>
            </thead>
            <tbody className="font-medium">
              {loading ? (
                [1, 2, 3, 4, 5, 6].map((n) => (
                  <tr key={`skel-${n}`}>
                    <td colSpan={totalTableCols} className="p-2.5 border-b border-gray-100">
                      <div className="h-9 rounded-xl bg-gray-200 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : filteredAndSortedSesi.length === 0 ? (
                <tr>
                  <td colSpan={totalTableCols} className="py-8 text-center text-gray-400">
                    Tidak ada data siswa yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                filteredAndSortedSesi.map((s, idx) => {
                  const isLulus = s.status_kelulusan === 'lulus';
                  const isBelumTuntas = s.status_kelulusan === 'belum_tuntas';
                  const isMengerjakan = s.status_kelulusan === 'mengerjakan';

                  const rowBgClass = isLulus
                    ? 'bg-emerald-50/80 hover:bg-emerald-100/70'
                    : isBelumTuntas
                      ? 'bg-rose-50/80 hover:bg-rose-100/70'
                      : isMengerjakan
                        ? 'bg-amber-50/80 hover:bg-amber-100/70'
                        : 'bg-white hover:bg-gray-50/80';

                  const cellBorderClass = isLulus
                    ? 'border-b border-emerald-100'
                    : isBelumTuntas
                      ? 'border-b border-rose-100'
                      : isMengerjakan
                        ? 'border-b border-amber-100'
                        : 'border-b border-gray-100';

                  return (
                    <tr
                      key={s.id}
                      className={`${rowBgClass} transition`}
                      style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
                    >
                      <td className={`py-2.5 px-2 text-center text-gray-500 font-bold ${cellBorderClass}`}>{idx + 1}</td>
                      <td className={`py-2.5 px-2 text-gray-700 font-mono text-[11px] ${cellBorderClass} whitespace-nowrap`}>{s.data_siswa?.nipd || '-'}</td>
                      <td className={`py-2.5 px-2 text-gray-600 font-mono text-[11px] ${cellBorderClass} whitespace-nowrap`}>{s.data_siswa?.nisn || '-'}</td>
                      <th scope="row" className={`py-2.5 px-3 text-left font-bold text-gray-900 ${cellBorderClass} whitespace-nowrap`}>
                        {s.data_siswa?.nama_lengkap || '-'}
                      </th>
                      <td className={`py-2.5 px-2 text-gray-700 font-semibold ${cellBorderClass} whitespace-nowrap`}>{s.kelas_nama}</td>
                      <td className={`py-2.5 px-2 text-gray-600 ${cellBorderClass} whitespace-nowrap`}>{s.ruang_nama}</td>
                      <td className={`py-2.5 px-2 text-center ${cellBorderClass}`}>
                        {s.status === 'selesai' ? (
                          <span
                            className={`px-2 py-0.5 font-black text-xs sm:text-sm rounded-lg border ${
                              isLulus
                                ? 'bg-white/90 text-emerald-700 border-emerald-200'
                                : 'bg-white/90 text-rose-700 border-rose-200'
                            }`}
                          >
                            {s.nilai_akhir || 0}
                          </span>
                        ) : (
                          <span className="text-gray-400 font-bold">-</span>
                        )}
                      </td>

                      {toggleRanking && (
                        <td className={`py-2.5 px-2 text-center ${cellBorderClass} whitespace-nowrap`}>
                          {s.peringkat_rombel !== null ? (
                            <span
                              className="font-extrabold text-xs text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200"
                              title={`Peringkat di ${s.kelas_nama}`}
                            >
                              #{s.peringkat_rombel}
                            </span>
                          ) : (
                            <span className="text-gray-400 font-semibold">-</span>
                          )}
                        </td>
                      )}

                      {showAngkatanRankCol && (
                        <td className={`py-2.5 px-2 text-center ${cellBorderClass} whitespace-nowrap`}>
                          {s.peringkat_angkatan !== null ? (
                            <span
                              className="font-extrabold text-xs text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200"
                              title={`Peringkat Angkatan Kelas ${TINGKAT_ROMAN_LABEL[s.tingkat] || s.tingkat}`}
                            >
                              #{s.peringkat_angkatan}
                            </span>
                          ) : (
                            <span className="text-gray-400 font-semibold">-</span>
                          )}
                        </td>
                      )}

                      {/* Kolom Keterangan */}
                      <td className={`py-2.5 px-2 text-center ${cellBorderClass} whitespace-nowrap`}>
                        {isLulus ? (
                          <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-200 font-black rounded-lg text-[10px] uppercase tracking-wider">
                            LULUS
                          </span>
                        ) : isBelumTuntas ? (
                          <span className="px-2 py-0.5 bg-rose-100 text-rose-800 border border-rose-200 font-black rounded-lg text-[10px] uppercase tracking-wider">
                            BELUM TUNTAS
                          </span>
                        ) : isMengerjakan ? (
                          <span className="px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-200 font-black rounded-lg text-[10px] uppercase tracking-wider">
                            SEDANG UJIAN
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-slate-100 text-slate-600 border border-slate-200 font-black rounded-lg text-[10px] uppercase tracking-wider">
                            BELUM UJIAN
                          </span>
                        )}
                      </td>

                      {/* Kolom Aksi Guru Mapel */}
                      <td className={`py-2.5 px-2.5 text-center ${cellBorderClass} whitespace-nowrap print:hidden`}>
                        <div className="flex items-center justify-center gap-1">
                          {/* Tombol Tinjau Koreksi AI */}
                          <button
                            type="button"
                            onClick={() => openReviewModal(s)}
                            className="px-2 py-1 bg-white/90 hover:bg-white text-gray-700 border border-slate-200 font-semibold rounded-lg text-[11px] transition cursor-pointer shadow-2xs"
                            title="Tinjau & Koreksi Jawaban"
                          >
                            Tinjau AI
                          </button>

                          {/* Tombol Hitung Ulang Nilai Per Siswa (Remedial / Konversi Individual) */}
                          <button
                            type="button"
                            onClick={() => handleRecalculateSingleStudentScore(s)}
                            disabled={
                              s.status !== 'selesai' ||
                              !s.id ||
                              String(s.id).startsWith('draft_') ||
                              recalculatingStudentId === s.id ||
                              isRecalculatingScores ||
                              isBulkAiRegrading
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-semibold rounded-lg text-[11px] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
                            title={
                              s.status === 'selesai'
                                ? 'Hitung ulang & pilih skema konversi khusus untuk siswa ini'
                                : 'Siswa belum menyelesaikan ujian'
                            }
                          >
                            <RefreshCw
                              size={11}
                              className={recalculatingStudentId === s.id ? 'animate-spin' : ''}
                            />
                            <span>
                              {recalculatingStudentId === s.id ? 'Menghitung...' : 'Hitung Ulang'}
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
      </div>

      {/* Modal Review & Koreksi AI oleh Guru */}
      {isReviewModalOpen && selectedStudentAnswers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-2xl p-6 w-full max-w-3xl shadow-2xl my-8 max-h-[85vh] flex flex-col animate-in fade-in zoom-in-95">
            <div className="flex justify-between items-start border-b pb-4 shrink-0">
              <div>
                <h3 className="text-base font-bold text-primary flex items-center gap-2">
                  <Brain className="text-secondary" size={20} />
                  <span>Koreksi & Verifikasi Nilai Semantik AI</span>
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  Siswa: <strong>{selectedStudentAnswers.siswa?.nama_lengkap}</strong> (NISN:{' '}
                  {selectedStudentAnswers.siswa?.nisn})
                </p>
              </div>
              <button
                onClick={() => setIsReviewModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
              {reviewLoading ? (
                <div className="py-12 flex flex-col items-center justify-center text-gray-500 gap-2">
                  <RefreshCw size={24} className="animate-spin text-primary" />
                  <p className="text-xs font-semibold">Memuat lembar jawaban aktual siswa...</p>
                </div>
              ) : (() => {
                const activeReviewSoals = selectedStudentAnswers.soals || [];
                const evaluateIsBenar = (soal, ans) => {
                  const rawAns = ans?.jawaban_siswa;
                  const hasAns = rawAns !== undefined && rawAns !== null && String(rawAns).trim() !== '';
                  if (!hasAns) return false;
                  if (typeof ans?.is_benar === 'boolean') return ans.is_benar;
                  const jenis = normalizeJenisSoal(soal.jenis_soal);
                  if (jenis === 'pg') {
                    return String(rawAns).trim().toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
                  }
                  if (jenis === 'isian') {
                    return evaluateShortAnswer(rawAns, soal.kunci_jawaban, parseFloat(soal.bobot_nilai || 1)).isCorrect;
                  }
                  const bobot = parseFloat(soal.bobot_nilai || 1);
                  const sc = parseFloat(ans?.skor_final_guru ?? ans?.skor_ai ?? 0);
                  return sc >= bobot * 0.6;
                };

                const totalAnsweredCount = activeReviewSoals.filter((s) => {
                  const a = selectedStudentAnswers.answers.find((x) => Number(x.soal_id) === Number(s.id));
                  return a?.jawaban_siswa !== undefined && a?.jawaban_siswa !== null && String(a.jawaban_siswa).trim() !== '';
                }).length;
                const pgTotal = activeReviewSoals.filter((s) => normalizeJenisSoal(s.jenis_soal) === 'pg').length;
                const isianTotal = activeReviewSoals.filter((s) => normalizeJenisSoal(s.jenis_soal) === 'isian').length;
                const esaiTotal = activeReviewSoals.filter((s) => normalizeJenisSoal(s.jenis_soal) === 'esai').length;
                const wrongOrEmptyTotal = activeReviewSoals.filter((s) => {
                  const a = selectedStudentAnswers.answers.find((x) => Number(x.soal_id) === Number(s.id));
                  return !evaluateIsBenar(s, a);
                }).length;

                const visibleReviewSoals = activeReviewSoals.filter((s) => {
                  const jenis = normalizeJenisSoal(s.jenis_soal);
                  if (reviewFilterTab === 'pg') return jenis === 'pg';
                  if (reviewFilterTab === 'isian') return jenis === 'isian';
                  if (reviewFilterTab === 'esai') return jenis === 'esai';
                  if (reviewFilterTab === 'wrong') {
                    const a = selectedStudentAnswers.answers.find((x) => Number(x.soal_id) === Number(s.id));
                    return !evaluateIsBenar(s, a);
                  }
                  return true;
                });

                if (activeReviewSoals.length === 0) {
                  return (
                    <div className="py-10 text-center text-gray-500 text-xs">
                      Belum ada butir soal untuk sesi ujian siswa ini.
                    </div>
                  );
                }

                return (
                  <>
                    {/* Ringkasan & Filter Cepat Tinjau AI */}
                    <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-indigo-950">
                            Terjawab: <span className="text-emerald-700">{totalAnsweredCount}</span> / {activeReviewSoals.length} Butir
                          </span>
                          <span className="text-[11px] font-semibold text-indigo-800">
                            • Kelas: {selectedStudentAnswers.sesi?.kelas_nama || selectedStudentAnswers.siswa?.kelas || '-'} • Nilai: {selectedStudentAnswers.sesi?.nilai_akhir ?? 0}
                          </span>
                        </div>
                        {(isianTotal > 0 || esaiTotal > 0) &&
                          selectedStudentAnswers.sesi?.id &&
                          !String(selectedStudentAnswers.sesi.id).startsWith('draft_') && (
                            <button
                              type="button"
                              onClick={handleRegradeStudentWithAI}
                              disabled={isAiRegradingStudent}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 disabled:opacity-60 text-white text-[11px] font-bold shadow-xs transition cursor-pointer"
                            >
                              <Sparkles size={13} className={isAiRegradingStudent ? 'animate-spin' : ''} />
                              <span>{isAiRegradingStudent ? 'Mengoreksi AI...' : 'Koreksi Ulang AI'}</span>
                            </button>
                          )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { key: 'all', label: `Semua (${activeReviewSoals.length})` },
                          ...(pgTotal > 0 ? [{ key: 'pg', label: `PG (${pgTotal})` }] : []),
                          ...(isianTotal > 0 ? [{ key: 'isian', label: `Jawaban Singkat (${isianTotal})` }] : []),
                          ...(esaiTotal > 0 ? [{ key: 'esai', label: `Esai (${esaiTotal})` }] : []),
                          { key: 'wrong', label: `Salah / Kosong (${wrongOrEmptyTotal})` },
                        ].map((tab) => (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setReviewFilterTab(tab.key)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${reviewFilterTab === tab.key
                                ? 'bg-primary text-white shadow-2xs'
                                : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
                              }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {visibleReviewSoals.length === 0 ? (
                      <div className="py-8 text-center text-xs text-gray-500">
                        Tidak ada butir soal pada filter ini.
                      </div>
                    ) : (
                      visibleReviewSoals.map((soal) => {
                        const ans = selectedStudentAnswers.answers.find((a) => Number(a.soal_id) === Number(soal.id));
                        const currentScore = tempScores[soal.id] !== undefined ? tempScores[soal.id] : (ans?.skor_final_guru ?? ans?.skor_ai ?? 0);
                        const userAns = ans?.jawaban_siswa;
                        const hasAnswered = userAns !== undefined && userAns !== null && String(userAns).trim() !== '';
                        const isBenarEval = evaluateIsBenar(soal, ans);
                        const jenis = normalizeJenisSoal(soal.jenis_soal);
                        const displayNo = soal.displayNomor || soal.nomor_urut;
                        const sectionBadge = soal.sectionCode ? `Bagian ${soal.sectionCode} • ${soal.sectionLabel}` : jenis.toUpperCase();

                        const opsiList = parseOptions(soal.opsi_jawaban);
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
                          <div key={soal.id} className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-3">
                            <div className="flex flex-wrap justify-between items-start gap-2">
                              <div className="flex items-center gap-2">
                                <span className="w-6 h-6 rounded-lg bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0">
                                  {displayNo}
                                </span>
                                <span className="text-xs font-bold text-gray-700">
                                  {sectionBadge} • Bobot: {soal.bobot_nilai} Poin
                                </span>
                              </div>
                              <div className="flex items-center gap-2 bg-white px-3 py-1 rounded-xl border border-gray-200 shadow-2xs">
                                <span className="text-xs font-bold text-gray-600">Skor Guru:</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max={soal.bobot_nilai}
                                  value={currentScore}
                                  onChange={(e) =>
                                    setTempScores({ ...tempScores, [soal.id]: e.target.value })
                                  }
                                  className="w-16 p-1 text-center font-black text-xs border rounded-lg bg-blue-50/50 text-primary outline-none focus:ring-2 focus:ring-primary"
                                />
                              </div>
                            </div>

                            <div className="text-xs text-gray-900 font-medium whitespace-pre-wrap leading-relaxed">
                              <CbtMathRenderer text={soal.pertanyaan || ''} />
                            </div>

                            {soal.gambar_url && (
                              <img
                                src={soal.gambar_url}
                                alt={`Soal #${displayNo}`}
                                className="max-h-48 rounded-lg border border-gray-200 object-contain bg-white p-1"
                              />
                            )}

                            {/* Tampilan Pilihan Ganda: Langsung warnai hijau untuk kunci benar & merah untuk pilihan siswa yang salah */}
                            {isPg && (
                              <div className="space-y-1.5">
                                {!hasAnswered && (
                                  <p className="text-[11px] font-bold text-rose-600 italic">
                                    (Siswa tidak menjawab)
                                  </p>
                                )}
                                {opsiList.length > 0 ? (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {opsiList.map((op) => {
                                      const opId = String(op.id).toUpperCase();
                                      const isPicked = hasAnswered && opId === normalizedUserChoice;
                                      const isKey = opId === normalizedKeyChoice;
                                      return (
                                        <div
                                          key={opId}
                                          className={`px-3 py-2 rounded-xl border text-xs flex items-start gap-2.5 transition ${isPicked && isKey
                                              ? 'bg-emerald-100 border-emerald-500 text-emerald-950 font-bold'
                                              : isPicked && !isKey
                                                ? 'bg-rose-100 border-rose-500 text-rose-950 font-bold'
                                                : isKey
                                                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                                                  : 'bg-white border-gray-200 text-gray-700'
                                            }`}
                                        >
                                          <span
                                            className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-black shrink-0 mt-0.5 ${isKey
                                                ? 'bg-emerald-600 text-white'
                                                : isPicked
                                                  ? 'bg-rose-600 text-white'
                                                  : 'bg-gray-100 text-gray-600'
                                              }`}
                                          >
                                            {opId}
                                          </span>
                                          <div className="flex-1 min-w-0 space-y-1">
                                            <div className="flex items-start justify-between gap-2">
                                              <div className="min-w-0 leading-snug">
                                                <CbtMathRenderer text={op.text || '-'} inline />
                                              </div>
                                              {isKey ? (
                                                <span className="shrink-0 text-emerald-700 font-black">✓</span>
                                              ) : isPicked ? (
                                                <span className="shrink-0 text-rose-700 font-black">✗</span>
                                              ) : null}
                                            </div>
                                            {op.gambar_url && (
                                              <img
                                                src={op.gambar_url}
                                                alt={`Opsi ${opId}`}
                                                className="max-h-24 rounded-lg border border-gray-200 bg-white p-0.5 object-contain"
                                              />
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <p className="text-xs font-semibold text-gray-700">
                                    Pilihan Siswa:{' '}
                                    <span className={isBenarEval ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'}>
                                      {hasAnswered ? normalizedUserChoice : '-'}
                                    </span>{' '}
                                    • Kunci:{' '}
                                    <span className="text-emerald-700 font-bold">{normalizedKeyChoice || '-'}</span>
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Tampilan Jawaban Siswa, Kunci Resmi & Evaluasi AI: Jawaban Singkat */}
                            {isIsian && (
                              <div className="space-y-2 text-xs">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <div
                                    className={`p-3 rounded-xl border space-y-1 ${!hasAnswered
                                        ? 'bg-rose-50/50 border-rose-200'
                                        : isBenarEval
                                          ? 'bg-emerald-50/60 border-emerald-300'
                                          : 'bg-rose-50/60 border-rose-300'
                                      }`}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[11px] font-extrabold text-gray-800">
                                        Jawaban yang Diketik Siswa:
                                      </span>
                                      {hasAnswered && (
                                        <span
                                          className={`text-[10px] font-black px-1.5 py-0.5 rounded ${isBenarEval
                                              ? 'bg-emerald-600 text-white'
                                              : 'bg-rose-600 text-white'
                                            }`}
                                        >
                                          {isBenarEval ? 'Benar ✓' : 'Salah ✗'}
                                        </span>
                                      )}
                                    </div>
                                    {hasAnswered ? (
                                      <div className="bg-white p-2 rounded-lg border border-gray-200">
                                        <p className={`font-bold ${isBenarEval ? 'text-emerald-800' : 'text-rose-800'}`}>
                                          &ldquo;<CbtMathRenderer text={String(userAns)} inline />&rdquo;
                                        </p>
                                        <span className="text-[10px] text-gray-500 font-semibold">
                                          ({studentWordCount} kata)
                                        </span>
                                      </div>
                                    ) : (
                                      <p className="text-rose-600 italic font-semibold">(Siswa tidak menjawab)</p>
                                    )}
                                  </div>

                                  <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-200 space-y-1">
                                    <span className="text-[11px] font-extrabold text-amber-900 block">
                                      Kunci Jawaban Resmi:
                                    </span>
                                    <div className="bg-white p-2 rounded-lg border border-amber-200 font-bold text-amber-950">
                                      &ldquo;<CbtMathRenderer text={soal.kunci_jawaban || '-'} inline />&rdquo;
                                    </div>
                                  </div>
                                </div>

                                <div className="p-2.5 bg-purple-50 rounded-xl border border-purple-200 space-y-1">
                                  <div className="flex items-center justify-between flex-wrap gap-1">
                                    <span className="text-[11px] font-bold text-purple-900 flex items-center gap-1.5">
                                      <Brain size={13} className="text-purple-700" /> Evaluasi Semantik AI (Jawaban Singkat):
                                    </span>
                                    {ans?.skor_ai !== null && ans?.skor_ai !== undefined && (
                                      <span className="text-[10px] font-black px-2 py-0.5 bg-purple-200 text-purple-900 rounded-full">
                                        Rekomendasi Skor AI: {ans.skor_ai} / {soal.bobot_nilai} Poin
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-purple-900 text-[11px] leading-relaxed font-medium">
                                    {ans?.feedback_ai ||
                                      (ans?.skor_ai !== null && ans?.skor_ai !== undefined
                                        ? `AI mengevaluasi kesesuaian makna jawaban singkat siswa dengan kunci resmi dan memberikan skor ${ans.skor_ai} poin.`
                                        : 'Belum ada evaluasi AI untuk jawaban ini. Klik "Koreksi Ulang AI" di atas untuk menilai dengan AI.')}
                                  </p>
                                </div>
                              </div>
                            )}

                            {/* Tampilan Jawaban Siswa, Rubrik Resmi & Evaluasi AI: Esai / Uraian */}
                            {isEsai && (
                              <div className="space-y-2 text-xs">
                                <div className="p-3 bg-indigo-50/50 rounded-xl border-2 border-indigo-200 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-extrabold text-indigo-950">
                                      Jawaban Uraian yang Diketik Siswa:
                                    </span>
                                    {hasAnswered && (
                                      <span className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 text-[10px] font-extrabold text-indigo-800">
                                        {studentWordCount} kata
                                      </span>
                                    )}
                                  </div>
                                  {hasAnswered ? (
                                    <div className="text-gray-900 whitespace-pre-wrap leading-relaxed font-medium bg-white p-3 rounded-lg border border-indigo-100">
                                      <CbtMathRenderer text={String(userAns)} />
                                    </div>
                                  ) : (
                                    <p className="text-rose-600 italic font-semibold bg-white p-2.5 rounded-lg border border-rose-200">
                                      (Siswa tidak menjawab)
                                    </p>
                                  )}
                                </div>

                                {soal.rubrik_esai && (
                                  <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200 space-y-1">
                                    <span className="text-[11px] font-extrabold text-blue-900 block">
                                      Rubrik / Kunci Jawaban Resmi Guru:
                                    </span>
                                    <div className="text-blue-950 text-[11px] whitespace-pre-wrap leading-relaxed bg-white/80 p-2.5 rounded-lg border border-blue-100">
                                      <CbtMathRenderer text={soal.rubrik_esai} />
                                    </div>
                                  </div>
                                )}

                                <div className="p-3 bg-purple-50 rounded-xl border border-purple-200 space-y-1.5">
                                  <div className="flex items-center justify-between flex-wrap gap-1">
                                    <span className="text-[11px] font-bold text-purple-900 flex items-center gap-1.5">
                                      <Brain size={13} className="text-purple-700" /> Evaluasi Semantik Model AI:
                                    </span>
                                    {ans?.skor_ai !== null && ans?.skor_ai !== undefined && (
                                      <span className="text-[10px] font-black px-2 py-0.5 bg-purple-200 text-purple-900 rounded-full">
                                        Rekomendasi Skor AI: {ans.skor_ai} / {soal.bobot_nilai} Poin
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-purple-900 text-[11px] leading-relaxed font-medium">
                                    {ans?.feedback_ai ||
                                      (ans?.skor_ai !== null && ans?.skor_ai !== undefined
                                        ? `Model AI mengevaluasi kesesuaian uraian siswa dengan kata kunci pada rubrik guru dan memberikan rekomendasi skor ${ans.skor_ai} poin.`
                                        : 'Belum ada evaluasi AI untuk jawaban ini.')}
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </>
                );
              })()}
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t shrink-0">
              <button
                type="button"
                onClick={() => setIsReviewModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveGuruReview}
                className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md"
              >
                Simpan Penilaian
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Overlay Progress Koreksi AI Massal */}
      {isBulkAiRegrading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-indigo-100 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
              <Sparkles size={24} className="animate-spin" />
            </div>
            <h4 className="text-sm font-black text-gray-900">Koreksi AI Semantik Sedang Berjalan</h4>
            <p className="text-xs text-gray-600 leading-relaxed">
              {bulkAiProgressText || 'Menganalisis kesesuaian makna Jawaban Singkat & Esai siswa...'}
            </p>
          </div>
        </div>
      )}

      <style>{`
        @media print {
          body {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
    </div>
  );
}
