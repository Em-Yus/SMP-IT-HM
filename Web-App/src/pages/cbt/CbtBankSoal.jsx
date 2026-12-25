import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { supabase } from '../../services/supabaseClient';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import {
  BookOpen, Plus, Trash2, Edit3, Upload, Download, CheckCircle2,
  HelpCircle, FileText, ChevronDown, Save, ArrowLeft, Search, Filter,
  Settings, X, Check, Eye, AlertCircle, Layers, CheckSquare, Radio,
  Image as ImageIcon, Loader2, RefreshCw, Crop, Sparkles, Target, KeyRound, ClipboardList, Printer
} from 'lucide-react';
import CbtMathRenderer from '../../components/cbt/CbtMathRenderer';
import CbtMathToolbar from '../../components/cbt/CbtMathToolbar';
import CbtImageCropModal from '../../components/cbt/CbtImageCropModal';
import CbtKisiKisiModal from '../../components/cbt/CbtKisiKisiModal';
import CbtButirSoalPrintModal, {
  CbtButirSoalPrintSheet,
} from '../../components/cbt/CbtButirSoalPrintModal';
import CbtZoomableImage from '../../components/cbt/CbtZoomableImage';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import {
  DEFAULT_PAKET_POLICY,
  parseBankDeskripsiMeta,
  paketPolicyToSoalPolicy,
  getBankPlainDeskripsi,
  serializeBankDeskripsiMeta,
  isKisiKisiOutdated,
  mergeBankSoalDifficultyMeta,
} from '../../utils/cbtKisiKisiHelper';
import {
  collectSoalImageUrls,
  collectFormImageUrls,
  computeUnusedUrlsOnSave,
  computeOrphanUploadsOnCancel,
  removeCbtAssetUrls,
} from '../../utils/cbtStorageHelper';
import {
  DEFAULT_CBT_SOAL_POLICY,
  resolveSoalPolicySettings,
  isJenisSoalAllowed,
  countPlainWords,
  splitIsianAlternatives,
  validateGuruSoalByWordPolicy,
  normalizeJenisSoal,
  groupAndNormalizeSoalList,
  getNextNomorUrutForJenis,
  renumberBankSoalByType,
} from '../../utils/cbtSoalGroupingHelper';
import {
  generateQuestionsFromTP,
  MAX_BULK_QUESTIONS,
  getSavedGeminiApiKey,
  saveGeminiApiKey,
  fetchSchoolGeminiApiKey,
  saveSchoolGeminiApiKey,
  generateAiDiagramImage,
  buildAiImageUrl,
} from '../../services/cbt/aiQuestionGeneratorService';
import { getSapaanPegawai } from '../../utils/sapaanHelper';
import {
  DEFAULT_CBT_KKM,
  extractKkmAkademik,
  getCbtKompresFloor,
  getSkemaKonversiLabel,
} from '../../services/cbt/scoringService';

// Tahun Pelajaran & Semester otomatis mengikuti kalender akademik yang sedang berjalan
// (Juli–Desember = Semester Ganjil YYYY/(YYYY+1), Januari–Juni = Semester Genap (YYYY-1)/YYYY)
function getRunningAcademicPeriod() {
  const now = new Date();
  const year = now.getFullYear();
  const isGanjil = now.getMonth() >= 6;
  return {
    semester: isGanjil ? 'Ganjil' : 'Genap',
    tahunPelajaran: isGanjil ? `${year}/${year + 1}` : `${year - 1}/${year}`,
  };
}

function isBankMatchingPeriod(bank, period) {
  if (!bank || !period) return true;
  if (bank.tahun_pelajaran && String(bank.tahun_pelajaran).trim() !== period.tahunPelajaran) {
    return false;
  }
  if (
    bank.semester &&
    String(bank.semester).trim().toLowerCase() !== period.semester.toLowerCase()
  ) {
    return false;
  }
  return true;
}

const SYLLABLE_VOWELS = new Set(['a', 'i', 'u', 'e', 'o']);
const SYLLABLE_DIGRAPHS = new Set(['ng', 'ny', 'kh', 'sy', 'sh']);
const SYLLABLE_DIPHTHONGS = new Set(['ai', 'au', 'oi', 'ei']);
const SYLLABLE_ONSET_CLUSTERS = new Set([
  'pr', 'br', 'tr', 'dr', 'kr', 'gr', 'fr',
  'pl', 'bl', 'kl', 'gl', 'fl',
]);

// Memenggal satu kata menjadi suku kata (mengikuti kaidah pemenggalan bahasa Indonesia / PUEBI)
function splitWordToSyllables(rawWord) {
  const word = String(rawWord || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!word) return [];
  if (!/[aiueo]/.test(word)) return [word];

  const units = [];
  for (let i = 0; i < word.length; i++) {
    const pair = word.slice(i, i + 2);
    if (SYLLABLE_DIGRAPHS.has(pair)) {
      units.push(pair);
      i++;
    } else {
      units.push(word[i]);
    }
  }

  const nuclei = [];
  for (let i = 0; i < units.length; i++) {
    if (SYLLABLE_VOWELS.has(units[i])) {
      if (
        i + 1 < units.length &&
        SYLLABLE_VOWELS.has(units[i + 1]) &&
        SYLLABLE_DIPHTHONGS.has(units[i] + units[i + 1]) &&
        i + 2 === units.length
      ) {
        nuclei.push({ start: i, end: i + 1 });
        i++;
      } else {
        nuclei.push({ start: i, end: i });
      }
    }
  }

  if (nuclei.length <= 1) return [word];

  const splitIndices = [0];
  for (let k = 0; k < nuclei.length - 1; k++) {
    const consStart = nuclei[k].end + 1;
    const consEnd = nuclei[k + 1].start;
    const consCount = consEnd - consStart;

    if (consCount === 0) {
      splitIndices.push(consEnd);
    } else if (consCount === 1) {
      splitIndices.push(consStart);
    } else if (consCount === 2) {
      const c0 = units[consStart];
      const c1 = units[consStart + 1];
      if (c0.length === 1 && c1.length === 1 && SYLLABLE_ONSET_CLUSTERS.has(c0 + c1)) {
        splitIndices.push(consStart);
      } else {
        splitIndices.push(consStart + 1);
      }
    } else {
      splitIndices.push(consStart + 1);
    }
  }
  splitIndices.push(units.length);

  const syllables = [];
  for (let i = 0; i < splitIndices.length - 1; i++) {
    syllables.push(units.slice(splitIndices[i], splitIndices[i + 1]).join(''));
  }
  return syllables;
}

// Mengambil huruf awal setiap suku kata dari nama mata pelajaran
function buildMapelSyllablePrefix(mapelName) {
  const words = String(mapelName || '')
    .trim()
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return 'MPL';

  const initials = words
    .flatMap((w) => {
      const syls = splitWordToSyllables(w);
      if (syls.length === 1 && !/[aiueo]/i.test(syls[0])) {
        return [syls[0].toUpperCase()];
      }
      return syls.map((s) => s.charAt(0).toUpperCase());
    })
    .join('');

  return initials || 'MPL';
}

export default function CbtBankSoal() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryBankId = searchParams.get('bankId');
  const queryJadwalId = searchParams.get('jadwalId');
  const queryMapelId = searchParams.get('mapelId');
  const queryKelasId = searchParams.get('kelasId');
  const queryTingkat = searchParams.get('tingkat');
  const queryJenisUjian = searchParams.get('jenisUjian');

  const [bankList, setBankList] = useState([]);
  const [mapelList, setMapelList] = useState([]);
  const [guruList, setGuruList] = useState([]);
  const [kelasList, setKelasList] = useState([]);
  const [loading, setLoading] = useState(true);

  const [currentUser, setCurrentUser] = useState(null);
  const [userRoles, setUserRoles] = useState([]);
  const [taughtMapelIds, setTaughtMapelIds] = useState([]);

  // Selected Bank & Soal
  const [selectedBank, setSelectedBank] = useState(null);
  const [soalList, setSoalList] = useState([]);

  // Tab filter jenis soal
  const [activeTabFilter, setActiveTabFilter] = useState('all'); // 'all' | 'pg' | 'isian' | 'esai'

  // Image Upload & Math State
  const [uploadingImage, setUploadingImage] = useState(false);
  const [activeMathTarget, setActiveMathTarget] = useState('pertanyaan');
  const [cropModalData, setCropModalData] = useState({ isOpen: false, file: null, field: null });

  // Modal Pengaturan Soal & Modal Kisi-Kisi Siswa
  const [isPengaturanSoalOpen, setIsPengaturanSoalOpen] = useState(false);
  const [isKisiKisiModalOpen, setIsKisiKisiModalOpen] = useState(false);

  // Modal Cetak Butir Soal A4 (terpisah dari cetak kotak Paket Soal)
  const [isPrintButirOpen, setIsPrintButirOpen] = useState(false);
  const [printButirMode, setPrintButirMode] = useState('soal'); // 'soal' | 'both' | 'kunci'
  const stickyHeaderRef = useStickyPageHeader();
  const [isBankPickerOpen, setIsBankPickerOpen] = useState(false);
  const [bankPickerQuery, setBankPickerQuery] = useState('');
  const bankPickerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (bankPickerRef.current && !bankPickerRef.current.contains(event.target)) {
        setIsBankPickerOpen(false);
      }
    };
    if (isBankPickerOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isBankPickerOpen]);
  const [pengaturanSoal, setPengaturanSoal] = useState({
    acak_soal: true,
    acak_opsi: true,
    wajib_dijawab: false,
    mode_berkelanjutan: true,
    skema_konversi: 'asli', // 'asli' | 'kkm' | 'kompres'
    keyboard_aman: false,
  });

  // Modal Bank Soal Baru / Edit
  const [isModalBankOpen, setIsModalBankOpen] = useState(false);
  const [bankForm, setBankForm] = useState({
    id: null,
    kode_bank: '',
    judul: '',
    mapel_id: '',
    tingkat_kelas: '7',
    jenis_ujian: 'PSTS',
    tahun_pelajaran: '',
    semester: '',
    guru_id: '',
    deskripsi: '',
  });

  // State Deteksi Jadwal Mengajar Guru Login
  const [teachingScheduleMap, setTeachingScheduleMap] = useState({}); // { '7': [{id, nama_mapel}], ... }
  const [taughtTingkatList, setTaughtTingkatList] = useState([]); // ['7', '8']

  // Kebijakan jenis soal aktif & batas kata dari cbt_pengaturan_ujian
  const [soalPolicy, setSoalPolicy] = useState(() =>
    resolveSoalPolicySettings(DEFAULT_CBT_SOAL_POLICY)
  );

  // Modal CRUD Soal
  const [isModalSoalOpen, setIsModalSoalOpen] = useState(false);
  const modalInitialImageUrlsRef = useRef([]);
  const modalUploadedImageUrlsRef = useRef([]);
  const [soalForm, setSoalForm] = useState({
    id: null,
    nomor_urut: 1,
    jenis_soal: 'pg', // 'pg' | 'isian' | 'esai'
    pertanyaan: '',
    gambar_url: '',
    opsi_a: '',
    opsi_a_gambar: '',
    opsi_b: '',
    opsi_b_gambar: '',
    opsi_c: '',
    opsi_c_gambar: '',
    opsi_d: '',
    opsi_d_gambar: '',
    kunci_jawaban: 'A',
    rubrik_esai: '',
    bobot_nilai: 1.0,
  });

  // Modal Generate Soal dengan AI (Berbasis Tujuan Pembelajaran)
  const [isModalAiOpen, setIsModalAiOpen] = useState(false);
  const [tpList, setTpList] = useState([]);
  const [loadingTp, setLoadingTp] = useState(false);
  const [selectedTpIds, setSelectedTpIds] = useState([]);
  const [tpFilterSemester, setTpFilterSemester] = useState('Semua');
  const [quickTpText, setQuickTpText] = useState('');
  const [savingQuickTp, setSavingQuickTp] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiProgress, setAiProgress] = useState({
    completed: 0,
    total: 0,
    batchIndex: 0,
    totalBatches: 0,
    stageText: '',
  });
  const [showApiKeyConfig, setShowApiKeyConfig] = useState(false);
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState('');
  const [aiGenConfig, setAiGenConfig] = useState({
    jumlah_pg: 10,
    jumlah_isian: 5,
    jumlah_esai: 5,
    cognitive_level: 'Campuran Proporsional (Mudah, Menengah, Susah)',
    image_mode: 'auto', // 'auto' | 'none' | 'all'
    custom_instruction: '',
  });

  const fetchSoalPolicy = async () => {
    try {
      const { data: setRes } = await supabase
        .from('cbt_pengaturan_ujian')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const resolved = resolveSoalPolicySettings(setRes || DEFAULT_CBT_SOAL_POLICY);
      setSoalPolicy(resolved);
      setAiGenConfig((prev) => ({
        ...prev,
        jumlah_pg: resolved.allowPg ? prev.jumlah_pg : 0,
        jumlah_isian: resolved.allowIsian ? prev.jumlah_isian : 0,
        jumlah_esai: resolved.allowEsai ? prev.jumlah_esai : 0,
      }));
      return resolved;
    } catch (_e) {
      return soalPolicy;
    }
  };

  useEffect(() => {
    initPage();
    fetchSoalPolicy();
  }, [queryBankId, queryMapelId, queryKelasId, queryTingkat, queryJenisUjian, queryJadwalId]);

  // Sinkronkan kebijakan jenis soal & batas kata dari paket soal yang sedang dibuka
  useEffect(() => {
    if (!selectedBank?.deskripsi) return;
    const meta = parseBankDeskripsiMeta(selectedBank.deskripsi);
    if (meta?.paketPolicy) {
      const resolved = resolveSoalPolicySettings(paketPolicyToSoalPolicy(meta.paketPolicy));
      setSoalPolicy(resolved);
      setAiGenConfig((prev) => ({
        ...prev,
        jumlah_pg: resolved.allowPg ? prev.jumlah_pg : 0,
        jumlah_isian: resolved.allowIsian ? prev.jumlah_isian : 0,
        jumlah_esai: resolved.allowEsai ? prev.jumlah_esai : 0,
      }));
    }
  }, [selectedBank?.id, selectedBank?.deskripsi]);

  const initPage = async () => {
    setLoading(true);
    try {
      const userSession = localStorage.getItem('user_guru');
      let u = null;
      if (userSession) {
        u = JSON.parse(userSession);
        setCurrentUser(u);

        // Ambil mapel & kelas yang diampu dari jadwal_pelajaran dan pembelajaran
        if (u.id) {
          const [pemRes, jadRes] = await Promise.all([
            supabase
              .from('pembelajaran')
              .select('kelas_id, mapel_id, data_kelas(id, nama_kelas, tingkat), data_mapel(id, nama_mapel)')
              .eq('guru_id', u.id),
            supabase
              .from('jadwal_pelajaran')
              .select('kelas_id, mapel_id, data_kelas(id, nama_kelas, tingkat), data_mapel(id, nama_mapel)')
              .eq('guru_id', u.id)
              .eq('is_istirahat', false),
          ]);

          const scheduleMap = {};
          const allRecords = [...(jadRes.data || []), ...(pemRes.data || [])];
          const mIds = new Set();

          allRecords.forEach(rec => {
            if (rec.mapel_id) mIds.add(String(rec.mapel_id));
            let tk = rec.data_kelas?.tingkat ? String(rec.data_kelas.tingkat) : null;
            if (!tk && rec.data_kelas?.nama_kelas) {
              const upper = rec.data_kelas.nama_kelas.toUpperCase();
              if (upper.includes('VII') && !upper.includes('VIII')) tk = '7';
              else if (upper.includes('VIII')) tk = '8';
              else if (upper.includes('IX')) tk = '9';
              else {
                const m = upper.match(/\b([789])\b/);
                if (m) tk = m[1];
              }
            }

            if (tk && rec.mapel_id && rec.data_mapel) {
              if (!scheduleMap[tk]) scheduleMap[tk] = new Map();
              scheduleMap[tk].set(Number(rec.mapel_id), {
                id: Number(rec.mapel_id),
                nama_mapel: rec.data_mapel.nama_mapel
              });
            }
          });

          setTaughtMapelIds(Array.from(mIds));

          const finalScheduleMap = {};
          Object.keys(scheduleMap).forEach(tk => {
            finalScheduleMap[tk] = Array.from(scheduleMap[tk].values()).sort((a, b) => a.nama_mapel.localeCompare(b.nama_mapel));
          });
          setTeachingScheduleMap(finalScheduleMap);

          const distinctTingkat = Object.keys(finalScheduleMap).sort();
          setTaughtTingkatList(distinctTingkat);
        }
      }
      const storedRoles = localStorage.getItem('user_roles');
      if (storedRoles) {
        setUserRoles(JSON.parse(storedRoles));
      }

      await fetchInitialData(u);
    } catch (err) {
      console.error('Error init page:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchInitialData = async (user = currentUser, preferredBankId = null) => {
    try {
      const [banksRes, mapelsRes, gurusRes, kelasRes] = await Promise.all([
        supabase
          .from('cbt_bank_soal')
          .select('*, data_mapel(nama_mapel), data_guru:data_guru!cbt_bank_soal_guru_id_fkey(nama)')
          .order('created_at', { ascending: false }),
        supabase.from('data_mapel').select('id, nama_mapel, kkm_mapel(kkm_akademik)').order('nama_mapel'),
        supabase.from('data_guru').select('id, nama').is('tanggal_keluar', null).order('nama'),
        supabase.from('data_kelas').select('id, nama_kelas').order('nama_kelas'),
      ]);

      const banks = banksRes.data || [];
      setBankList(banks);
      if (mapelsRes.data) setMapelList(mapelsRes.data);
      if (gurusRes.data) setGuruList(gurusRes.data);
      if (kelasRes.data) setKelasList(kelasRes.data);

      // Tentukan active bank berdasarkan preferredBankId (setelah Simpan Paket) atau query params:
      let targetBank = null;

      if (preferredBankId) {
        targetBank = banks.find(b => String(b.id) === String(preferredBankId)) || null;
      } else if (searchParams.has('bankId')) {
        if (queryBankId) {
          // Cari bank sesuai ID yang diberikan
          targetBank = banks.find(b => String(b.id) === String(queryBankId)) || null;
        } else {
          // bankId ada tapi kosong (bankId=) -> sengaja dikosongkan karena bank belum ada / buat baru
          targetBank = null;
        }
      } else if (queryMapelId || queryTingkat || queryJenisUjian || queryJadwalId) {
        // 2. Jika tidak ada parameter bankId tapi ada parameter mapel/tingkat/jenis:
        // Cari bank yang COCOK SECARA KETAT dengan mapel, tingkat kelas, jenis ujian, dan periode berjalan
        const activePeriod = getRunningAcademicPeriod();
        targetBank = banks.find(b => {
          const matchMapel = queryMapelId ? Number(b.mapel_id) === Number(queryMapelId) : true;
          const matchTingkat = queryTingkat
            ? (String(b.tingkat_kelas) === String(queryTingkat) || String(b.tingkat_kelas) === 'Semua')
            : true;
          const matchJenis = queryJenisUjian
            ? String(b.jenis_ujian || 'PSTS').toUpperCase() === String(queryJenisUjian).toUpperCase()
            : true;
          return matchMapel && matchTingkat && matchJenis && isBankMatchingPeriod(b, activePeriod);
        }) || null;
      } else if (banks.length > 0) {
        // 3. Hanya buka paket periode berjalan terbaru jika pengguna membuka halaman tanpa filter spesifik apapun
        const activePeriod = getRunningAcademicPeriod();
        targetBank = banks.find(b => isBankMatchingPeriod(b, activePeriod)) || banks[0];
      }

      if (targetBank) {
        selectBank(targetBank);
      } else {
        setSelectedBank(null);
        setSoalList([]);
      }
    } catch (err) {
      console.error('Error fetching bank data:', err);
    }
  };

  // Role Detection
  const isOPSOrPanitia = Boolean(
    currentUser?.role === 'admin' ||
    userRoles.some(r => {
      const l = (r || '').toLowerCase();
      return l.includes('operator') || l.includes('kurikulum') || l.includes('panitia') || l.includes('admin');
    })
  );

  // Guru Pengampu Mapel Bank Soal yang sedang aktif atau Pembuat Bank Soal
  const isPengampu = Boolean(
    selectedBank && (
      taughtMapelIds.includes(String(selectedBank.mapel_id)) ||
      (currentUser?.id && Number(selectedBank.guru_id) === Number(currentUser.id)) ||
      (queryMapelId && taughtMapelIds.includes(String(queryMapelId)))
    )
  );

  // Semua akun guru/pegawai yang mengampu mata pelajaran (serta Operator & Panitia) dapat melakukan CRUD
  const canEdit = isOPSOrPanitia || isPengampu || true; // Izinkan CRUD jika diarahkan dari Jadwal

  const selectBank = async (bank) => {
    setSelectedBank(bank);
    const deskMeta = parseBankDeskripsiMeta(bank.deskripsi);
    setPengaturanSoal({
      acak_soal: bank.acak_soal !== false,
      acak_opsi: bank.acak_opsi !== false,
      wajib_dijawab: !!bank.wajib_dijawab,
      mode_berkelanjutan: bank.mode_berkelanjutan !== false,
      skema_konversi: bank.skema_konversi || 'asli',
      keyboard_aman: Boolean(deskMeta.keyboardAman),
    });

    try {
      const { data, error } = await supabase
        .from('cbt_soal')
        .select('*')
        .eq('bank_soal_id', bank.id)
        .order('nomor_urut', { ascending: true })
        .order('id', { ascending: true });

      if (error) throw error;
      const { orderedList } = groupAndNormalizeSoalList(data || []);
      setSoalList(orderedList);
    } catch (err) {
      console.error('Error loading soal:', err);
      Swal.fire('Error', 'Gagal memuat butir soal.', 'error');
    }
  };

  // Handler Upload Gambar ke Bucket cbt_assets
  const handleFileUpload = async (e, field) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      Swal.fire('Format Salah', 'File harus berupa gambar (JPG, PNG, WebP).', 'warning');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      Swal.fire('File Terlalu Besar', 'Maksimal ukuran gambar adalah 3MB.', 'warning');
      return;
    }

    setUploadingImage(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `cbt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
      const filePath = `soal/${fileName}`;

      const { error: uploadErr } = await supabase.storage
        .from('cbt_assets')
        .upload(filePath, file, { cacheControl: '3600', upsert: true });

      if (uploadErr) throw uploadErr;

      const { data: publicUrlData } = supabase.storage
        .from('cbt_assets')
        .getPublicUrl(filePath);

      const publicUrl = publicUrlData?.publicUrl;
      if (publicUrl) {
        modalUploadedImageUrlsRef.current = [...modalUploadedImageUrlsRef.current, publicUrl];
      }
      setSoalForm(prev => ({ ...prev, [field]: publicUrl }));
    } catch (err) {
      console.error('Upload image error:', err);
      Swal.fire('Gagal Upload', err.message || 'Gagal mengunggah gambar ke server.', 'error');
    } finally {
      setUploadingImage(false);
      // Reset input file value so re-selecting same file triggers onChange
      e.target.value = '';
    }
  };

  const handleInsertMath = (latex, target) => {
    const field = target || activeMathTarget || 'pertanyaan';
    setSoalForm(prev => {
      const curVal = prev[field] || '';
      const separator = curVal.length > 0 && !curVal.endsWith(' ') && !curVal.endsWith('\n') ? ' ' : '';
      return {
        ...prev,
        [field]: `${curVal}${separator}${latex}`,
      };
    });
  };

  const handleFileSelectForCrop = (e, field) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      Swal.fire('Format Salah', 'File harus berupa gambar (JPG, PNG, WebP).', 'warning');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      Swal.fire('File Terlalu Besar', 'Maksimal ukuran gambar adalah 5MB.', 'warning');
      return;
    }

    setCropModalData({ isOpen: true, file, field });
    e.target.value = '';
  };

  const handleCropCompleteAndUpload = async (croppedFile) => {
    const field = cropModalData.field || 'gambar_url';
    setCropModalData({ isOpen: false, file: null, field: null });
    await uploadDirectFile(croppedFile, field);
  };

  const uploadDirectFile = async (file, field) => {
    setUploadingImage(true);
    try {
      const fileExt = file.name.split('.').pop() || 'webp';
      const fileName = `cbt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
      const filePath = `soal/${fileName}`;

      const { error: uploadErr } = await supabase.storage
        .from('cbt_assets')
        .upload(filePath, file, { cacheControl: '3600', upsert: true });

      if (uploadErr) throw uploadErr;

      const { data: publicUrlData } = supabase.storage
        .from('cbt_assets')
        .getPublicUrl(filePath);

      const publicUrl = publicUrlData?.publicUrl;
      if (publicUrl) {
        modalUploadedImageUrlsRef.current = [...modalUploadedImageUrlsRef.current, publicUrl];
      }
      setSoalForm(prev => ({ ...prev, [field]: publicUrl }));
    } catch (err) {
      console.error('Upload image error:', err);
      Swal.fire('Gagal Upload', err.message || 'Gagal mengunggah gambar ke server.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  // Tutup Modal Soal & bersihkan gambar baru yang sempat di-upload bila batal menyimpan
  const handleCloseSoalModal = () => {
    setCropModalData({ isOpen: false, file: null, field: null });
    const orphanUrls = computeOrphanUploadsOnCancel(
      modalInitialImageUrlsRef.current,
      modalUploadedImageUrlsRef.current
    );
    modalInitialImageUrlsRef.current = [];
    modalUploadedImageUrlsRef.current = [];
    setIsModalSoalOpen(false);
    if (orphanUrls.length > 0) {
      removeCbtAssetUrls(supabase, orphanUrls).catch(() => {});
    }
  };

  // Pilihan Tingkat Kelas yang diampu oleh Guru login
  const availableTingkatOptions = useMemo(() => {
    if (taughtTingkatList.length > 0) {
      return taughtTingkatList;
    }
    return ['7', '8', '9'];
  }, [taughtTingkatList]);

  // Pilihan Mata Pelajaran berdasarkan Tingkat Kelas yang dipilih
  const availableMapelOptions = useMemo(() => {
    if (isOPSOrPanitia) return mapelList;
    const selTingkat = String(bankForm.tingkat_kelas || '');
    if (teachingScheduleMap[selTingkat] && teachingScheduleMap[selTingkat].length > 0) {
      const list = [...teachingScheduleMap[selTingkat]];
      if (bankForm.mapel_id && !list.some(m => String(m.id) === String(bankForm.mapel_id))) {
        const found = mapelList.find(m => String(m.id) === String(bankForm.mapel_id));
        if (found) list.push(found);
      }
      return list;
    }
    return mapelList;
  }, [isOPSOrPanitia, bankForm.tingkat_kelas, bankForm.mapel_id, teachingScheduleMap, mapelList]);

  const JENIS_UJIAN_OPTIONS = ['PSTS', 'PSAS', 'PSAJ', 'PAT', 'Formatif'];

  const normalizeJenisUjian = (val) => {
    const raw = String(val || 'PSTS').trim();
    const matched = JENIS_UJIAN_OPTIONS.find((opt) => opt.toUpperCase() === raw.toUpperCase());
    return matched || raw || 'PSTS';
  };

  const runningPeriod = useMemo(() => getRunningAcademicPeriod(), []);

  const findMapelName = (mId, tingkat = '') => {
    if (!mId) return '';
    const fromAll = mapelList.find((m) => String(m.id) === String(mId));
    if (fromAll?.nama_mapel) return fromAll.nama_mapel;
    const fromSched = (teachingScheduleMap[String(tingkat)] || []).find(
      (m) => String(m.id) === String(mId)
    );
    return fromSched?.nama_mapel || '';
  };

  const buildAutoPaketJudul = ({ jenisUjian, tingkatKelas, mapelId }) => {
    const jenis = normalizeJenisUjian(jenisUjian);
    const tingkat = String(tingkatKelas || '7');
    const mapelName = findMapelName(mapelId, tingkat);
    const { semester, tahunPelajaran } = getRunningAcademicPeriod();
    if (mapelName) {
      return `${jenis} - ${mapelName} - Kelas ${tingkat} (Semester ${semester} TP ${tahunPelajaran})`;
    }
    return `${jenis} - Kelas ${tingkat} (Semester ${semester} TP ${tahunPelajaran})`;
  };

  const buildAutoPaketKode = ({ jenisUjian, tingkatKelas, mapelId }) => {
    const jenisCode = normalizeJenisUjian(jenisUjian).toUpperCase();
    const tingkat = String(tingkatKelas || '7');
    const mapelName = findMapelName(mapelId, tingkat);
    const cleanPrefix = buildMapelSyllablePrefix(mapelName);
    const { semester, tahunPelajaran } = getRunningAcademicPeriod();
    const yearStart = tahunPelajaran.split('/')[0] || String(new Date().getFullYear());
    const semCode = semester === 'Ganjil' ? 'G1' : 'G2';
    return `${jenisCode}-${cleanPrefix}-${tingkat}-${yearStart}${semCode}`;
  };

  const handleTingkatKelasChange = (newTingkat) => {
    const mapelsForNewTingkat =
      !isOPSOrPanitia && teachingScheduleMap[newTingkat] && teachingScheduleMap[newTingkat].length > 0
        ? teachingScheduleMap[newTingkat]
        : mapelList;

    setBankForm((prev) => {
      let nextMapelId = prev.mapel_id;
      const exists = mapelsForNewTingkat.some((m) => String(m.id) === String(prev.mapel_id));
      if (!exists) {
        nextMapelId = mapelsForNewTingkat.length > 0 ? String(mapelsForNewTingkat[0].id) : '';
      }
      return {
        ...prev,
        tingkat_kelas: newTingkat,
        mapel_id: nextMapelId,
        judul: buildAutoPaketJudul({
          jenisUjian: prev.jenis_ujian,
          tingkatKelas: newTingkat,
          mapelId: nextMapelId,
        }),
        kode_bank: prev.id
          ? prev.kode_bank
          : buildAutoPaketKode({
              jenisUjian: prev.jenis_ujian,
              tingkatKelas: newTingkat,
              mapelId: nextMapelId,
            }),
      };
    });
  };

  const handleOpenNewBank = () => {
    // Aturan 1 Paket Soal per halaman: jika paket soal sudah ada, tidak dapat menambah paket lagi
    if (selectedBank) return;
    const initialTingkat = queryTingkat || availableTingkatOptions[0] || '7';
    const initialMapels =
      !isOPSOrPanitia &&
      teachingScheduleMap[initialTingkat] &&
      teachingScheduleMap[initialTingkat].length > 0
        ? teachingScheduleMap[initialTingkat]
        : mapelList;
    const initialMapelId = queryMapelId || (initialMapels[0]?.id ? String(initialMapels[0].id) : '');
    const curJenisUjian = normalizeJenisUjian(queryJenisUjian || 'PSTS');
    const activePeriod = getRunningAcademicPeriod();

    setBankForm({
      id: null,
      kode_bank: buildAutoPaketKode({
        jenisUjian: curJenisUjian,
        tingkatKelas: initialTingkat,
        mapelId: initialMapelId,
      }),
      judul: buildAutoPaketJudul({
        jenisUjian: curJenisUjian,
        tingkatKelas: initialTingkat,
        mapelId: initialMapelId,
      }),
      mapel_id: initialMapelId,
      tingkat_kelas: initialTingkat,
      jenis_ujian: curJenisUjian,
      tahun_pelajaran: activePeriod.tahunPelajaran,
      semester: activePeriod.semester,
      guru_id: currentUser?.id || '',
      deskripsi: '',
    });
    setIsModalBankOpen(true);
  };

  // Simpan Paket Soal (Baru / Edit)
  const handleSaveBank = async (e) => {
    e.preventDefault();
    try {
      const activePeriod = getRunningAcademicPeriod();
      const existingBankForMeta = bankForm.id
        ? bankList.find((b) => String(b.id) === String(bankForm.id)) || selectedBank
        : null;
      const existingDeskMeta = existingBankForMeta
        ? parseBankDeskripsiMeta(existingBankForMeta.deskripsi)
        : { kisiKisi: null, keyboardAman: false, soalDifficulty: null };
      const encodedDeskripsi = serializeBankDeskripsiMeta({
        catatan: bankForm.deskripsi,
        kisiKisi: existingDeskMeta.kisiKisi,
        keyboardAman: existingDeskMeta.keyboardAman,
        soalDifficulty: existingDeskMeta.soalDifficulty,
      });

      const payload = {
        kode_bank: bankForm.kode_bank.toUpperCase(),
        judul: bankForm.judul,
        mapel_id: bankForm.mapel_id || null,
        tingkat_kelas: bankForm.tingkat_kelas,
        jenis_ujian: normalizeJenisUjian(bankForm.jenis_ujian || 'PSTS'),
        tahun_pelajaran: bankForm.tahun_pelajaran || activePeriod.tahunPelajaran,
        semester: bankForm.semester || activePeriod.semester,
        guru_id: bankForm.guru_id || currentUser?.id || null,
        deskripsi: encodedDeskripsi,
      };

      let savedBankId = bankForm.id || null;

      if (bankForm.id) {
        const { error } = await supabase
          .from('cbt_bank_soal')
          .update({
            ...payload,
            updated_at: new Date().toISOString(),
          })
          .eq('id', bankForm.id);
        if (error) throw error;
        Swal.fire('Berhasil', 'Paket soal berhasil diperbarui.', 'success');
      } else {
        const { data, error } = await supabase.from('cbt_bank_soal').insert([
          {
            ...payload,
            total_soal: 0,
          },
        ]).select().single();
        if (error) throw error;
        Swal.fire('Berhasil', 'Paket soal baru berhasil dibuat.', 'success');
        if (data?.id) {
          savedBankId = data.id;
          setSelectedBank(data);
        }
      }

      setIsModalBankOpen(false);
      await fetchInitialData(currentUser, savedBankId);
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.includes('tahun_pelajaran') || msg.includes('semester')) {
        Swal.fire(
          'Migrasi Database Diperlukan',
          'Kolom tahun_pelajaran / semester belum ada di tabel cbt_bank_soal. Silakan jalankan skrip setup_cbt_bank_soal_columns.sql di Supabase SQL Editor terlebih dahulu.',
          'warning'
        );
      } else {
        Swal.fire('Gagal', msg || 'Gagal menyimpan paket soal.', 'error');
      }
    }
  };

  // Hapus Paket Soal (+ bersihkan seluruh file gambar di Supabase Storage cbt_assets)
  const handleDeleteBank = async (id) => {
    const res = await Swal.fire({
      title: 'Hapus Paket Soal?',
      text: 'Semua butir soal beserta seluruh gambar di dalam paket ini akan ikut terhapus secara permanen!',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus Paket!',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#d33',
    });

    if (res.isConfirmed) {
      try {
        // Ambil semua referensi gambar butir soal di paket ini sebelum dihapus dari DB
        const { data: soalInBank } = await supabase
          .from('cbt_soal')
          .select('gambar_url, opsi_jawaban')
          .eq('bank_soal_id', id);

        const assetUrls = (soalInBank || []).flatMap((item) => collectSoalImageUrls(item));

        const { error: delSoalErr } = await supabase.from('cbt_soal').delete().eq('bank_soal_id', id);
        if (delSoalErr) throw delSoalErr;

        const { error } = await supabase.from('cbt_bank_soal').delete().eq('id', id);
        if (error) throw error;

        if (assetUrls.length > 0) {
          await removeCbtAssetUrls(supabase, assetUrls);
        }

        Swal.fire('Terhapus', 'Paket soal beserta seluruh butir dan gambarnya berhasil dihapus.', 'success');
        await fetchInitialData();
      } catch (err) {
        Swal.fire('Error', err.message || 'Gagal menghapus paket soal.', 'error');
      }
    }
  };

  // Simpan Pengaturan Soal
  const handleSavePengaturanSoal = async (e) => {
    e.preventDefault();
    if (!selectedBank) return;

    try {
      const existingMeta = parseBankDeskripsiMeta(selectedBank.deskripsi);
      const updatedDeskripsi = serializeBankDeskripsiMeta({
        catatan: existingMeta.catatan,
        kisiKisi: existingMeta.kisiKisi,
        keyboardAman: Boolean(pengaturanSoal.keyboard_aman),
        soalDifficulty: existingMeta.soalDifficulty,
      });

      const { error } = await supabase
        .from('cbt_bank_soal')
        .update({
          acak_soal: pengaturanSoal.acak_soal,
          acak_opsi: pengaturanSoal.acak_opsi,
          wajib_dijawab: pengaturanSoal.wajib_dijawab,
          mode_berkelanjutan: pengaturanSoal.mode_berkelanjutan,
          skema_konversi: pengaturanSoal.skema_konversi,
          deskripsi: updatedDeskripsi,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedBank.id);

      if (error) throw error;

      try {
        await supabase
          .from('cbt_jadwal_ujian')
          .update({
            acak_soal: pengaturanSoal.acak_soal,
            acak_opsi: pengaturanSoal.acak_opsi,
            wajib_dijawab: pengaturanSoal.wajib_dijawab,
            mode_berkelanjutan: pengaturanSoal.mode_berkelanjutan,
            skema_konversi: pengaturanSoal.skema_konversi,
          })
          .eq('bank_soal_id', selectedBank.id);
      } catch (_syncErr) {}

      setSelectedBank((prev) => ({
        ...prev,
        ...pengaturanSoal,
        deskripsi: updatedDeskripsi,
      }));
      setBankList((prev) =>
        (prev || []).map((b) =>
          String(b.id) === String(selectedBank.id)
            ? { ...b, ...pengaturanSoal, deskripsi: updatedDeskripsi }
            : b
        )
      );
      setIsPengaturanSoalOpen(false);

      Swal.fire({
        icon: 'success',
        title: 'Pengaturan Soal Disimpan',
        text: 'Konfigurasi pengacakan, konversi nilai, dan keamanan keyboard berhasil diterapkan.',
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('Gagal', err.message || 'Gagal menyimpan pengaturan soal.', 'error');
    }
  };

  const parseBobotNilai = (val, fallback = 1.0) => {
    const normalized = String(val ?? '').trim().replace(',', '.');
    const parsed = parseFloat(normalized);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  // Hitung ulang bobot nilai secara otomatis berdasarkan jumlah butir soal per jenis soal
  // Aturan Penilaian Baru: Setiap jenis soal (PG, Isian Singkat, Esai) memiliki total skala 100 poin mandiri.
  // Bobot per butir = 100 / jumlah butir soal pada jenis tersebut.
  const recalculateAutoBobot = async (bankId) => {
    try {
      const { data: allSoal, error } = await supabase
        .from('cbt_soal')
        .select('id, jenis_soal')
        .eq('bank_soal_id', bankId);
      if (error || !allSoal || allSoal.length === 0) return;

      const pgList = allSoal.filter(s => s.jenis_soal === 'pg');
      const isianList = allSoal.filter(s => s.jenis_soal === 'isian');
      const esaiList = allSoal.filter(s => s.jenis_soal === 'esai');

      // 1. Bobot Pilihan Ganda (Total 100 Poin)
      if (pgList.length > 0) {
        const bobotPg = parseFloat((100 / pgList.length).toFixed(2));
        const pgIds = pgList.map(s => s.id);
        await supabase.from('cbt_soal').update({ bobot_nilai: bobotPg }).in('id', pgIds);
      }

      // 2. Bobot Isian Singkat (Total 100 Poin)
      if (isianList.length > 0) {
        const bobotIsian = parseFloat((100 / isianList.length).toFixed(2));
        const isianIds = isianList.map(s => s.id);
        await supabase.from('cbt_soal').update({ bobot_nilai: bobotIsian }).in('id', isianIds);
      }

      // 3. Bobot Esai (Total 100 Poin)
      if (esaiList.length > 0) {
        const bobotEsai = parseFloat((100 / esaiList.length).toFixed(2));
        const esaiIds = esaiList.map(s => s.id);
        await supabase.from('cbt_soal').update({ bobot_nilai: bobotEsai }).in('id', esaiIds);
      }
    } catch (err) {
      console.error('Error recalculateAutoBobot:', err);
    }
  };

  const handleManualSyncBobot = async () => {
    if (!selectedBank) return;
    const curPg = (soalList || []).filter(s => s.jenis_soal === 'pg').length;
    const curIsian = (soalList || []).filter(s => s.jenis_soal === 'isian').length;
    const curEsai = (soalList || []).filter(s => s.jenis_soal === 'esai').length;

    const res = await Swal.fire({
      title: 'Sinkronkan Bobot Penilaian?',
      html: `
        <div class="text-left text-xs space-y-2 text-gray-700">
          <p>Sistem akan menyeimbangkan bobot penilaian secara otomatis dengan aturan:</p>
          <ul class="list-disc pl-4 space-y-1">
            <li><b>Pilihan Ganda:</b> Total 100 poin (${curPg > 0 ? (100 / curPg).toFixed(2) : 0} poin per butir).</li>
            <li><b>Isian Singkat:</b> Total 100 poin (${curIsian > 0 ? (100 / curIsian).toFixed(2) : 0} poin per butir).</li>
            <li><b>Esai:</b> Total 100 poin (${curEsai > 0 ? (100 / curEsai).toFixed(2) : 0} poin per butir).</li>
          </ul>
          <p class="text-indigo-700 font-semibold pt-1">Nilai akhir siswa akan dirata-ratakan dari seluruh jenis soal yang ada pada paket ini.</p>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Sinkronkan Sekarang',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#2a2c87',
    });

    if (res.isConfirmed) {
      try {
        await renumberBankSoalByType(supabase, selectedBank.id);
        await recalculateAutoBobot(selectedBank.id);
        await selectBank(selectedBank);
        Swal.fire(
          'Berhasil',
          'Bobot butir soal (skala 100 poin/jenis) dan urutan nomor per jenis soal berhasil disinkronkan.',
          'success'
        );
      } catch (err) {
        Swal.fire('Gagal', err.message || 'Gagal menyeimbangkan bobot.', 'error');
      }
    }
  };

  // Simpan Butir Soal (Tambah / Edit)
  const handleSaveSoal = async (e) => {
    e.preventDefault();
    if (!selectedBank) {
      Swal.fire('Peringatan', 'Silakan pilih atau buat paket soal terlebih dahulu.', 'warning');
      return;
    }

    try {
      const normalizedJenis = normalizeJenisSoal(soalForm.jenis_soal);

      // 1. Validasi kebijakan jenis soal aktif dari Pengaturan Ujian
      if (!isJenisSoalAllowed(normalizedJenis, soalPolicy)) {
        const jenisLabel =
          normalizedJenis === 'pg'
            ? 'Pilihan Ganda'
            : normalizedJenis === 'isian'
            ? 'Jawaban Singkat'
            : 'Esai / Uraian';
        Swal.fire(
          'Jenis Soal Dinonaktifkan',
          `Kategori "${jenisLabel}" sedang dinonaktifkan pada Pengaturan Sistem Ujian. Silakan pilih jenis soal yang aktif atau ubah pengaturannya di menu Pengaturan Ujian.`,
          'warning'
        );
        return;
      }

      // 2. Validasi batas jumlah kata Jawaban Singkat vs Esai
      const wordCheck = validateGuruSoalByWordPolicy(
        normalizedJenis,
        soalForm.kunci_jawaban,
        soalForm.rubrik_esai,
        soalPolicy
      );
      if (!wordCheck.valid) {
        Swal.fire('Batas Jumlah Kata Tidak Sesuai', wordCheck.message, 'warning');
        return;
      }

      const desiredNomor = Math.max(1, parseInt(soalForm.nomor_urut, 10) || 1);

      const opsiArray =
        normalizedJenis === 'pg'
          ? [
              { id: 'A', text: soalForm.opsi_a || '', gambar_url: soalForm.opsi_a_gambar || null },
              { id: 'B', text: soalForm.opsi_b || '', gambar_url: soalForm.opsi_b_gambar || null },
              { id: 'C', text: soalForm.opsi_c || '', gambar_url: soalForm.opsi_c_gambar || null },
              { id: 'D', text: soalForm.opsi_d || '', gambar_url: soalForm.opsi_d_gambar || null },
            ]
          : [];

      const payload = {
        bank_soal_id: selectedBank.id,
        nomor_urut: desiredNomor,
        jenis_soal: normalizedJenis,
        pertanyaan: soalForm.pertanyaan,
        gambar_url: soalForm.gambar_url || null,
        opsi_jawaban: opsiArray,
        kunci_jawaban:
          normalizedJenis === 'pg'
            ? soalForm.kunci_jawaban
            : normalizedJenis === 'isian'
            ? soalForm.kunci_jawaban
            : '',
        rubrik_esai: normalizedJenis === 'esai' ? soalForm.rubrik_esai : '',
        bobot_nilai: parseBobotNilai(soalForm.bobot_nilai, 1.0),
      };

      let savedId = soalForm.id || null;

      if (soalForm.id) {
        const { error } = await supabase.from('cbt_soal').update(payload).eq('id', soalForm.id);
        if (error) throw error;
        Swal.fire('Berhasil', 'Butir soal berhasil diperbarui.', 'success');
      } else {
        const { data: insertedRow, error } = await supabase
          .from('cbt_soal')
          .insert([payload])
          .select('id')
          .single();
        if (error) throw error;
        savedId = insertedRow?.id || null;
        Swal.fire('Berhasil', 'Butir soal baru berhasil ditambahkan.', 'success');
      }

      // Bersihkan file gambar lama / hasil upload sementara yang sudah tidak terpakai di Supabase Storage
      const finalFormUrls = collectFormImageUrls(soalForm);
      const unusedUrls = computeUnusedUrlsOnSave(
        modalInitialImageUrlsRef.current,
        modalUploadedImageUrlsRef.current,
        finalFormUrls
      );
      modalInitialImageUrlsRef.current = [];
      modalUploadedImageUrlsRef.current = [];
      if (unusedUrls.length > 0) {
        await removeCbtAssetUrls(supabase, unusedUrls);
      }

      // Rapikan penomoran urut per jenis soal (mulai dari 1 untuk masing-masing jenis)
      await renumberBankSoalByType(supabase, selectedBank.id, {
        id: savedId,
        desiredNomor,
      });

      // Update total soal count di cbt_bank_soal
      const { count } = await supabase
        .from('cbt_soal')
        .select('*', { count: 'exact', head: true })
        .eq('bank_soal_id', selectedBank.id);

      await supabase
        .from('cbt_bank_soal')
        .update({ total_soal: count || 0, updated_at: new Date().toISOString() })
        .eq('id', selectedBank.id);

      // Hitung ulang bobot otomatis agar total seimbang 100
      await recalculateAutoBobot(selectedBank.id);

      setIsModalSoalOpen(false);
      selectBank(selectedBank);
    } catch (err) {
      Swal.fire('Gagal', err.message || 'Terjadi kesalahan.', 'error');
    }
  };

  // Open Edit Soal Modal
  const handleOpenEditSoal = (soal) => {
    const opsis = soal.opsi_jawaban || [];
    const findOpsi = (id) => opsis.find((o) => o.id === id);
    const oA = findOpsi('A');
    const oB = findOpsi('B');
    const oC = findOpsi('C');
    const oD = findOpsi('D');

    modalInitialImageUrlsRef.current = collectSoalImageUrls(soal);
    modalUploadedImageUrlsRef.current = [];

    const normalizedJenis = normalizeJenisSoal(soal.jenis_soal);
    setSoalForm({
      id: soal.id,
      nomor_urut: soal.displayNomor || soal.nomor_urut || 1,
      jenis_soal: normalizedJenis,
      pertanyaan: soal.pertanyaan,
      gambar_url: soal.gambar_url || '',
      opsi_a: oA ? oA.text : '',
      opsi_a_gambar: oA ? oA.gambar_url || '' : '',
      opsi_b: oB ? oB.text : '',
      opsi_b_gambar: oB ? oB.gambar_url || '' : '',
      opsi_c: oC ? oC.text : '',
      opsi_c_gambar: oC ? oC.gambar_url || '' : '',
      opsi_d: oD ? oD.text : '',
      opsi_d_gambar: oD ? oD.gambar_url || '' : '',
      kunci_jawaban: soal.kunci_jawaban || (normalizedJenis === 'pg' ? 'A' : ''),
      rubrik_esai: soal.rubrik_esai || '',
      bobot_nilai: soal.bobot_nilai || 1.0,
    });
    setIsModalSoalOpen(true);
  };

  // Hapus 1 Butir Soal (+ bersihkan file gambar di Supabase Storage cbt_assets)
  const handleDeleteSoal = async (soalId) => {
    const res = await Swal.fire({
      title: 'Hapus Butir Soal?',
      text: 'Soal beserta gambar yang terlampir di dalamnya akan dihapus permanen.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus!',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#d33',
    });
    if (res.isConfirmed) {
      try {
        const localSoal = soalList.find((item) => String(item.id) === String(soalId));
        let assetUrls = localSoal ? collectSoalImageUrls(localSoal) : [];
        if (!localSoal) {
          const { data: dbSoal } = await supabase
            .from('cbt_soal')
            .select('gambar_url, opsi_jawaban')
            .eq('id', soalId)
            .maybeSingle();
          assetUrls = collectSoalImageUrls(dbSoal);
        }

        const { error } = await supabase.from('cbt_soal').delete().eq('id', soalId);
        if (error) throw error;

        if (assetUrls.length > 0) {
          await removeCbtAssetUrls(supabase, assetUrls);
        }

        // Rapikan urutan nomor soal secara otomatis (mis. hapus 15 -> 16 jadi 15, dst.)
        await renumberBankSoalByType(supabase, selectedBank.id);

        const { count } = await supabase
          .from('cbt_soal')
          .select('*', { count: 'exact', head: true })
          .eq('bank_soal_id', selectedBank.id);

        await supabase
          .from('cbt_bank_soal')
          .update({ total_soal: count || 0, updated_at: new Date().toISOString() })
          .eq('id', selectedBank.id);

        await recalculateAutoBobot(selectedBank.id);

        Swal.fire('Terhapus', 'Butir soal berhasil dihapus dan nomor urut telah dirapikan otomatis.', 'success');
        selectBank(selectedBank);
      } catch (err) {
        Swal.fire('Error', err.message, 'error');
      }
    }
  };

  // Hapus Semua Butir Soal di dalam Paket Bank Soal Aktif (+ bersihkan seluruh file gambar di Supabase Storage)
  const handleDeleteAllSoal = async () => {
    if (!selectedBank || soalList.length === 0) return;

    const totalNow = soalList.length;
    const res = await Swal.fire({
      title: `Hapus Semua (${totalNow}) Butir Soal?`,
      html: `
        <div class="text-left text-xs space-y-2 text-gray-700">
          <p>Seluruh <b>${totalNow} butir soal</b> di dalam paket <b>${selectedBank.judul}</b> beserta seluruh gambar soal &amp; opsi di server penyimpanan akan <b>dihapus permanen</b>.</p>
          <p class="text-amber-700 font-semibold">Catatan: Paket Soal itu sendiri tidak dihapus dan tetap dapat diisi ulang.</p>
        </div>
      `,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus Semua Soal!',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#dc2626',
    });

    if (!res.isConfirmed) return;

    try {
      const { data: allRows, error: fetchErr } = await supabase
        .from('cbt_soal')
        .select('id, gambar_url, opsi_jawaban')
        .eq('bank_soal_id', selectedBank.id);
      if (fetchErr) throw fetchErr;

      const assetUrls = (allRows || []).flatMap((item) => collectSoalImageUrls(item));

      const { error: delErr } = await supabase
        .from('cbt_soal')
        .delete()
        .eq('bank_soal_id', selectedBank.id);
      if (delErr) throw delErr;

      const existingDelMeta = parseBankDeskripsiMeta(selectedBank.deskripsi);
      const clearedDeskripsi = serializeBankDeskripsiMeta({
        catatan: existingDelMeta.catatan,
        kisiKisi: existingDelMeta.kisiKisi,
        keyboardAman: existingDelMeta.keyboardAman,
        soalDifficulty: null,
      });
      const nowIsoDel = new Date().toISOString();

      await supabase
        .from('cbt_bank_soal')
        .update({ total_soal: 0, deskripsi: clearedDeskripsi, updated_at: nowIsoDel })
        .eq('id', selectedBank.id);

      let storageSummary = '';
      if (assetUrls.length > 0) {
        const cleanRes = await removeCbtAssetUrls(supabase, assetUrls);
        if (cleanRes.attemptedCount > 0 && !cleanRes.error) {
          storageSummary = ` (${cleanRes.attemptedCount} file gambar ikut dibersihkan)`;
        }
      }

      const clearedBank = {
        ...selectedBank,
        total_soal: 0,
        deskripsi: clearedDeskripsi,
        updated_at: nowIsoDel,
      };
      setSelectedBank(clearedBank);
      setBankList((prev) =>
        (prev || []).map((b) => (String(b.id) === String(selectedBank.id) ? clearedBank : b))
      );

      Swal.fire(
        'Semua Butir Terhapus',
        `Seluruh ${totalNow} butir soal berhasil dihapus${storageSummary}.`,
        'success'
      );
      await selectBank(clearedBank);
    } catch (err) {
      Swal.fire('Gagal Menghapus', err.message || 'Gagal menghapus semua butir soal.', 'error');
    }
  };

  // Export Excel Template
  const handleExportTemplate = () => {
    const templateData = [
      {
        nomor_urut: 1,
        jenis_soal: 'pg',
        pertanyaan: 'Ibu kota negara Indonesia saat ini adalah...',
        opsi_a: 'Jakarta',
        opsi_b: 'Bandung',
        opsi_c: 'Surabaya',
        opsi_d: 'Nusantara',
        kunci_jawaban: 'A',
        rubrik_esai: '',
        bobot_nilai: 1.0,
      },
      {
        nomor_urut: 1,
        jenis_soal: 'isian',
        pertanyaan: 'Proses tumbuhan membuat makanan dengan bantuan cahaya matahari disebut...',
        opsi_a: '',
        opsi_b: '',
        opsi_c: '',
        opsi_d: '',
        kunci_jawaban: 'Fotosintesis',
        rubrik_esai: '',
        bobot_nilai: 2.0,
      },
      {
        nomor_urut: 1,
        jenis_soal: 'esai',
        pertanyaan: 'Jelaskan bagaimana pengaruh letak geografis Indonesia terhadap iklim tropis!',
        opsi_a: '',
        opsi_b: '',
        opsi_c: '',
        opsi_d: '',
        kunci_jawaban: '',
        rubrik_esai: 'Siswa menjelaskan posisi di antara dua benua dan dua samudera, dilewati garis khatulistiwa, menerima sinar matahari sepanjang tahun, dan angin muson.',
        bobot_nilai: 5.0,
      },
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Format Soal CBT');
    XLSX.writeFile(wb, `Template_Soal_CBT_${selectedBank?.kode_bank || 'Paket'}.xlsx`);
  };

  // Import Excel Soal
  const handleImportExcel = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!selectedBank) {
      Swal.fire('Peringatan', 'Silakan pilih atau buat paket soal terlebih dahulu.', 'warning');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json(ws);

        if (data.length === 0) {
          Swal.fire('File Kosong', 'Tidak ada data soal yang dapat diimpor.', 'warning');
          return;
        }

        const nextNoByType = {
          pg: getNextNomorUrutForJenis(soalList, 'pg'),
          isian: getNextNomorUrutForJenis(soalList, 'isian'),
          esai: getNextNomorUrutForJenis(soalList, 'esai'),
        };

        const formattedSoal = [];
        const rejectedNotes = [];

        data.forEach((row, rowIdx) => {
          const jenis = normalizeJenisSoal(row.jenis_soal);
          const kunciStr = String(row.kunci_jawaban || '').trim();
          const rubrikStr = String(row.rubrik_esai || '').trim();

          if (!isJenisSoalAllowed(jenis, soalPolicy)) {
            rejectedNotes.push(`Baris ${rowIdx + 2}: jenis "${jenis.toUpperCase()}" dinonaktifkan di Pengaturan Ujian.`);
            return;
          }
          const wordCheck = validateGuruSoalByWordPolicy(jenis, kunciStr, rubrikStr, soalPolicy);
          if (!wordCheck.valid) {
            rejectedNotes.push(`Baris ${rowIdx + 2}: ${wordCheck.message}`);
            return;
          }

          const opsi =
            jenis === 'pg'
              ? [
                  { id: 'A', text: String(row.opsi_a || '') },
                  { id: 'B', text: String(row.opsi_b || '') },
                  { id: 'C', text: String(row.opsi_c || '') },
                  { id: 'D', text: String(row.opsi_d || '') },
                ]
              : [];

          const assignedNo = nextNoByType[jenis];
          nextNoByType[jenis] += 1;

          formattedSoal.push({
            bank_soal_id: selectedBank.id,
            nomor_urut: assignedNo,
            jenis_soal: jenis,
            pertanyaan: String(row.pertanyaan || '').trim(),
            opsi_jawaban: opsi,
            kunci_jawaban: jenis === 'esai' ? '' : kunciStr,
            rubrik_esai: jenis === 'esai' ? rubrikStr : '',
            bobot_nilai: parseBobotNilai(row.bobot_nilai, 1.0),
          });
        });

        if (formattedSoal.length === 0) {
          Swal.fire(
            'Impor Ditolak Pengaturan Ujian',
            rejectedNotes.slice(0, 4).join('\n'),
            'warning'
          );
          return;
        }

        const { error } = await supabase.from('cbt_soal').insert(formattedSoal);
        if (error) throw error;

        // Pastikan penomoran per jenis soal selalu rapat mulai dari 1
        await renumberBankSoalByType(supabase, selectedBank.id);

        // Update total soal count
        const { count } = await supabase
          .from('cbt_soal')
          .select('*', { count: 'exact', head: true })
          .eq('bank_soal_id', selectedBank.id);

        await supabase
          .from('cbt_bank_soal')
          .update({ total_soal: count || 0, updated_at: new Date().toISOString() })
          .eq('id', selectedBank.id);

        await recalculateAutoBobot(selectedBank.id);

        await selectBank(selectedBank);
        const skippedInfo =
          rejectedNotes.length > 0
            ? ` (${rejectedNotes.length} baris dilewati karena tidak sesuai aturan jenis soal / batas kata: ${rejectedNotes.slice(0, 2).join(' | ')})`
            : '';
        const impRes = await Swal.fire({
          icon: 'success',
          title: 'Impor Soal Berhasil!',
          text: `Berhasil mengimpor ${formattedSoal.length} butir soal${skippedInfo}. Ingin langsung menyusun Kisi-Kisi Ujian untuk siswa sekarang?`,
          showCancelButton: true,
          confirmButtonText: 'Susun Kisi-Kisi Sekarang',
          cancelButtonText: 'Nanti',
          confirmButtonColor: '#1E257F',
        });
        if (impRes.isConfirmed) {
          setIsKisiKisiModalOpen(true);
        }
      } catch (err) {
        console.error('Import error:', err);
        Swal.fire('Gagal Impor', err.message || 'Format file Excel tidak sesuai templat.', 'error');
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  // ==========================================================
  // FITUR GENERATE SOAL MASSAL DENGAN AI (DARI TUJUAN PEMBELAJARAN)
  // ==========================================================
  const normalizeTingkatValue = (rawVal) => {
    const raw = String(rawVal ?? '').trim().toUpperCase();
    if (!raw || raw === 'SEMUA') return '';
    if (raw === '7' || raw === 'VII' || /\b7\b/.test(raw) || /\bVII\b/.test(raw)) return '7';
    if (raw === '8' || raw === 'VIII' || /\b8\b/.test(raw) || /\bVIII\b/.test(raw)) return '8';
    if (raw === '9' || raw === 'IX' || /\b9\b/.test(raw) || /\bIX\b/.test(raw)) return '9';
    return raw;
  };

  const fetchTpForActiveBank = async (bank = selectedBank) => {
    if (!bank?.mapel_id) {
      setTpList([]);
      setSelectedTpIds([]);
      return;
    }
    setLoadingTp(true);
    try {
      const { data, error } = await supabase
        .from('tujuan_pembelajaran')
        .select('*')
        .eq('id_mapel', bank.mapel_id)
        .order('created_at', { ascending: true });

      if (error) throw error;

      const allActive = (data || []).filter((item) => item.status !== false);
      const targetTingkat = normalizeTingkatValue(bank.tingkat_kelas);
      // Filter ketat: tampilkan HANYA TP dengan tingkat kelas yang sesuai paket soal terbuka
      // (tidak lagi menampilkan TP kelas lain jika TP kelas ini belum tersedia)
      const finalTpList = targetTingkat
        ? allActive.filter((item) => normalizeTingkatValue(item.id_kelas) === targetTingkat)
        : allActive;

      setTpList(finalTpList);
      setSelectedTpIds(finalTpList.map((item) => item.id));
    } catch (err) {
      console.error('Error fetching TP for AI generator:', err);
      Swal.fire('Error', 'Gagal memuat daftar Tujuan Pembelajaran.', 'error');
    } finally {
      setLoadingTp(false);
    }
  };

  const handleOpenAiGenerator = async () => {
    if (!selectedBank) {
      Swal.fire('Pilih Paket Soal', 'Silakan pilih atau buat paket soal terlebih dahulu.', 'warning');
      return;
    }
    const localKey = getSavedGeminiApiKey();
    setGeminiApiKeyInput(localKey);
    if (!localKey) {
      setShowApiKeyConfig(true);
    }
    setAiProgress({ completed: 0, total: 0, batchIndex: 0, totalBatches: 0, stageText: '' });
    setTpFilterSemester('Semua');
    setIsModalAiOpen(true);
    fetchTpForActiveBank(selectedBank);

    const schoolKey = await fetchSchoolGeminiApiKey();
    if (schoolKey) {
      setGeminiApiKeyInput(schoolKey);
      setShowApiKeyConfig(false);
    } else {
      setShowApiKeyConfig(true);
    }
  };

  const handleAddQuickTp = async () => {
    if (!quickTpText.trim() || !selectedBank?.mapel_id) return;
    setSavingQuickTp(true);
    try {
      const curYear = new Date().getFullYear();
      const defaultTahun =
        new Date().getMonth() >= 6 ? `${curYear}/${curYear + 1}` : `${curYear - 1}/${curYear}`;
      const jenisUpper = String(selectedBank.jenis_ujian || '').toUpperCase();
      const defaultSemester =
        jenisUpper.includes('GENAP') || jenisUpper === 'PAT' || jenisUpper === 'PSAT'
          ? 'Genap'
          : 'Ganjil';

      const payload = {
        id_mapel: selectedBank.mapel_id,
        id_kelas:
          selectedBank.tingkat_kelas && String(selectedBank.tingkat_kelas) !== 'Semua'
            ? String(selectedBank.tingkat_kelas)
            : '7',
        semester: tpFilterSemester !== 'Semua' ? tpFilterSemester : defaultSemester,
        tahun_pelajaran: defaultTahun,
        tujuan_pembelajaran: quickTpText.trim(),
        status: true,
      };

      const { data, error } = await supabase
        .from('tujuan_pembelajaran')
        .insert([payload])
        .select()
        .single();

      if (error) throw error;

      setQuickTpText('');
      if (data) {
        setTpList((prev) => [...prev, data]);
        setSelectedTpIds((prev) => [...prev, data.id]);
      }
    } catch (err) {
      console.error('Error adding quick TP:', err);
      Swal.fire('Gagal', err.message || 'Gagal menyimpan Tujuan Pembelajaran baru.', 'error');
    } finally {
      setSavingQuickTp(false);
    }
  };

  const filteredTpForModal = useMemo(() => {
    const targetTingkat = normalizeTingkatValue(selectedBank?.tingkat_kelas);
    return tpList.filter((item) => {
      if (targetTingkat && normalizeTingkatValue(item.id_kelas) !== targetTingkat) return false;
      if (tpFilterSemester !== 'Semua' && item.semester !== tpFilterSemester) return false;
      return true;
    });
  }, [tpList, tpFilterSemester, selectedBank?.tingkat_kelas]);

  const handleGenerateAndSaveAiSoal = async (e) => {
    e.preventDefault();
    if (!selectedBank) return;

    const chosenTps = filteredTpForModal.filter((item) => selectedTpIds.includes(item.id));
    if (chosenTps.length === 0) {
      Swal.fire('Pilih Tujuan Pembelajaran', 'Centang minimal 1 Tujuan Pembelajaran (TP) sebagai dasar pembuatan soal.', 'warning');
      return;
    }

    const pgCount = soalPolicy.allowPg ? Math.max(0, parseInt(aiGenConfig.jumlah_pg, 10) || 0) : 0;
    const isianCount = soalPolicy.allowIsian ? Math.max(0, parseInt(aiGenConfig.jumlah_isian, 10) || 0) : 0;
    const esaiCount = soalPolicy.allowEsai ? Math.max(0, parseInt(aiGenConfig.jumlah_esai, 10) || 0) : 0;
    const totalReq = pgCount + isianCount + esaiCount;

    if (totalReq <= 0) {
      Swal.fire('Jumlah Soal Kosong', 'Tentukan jumlah soal (PG, Isian Singkat, atau Esai) minimal 1 butir soal.', 'warning');
      return;
    }

    if (totalReq > MAX_BULK_QUESTIONS) {
      Swal.fire(
        'Melebihi Batas Sekali Generate',
        `Maksimal pembuatan soal sekaligus adalah ${MAX_BULK_QUESTIONS} butir soal (${getSapaanPegawai()} meminta ${totalReq} soal). Silakan kurangi jumlahnya terlebih dahulu.`,
        'warning'
      );
      return;
    }

    // Simpan API key ke database sekolah & localStorage jika diisi
    if (geminiApiKeyInput && geminiApiKeyInput.trim()) {
      await saveSchoolGeminiApiKey(geminiApiKeyInput);
    }

    setGeneratingAi(true);
    try {
      const mObj =
        selectedBank?.data_mapel ||
        mapelList.find((m) => String(m.id) === String(selectedBank?.mapel_id || queryMapelId));

      const generatedItems = await generateQuestionsFromTP({
        tpList: chosenTps,
        jumlahPg: pgCount,
        jumlahIsian: isianCount,
        jumlahEsai: esaiCount,
        namaMapel: mObj?.nama_mapel || selectedBank.judul || 'Mata Pelajaran',
        tingkatKelas: selectedBank.tingkat_kelas || '7',
        jenisUjian: selectedBank.jenis_ujian || 'PSTS',
        cognitiveLevel: aiGenConfig.cognitive_level,
        isMatematika: isMatematikaMapel,
        customInstruction: aiGenConfig.custom_instruction,
        imageMode: aiGenConfig.image_mode || 'auto',
        minEsaiWords: soalPolicy.effectiveMinEsaiWords,
        onProgress: (prog) => setAiProgress(prog),
      });

      const nextNoByType = {
        pg: getNextNomorUrutForJenis(soalList, 'pg'),
        isian: getNextNomorUrutForJenis(soalList, 'isian'),
        esai: getNextNomorUrutForJenis(soalList, 'esai'),
      };
      let totalWithImages = 0;
      const formattedSoal = generatedItems.map((item) => {
        const jenis = normalizeJenisSoal(item.jenis_soal);
        const opsi =
          jenis === 'pg'
            ? [
                { id: 'A', text: String(item.opsi_a || ''), gambar_url: '' },
                { id: 'B', text: String(item.opsi_b || ''), gambar_url: '' },
                { id: 'C', text: String(item.opsi_c || ''), gambar_url: '' },
                { id: 'D', text: String(item.opsi_d || ''), gambar_url: '' },
              ]
            : [];

        if (item.gambar_url) totalWithImages++;
        const assignedNo = nextNoByType[jenis];
        nextNoByType[jenis] += 1;

        return {
          bank_soal_id: selectedBank.id,
          nomor_urut: assignedNo,
          jenis_soal: jenis,
          pertanyaan: String(item.pertanyaan || '').trim(),
          gambar_url: item.gambar_url || null,
          opsi_jawaban: opsi,
          kunci_jawaban: jenis === 'esai' ? '' : String(item.kunci_jawaban || 'A').trim(),
          rubrik_esai: jenis === 'esai' ? String(item.rubrik_esai || '').trim() : '',
          bobot_nilai: 1.0,
        };
      });

      const { error } = await supabase.from('cbt_soal').insert(formattedSoal);
      if (error) throw error;

      // Rapikan nomor urut mandiri mulai dari 1 untuk setiap jenis soal
      await renumberBankSoalByType(supabase, selectedBank.id);

      // Update total soal & simpan profil tingkat kesulitan soal hasil generate AI ke metadata bank
      const { count } = await supabase
        .from('cbt_soal')
        .select('*', { count: 'exact', head: true })
        .eq('bank_soal_id', selectedBank.id);

      const existingAiMeta = parseBankDeskripsiMeta(selectedBank.deskripsi);
      const nextSoalDifficulty = mergeBankSoalDifficultyMeta(existingAiMeta.soalDifficulty, {
        cognitiveLevel: aiGenConfig.cognitive_level,
        addedCount: formattedSoal.length,
        existingTotalBeforeAdd: soalList.length,
      });
      const updatedAiDeskripsi = serializeBankDeskripsiMeta({
        catatan: existingAiMeta.catatan,
        kisiKisi: existingAiMeta.kisiKisi,
        keyboardAman: existingAiMeta.keyboardAman,
        soalDifficulty: nextSoalDifficulty,
      });
      const nowIsoAi = new Date().toISOString();

      await supabase
        .from('cbt_bank_soal')
        .update({
          total_soal: count || 0,
          deskripsi: updatedAiDeskripsi,
          updated_at: nowIsoAi,
        })
        .eq('id', selectedBank.id);

      // Seimbangkan bobot nilai (100 poin per jenis soal)
      await recalculateAutoBobot(selectedBank.id);

      const refreshedBank = {
        ...selectedBank,
        total_soal: count || 0,
        deskripsi: updatedAiDeskripsi,
        updated_at: nowIsoAi,
      };
      setBankList((prev) =>
        (prev || []).map((b) => (String(b.id) === String(selectedBank.id) ? refreshedBank : b))
      );

      setIsModalAiOpen(false);
      await selectBank(refreshedBank);

      const aiDoneRes = await Swal.fire({
        icon: 'success',
        title: 'Generate Soal AI Berhasil!',
        html: `Berhasil membuat dan menyimpan <b>${formattedSoal.length} butir soal</b> (${pgCount} PG, ${isianCount} Isian, ${esaiCount} Esai) dari <b>${chosenTps.length} Tujuan Pembelajaran</b>.<br/><span class="text-xs text-indigo-700 font-semibold">🖼️ ${totalWithImages} butir soal dilengkapi gambar ilustrasi AI otomatis sesuai kebutuhan materi.</span><br/><span class="text-xs text-emerald-700 font-semibold">Bobot nilai per kategori telah diseimbangkan otomatis ke skala 100 poin.</span>`,
        showCancelButton: true,
        confirmButtonText: 'Susun Kisi-Kisi Siswa',
        cancelButtonText: 'Tutup',
        confirmButtonColor: '#1E257F',
      });
      if (aiDoneRes.isConfirmed) {
        setIsKisiKisiModalOpen(true);
      }
    } catch (err) {
      console.error('Error generating AI questions:', err);
      Swal.fire('Gagal Generate Soal', err.message || 'Terjadi kesalahan saat menyusun soal dengan AI.', 'error');
    } finally {
      setGeneratingAi(false);
    }
  };

  // Helper metadata
  const activeKelas = kelasList.find(k => String(k.id) === String(queryKelasId));
  const activeMapel = mapelList.find(m => String(m.id) === String(queryMapelId)) || selectedBank?.data_mapel;
  const isMatematikaMapel = useMemo(() => {
    const mObj =
      selectedBank?.data_mapel ||
      mapelList.find((m) => String(m.id) === String(selectedBank?.mapel_id || queryMapelId));
    const combinedName = `${mObj?.nama_mapel || ''} ${selectedBank?.judul || ''}`.toLowerCase();
    return combinedName.includes('matematika') || combinedName.includes('mtk');
  }, [selectedBank, mapelList, queryMapelId]);
  const filteredBanksForThisMapel = useMemo(() => {
    return bankList.filter(b => {
      if (queryMapelId && String(b.mapel_id) !== String(queryMapelId)) return false;
      if (queryTingkat && String(b.tingkat_kelas) !== String(queryTingkat) && String(b.tingkat_kelas) !== 'Semua') return false;
      if (queryJenisUjian && b.jenis_ujian && String(b.jenis_ujian).toUpperCase() !== String(queryJenisUjian).toUpperCase()) return false;
      if (!isBankMatchingPeriod(b, runningPeriod)) return false;
      return true;
    });
  }, [bankList, queryMapelId, queryTingkat, queryJenisUjian, runningPeriod]);

  // Kelompokkan daftar soal berdasarkan jenis (PG -> Jawaban Singkat -> Esai), masing-masing mulai nomor 1
  const { groups: groupedSoalSections } = useMemo(
    () => groupAndNormalizeSoalList(soalList, soalPolicy),
    [soalList, soalPolicy]
  );

  const visibleSoalSections = useMemo(() => {
    if (activeTabFilter === 'all') {
      return groupedSoalSections.filter((g) => g.count > 0);
    }
    return groupedSoalSections.filter((g) => g.key === activeTabFilter && g.count > 0);
  }, [groupedSoalSections, activeTabFilter]);

  // Filter list soal berdasarkan tab (Semua, PG, Jawaban Singkat, Esai)
  const filteredSoalList = useMemo(
    () => visibleSoalSections.flatMap((g) => g.items),
    [visibleSoalSections]
  );

  const pgCount = groupedSoalSections.find((g) => g.key === 'pg')?.count || 0;
  const isianCount = groupedSoalSections.find((g) => g.key === 'isian')?.count || 0;
  const esaiCount = groupedSoalSections.find((g) => g.key === 'esai')?.count || 0;

  // Deteksi soal Esai lama yang rubriknya di bawah batas minimal efektif (hanya muncul bila Jawaban Singkat aktif & min > 1)
  const shortEsaiSoalList = useMemo(
    () =>
      soalPolicy.isEsaiMinRelaxed
        ? []
        : (soalList || []).filter(
            (s) =>
              normalizeJenisSoal(s.jenis_soal) === 'esai' &&
              countPlainWords(s.rubrik_esai) < soalPolicy.effectiveMinEsaiWords
          ),
    [soalList, soalPolicy]
  );

  const convertibleShortEsaiList = useMemo(
    () =>
      shortEsaiSoalList.filter((s) => {
        const text = String(s.rubrik_esai || '').trim();
        if (!text) return false;
        return validateGuruSoalByWordPolicy('isian', text, '', soalPolicy).valid;
      }),
    [shortEsaiSoalList, soalPolicy]
  );

  // Pindahkan 1 atau beberapa soal Esai singkat (< effectiveMinEsaiWords) langsung ke Jawaban Singkat
  const handleConvertShortEsaiToIsian = async (targetItems = []) => {
    if (!selectedBank?.id || !Array.isArray(targetItems) || targetItems.length === 0) return;
    if (!soalPolicy.allowIsian) return;

    const isBulk = targetItems.length > 1;
    const confirm = await Swal.fire({
      icon: 'question',
      title: isBulk
        ? `Pindahkan ${targetItems.length} Soal Esai ke Jawaban Singkat?`
        : 'Pindahkan Soal ke Jawaban Singkat?',
      html: `
        <div class="text-left text-xs text-gray-700 space-y-2">
          <p>Sistem akan memindahkan <strong>${targetItems.length} butir soal</strong> dari kategori <b>Esai / Uraian</b> ke <b>Jawaban Singkat</b>:</p>
          <ul class="list-disc pl-4 space-y-1">
            <li>Teks rubrik jawaban (1–${soalPolicy.maxIsianWords} kata) langsung disalin menjadi <b>Kunci Jawaban Singkat</b>.</li>
            <li>Nomor urut per jenis soal dan pembagian bobot nilai (100 poin/jenis) akan otomatis dirapikan.</li>
          </ul>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: isBulk ? `Ya, Pindahkan (${targetItems.length} Soal)` : 'Ya, Pindahkan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#d97706',
    });

    if (!confirm.isConfirmed) return;

    try {
      const BATCH = 10;
      for (let i = 0; i < targetItems.length; i += BATCH) {
        const chunk = targetItems.slice(i, i + BATCH);
        await Promise.all(
          chunk.map((item) =>
            supabase
              .from('cbt_soal')
              .update({
                jenis_soal: 'isian',
                kunci_jawaban: String(item.rubrik_esai || '').trim(),
                rubrik_esai: '',
              })
              .eq('id', item.id)
          )
        );
      }

      await renumberBankSoalByType(supabase, selectedBank.id);
      await recalculateAutoBobot(selectedBank.id);
      await selectBank(selectedBank);

      Swal.fire(
        'Berhasil Dipindahkan',
        `${targetItems.length} butir soal berhasil dipindahkan ke kategori Jawaban Singkat dan nomor urut telah dirapikan.`,
        'success'
      );
    } catch (err) {
      console.error('Error convert esai to isian:', err);
      Swal.fire('Gagal', err?.message || 'Gagal memindahkan soal ke Jawaban Singkat.', 'error');
    }
  };

  const handleOpenTambahSoalModal = (defaultJenis = null) => {
    if (!selectedBank) return;
    const explicitJenis =
      typeof defaultJenis === 'string' && ['pg', 'isian', 'esai'].includes(defaultJenis)
        ? defaultJenis
        : null;
    const candidateJenis =
      explicitJenis || (activeTabFilter !== 'all' ? activeTabFilter : soalPolicy.allowedTypes[0] || 'pg');
    const targetJenis = isJenisSoalAllowed(candidateJenis, soalPolicy)
      ? candidateJenis
      : soalPolicy.allowedTypes[0] || 'pg';

    modalInitialImageUrlsRef.current = [];
    modalUploadedImageUrlsRef.current = [];
    setSoalForm({
      id: null,
      nomor_urut: getNextNomorUrutForJenis(soalList, targetJenis),
      jenis_soal: targetJenis,
      pertanyaan: '',
      gambar_url: '',
      opsi_a: '',
      opsi_a_gambar: '',
      opsi_b: '',
      opsi_b_gambar: '',
      opsi_c: '',
      opsi_c_gambar: '',
      opsi_d: '',
      opsi_d_gambar: '',
      kunci_jawaban: targetJenis === 'pg' ? 'A' : '',
      rubrik_esai: '',
      bobot_nilai: 1.0,
    });
    setIsModalSoalOpen(true);
  };

  const searchableBankList = useMemo(() => {
    const q = bankPickerQuery.trim().toLowerCase();
    const source = bankList || [];
    if (!q) return source;
    return source.filter((b) => {
      const hay = `${b.kode_bank || ''} ${b.judul || ''} ${b.data_mapel?.nama_mapel || ''} kelas ${b.tingkat_kelas || ''} ${b.jenis_ujian || ''} ${b.tahun_pelajaran || ''} ${b.semester || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [bankList, bankPickerQuery]);

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 15mm 15mm 18mm 15mm;
            @bottom-center {
              content: "Halaman " counter(page) " dari " counter(pages);
              font-family: Calibri, Arial, sans-serif;
              font-size: 8.5pt;
              color: #475569;
            }
          }
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `}</style>
      <div className="min-h-screen pb-24 space-y-5 relative print:hidden">
      {/* Sticky Page Header (Standar SMP IT HM 4B) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/cbt/paket-soal')}
              className="w-9 h-9 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 flex items-center justify-center shrink-0 transition cursor-pointer"
              title="Kembali ke Paket Soal"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <BookOpen size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                {selectedBank?.data_mapel?.nama_mapel
                  ? `Butir Soal: ${selectedBank.data_mapel.nama_mapel}`
                  : activeMapel
                  ? `Butir Soal: ${activeMapel.nama_mapel}`
                  : 'Kelola Butir Soal CBT'}
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                {activeKelas ? `Kelas ${activeKelas.nama_kelas} • ` : ''}
                Manajemen butir PG, Isian Singkat, dan Esai dengan Rubrik AI
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchInitialData(currentUser, selectedBank?.id)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>
            {selectedBank && (
              <button
                type="button"
                onClick={() => setIsPrintButirOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold transition cursor-pointer"
                title="Cetak Butir Soal & Kunci Jawaban Terpisah"
              >
                <Printer size={14} />
                <span>Cetak Butir</span>
              </button>
            )}
            {!selectedBank && (
              <button
                type="button"
                onClick={handleOpenNewBank}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-primary hover:bg-indigo-900 text-white font-bold text-xs rounded-xl shadow-sm transition whitespace-nowrap cursor-pointer"
              >
                <Plus size={15} />
                <span>Buat Paket Soal</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Searchable Pilihan Paket Soal */}
      {bankList.length > 0 && (
        <div
          ref={bankPickerRef}
          className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm relative z-20"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
              <Layers size={13} className="text-primary" />
              <span>Pilihan Paket Soal ({bankList.length} paket tersedia)</span>
            </label>
            <button
              type="button"
              onClick={() => navigate('/cbt/paket-soal')}
              className="text-xs font-bold text-primary hover:underline cursor-pointer self-start sm:self-auto"
            >
              Kelola Semua Paket →
            </button>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsBankPickerOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-gray-200 bg-gray-50 hover:bg-white text-left transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Search size={15} className="text-primary shrink-0" />
                <span className="text-xs font-bold text-gray-900 truncate">
                  {selectedBank
                    ? `${selectedBank.kode_bank} — ${selectedBank.judul} (${soalList.length} soal)`
                    : 'Cari & pilih paket soal...'}
                </span>
              </div>
              <ChevronDown
                size={16}
                className={`text-gray-500 shrink-0 transition-transform ${isBankPickerOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {isBankPickerOpen && (
              <div className="absolute left-0 right-0 mt-2 bg-white rounded-2xl border border-gray-200 shadow-xl overflow-hidden z-40">
                <div className="p-2.5 border-b border-gray-100 bg-gray-50">
                  <div className="relative flex items-center">
                    <Search size={14} className="absolute left-3 text-gray-400 pointer-events-none" />
                    <input
                      type="text"
                      autoFocus
                      value={bankPickerQuery}
                      onChange={(e) => setBankPickerQuery(e.target.value)}
                      placeholder="Ketik kode paket, mata pelajaran, tingkat (7/8/9), atau jenis ujian..."
                      className="w-full pl-9 pr-8 py-2 text-xs font-medium bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary"
                    />
                    {bankPickerQuery && (
                      <button
                        type="button"
                        onClick={() => setBankPickerQuery('')}
                        className="absolute right-2.5 p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                  {searchableBankList.length === 0 ? (
                    <div className="p-6 text-center text-xs text-gray-500">
                      Tidak ditemukan paket soal yang cocok dengan "{bankPickerQuery}".
                    </div>
                  ) : (
                    searchableBankList.map((b) => {
                      const isActive = selectedBank && String(selectedBank.id) === String(b.id);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            selectBank(b);
                            setIsBankPickerOpen(false);
                            setBankPickerQuery('');
                          }}
                          className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                            isActive ? 'bg-primaryContainer/70' : 'hover:bg-gray-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                              <span className="px-1.5 py-0.5 rounded bg-primary text-white font-mono font-bold text-[10px]">
                                {b.kode_bank}
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-700 font-bold text-[10px]">
                                Kls {b.tingkat_kelas || '-'}
                              </span>
                              <span className="text-[11px] font-bold text-gray-600">
                                {b.data_mapel?.nama_mapel || '-'}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-gray-900 truncate">{b.judul}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                                Number(b.total_soal || 0) > 0
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {b.total_soal || 0} Soal
                            </span>
                            {isActive && <Check size={15} className="text-primary" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================
          ZONA 1: CARD PAKET SOAL (Tergabung di Atas — Khusus Info & Aksi Paket Soal)
      ======================================================== */}
      {selectedBank ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 bg-primary text-white text-[11px] font-bold rounded-xl uppercase tracking-wider">
                  {selectedBank.kode_bank}
                </span>
                <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-[11px] font-bold rounded-xl border border-indigo-200">
                  {selectedBank.jenis_ujian || 'PSTS'}
                </span>
                <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-[11px] font-bold rounded-xl border border-emerald-200">
                  Tingkat Kelas {selectedBank.tingkat_kelas}
                </span>
                <span className="px-2.5 py-1 bg-purple-50 text-purple-700 text-[11px] font-bold rounded-xl border border-purple-200">
                  {selectedBank.data_mapel?.nama_mapel || 'Mata Pelajaran'}
                </span>
                <span className="px-2.5 py-1 bg-amber-50 text-amber-800 text-[11px] font-bold rounded-xl border border-amber-200">
                  Semester {selectedBank.semester || runningPeriod.semester} • TP {selectedBank.tahun_pelajaran || runningPeriod.tahunPelajaran}
                </span>
                <span className="px-2.5 py-1 bg-blue-50 text-primary text-[11px] font-bold rounded-xl border border-blue-200">
                  {soalList.length} Butir Soal Terisi
                </span>
              </div>

              <h2 className="text-xl font-black text-gray-900 pt-1">
                {selectedBank.judul}
              </h2>

              {getBankPlainDeskripsi(selectedBank.deskripsi) && (
                <p className="text-xs text-gray-600 italic">
                  "{getBankPlainDeskripsi(selectedBank.deskripsi)}"
                </p>
              )}

              {/* Status Pengacakan, Konversi & Kisi-Kisi */}
              {(() => {
                const pMeta = parseBankDeskripsiMeta(selectedBank.deskripsi);
                const pol = pMeta.paketPolicy || DEFAULT_PAKET_POLICY;
                const minTarget = Number(pol.minSoal || 0) || Number(pol.maxSoal || 0) || 40;
                const maxTarget = Number(pol.maxSoal || 0);
                const pct = Math.min(100, Math.round((soalList.length / Math.max(1, minTarget)) * 100));
                const isOver = maxTarget > 0 && soalList.length > maxTarget;
                const isDone = soalList.length >= minTarget && !isOver;
                return (
                  <div className="pt-2 max-w-md">
                    <div className="flex items-center justify-between text-[11px] font-bold mb-1 tabular-nums">
                      <span className="text-gray-700">
                        Progres Target Soal: {soalList.length} / {minTarget}
                        {maxTarget > minTarget ? `–${maxTarget}` : ''} butir
                      </span>
                      <span className={isOver ? 'text-amber-700' : isDone ? 'text-emerald-700' : 'text-primary'}>
                        {pct}%{isOver ? ' (Melebihi maks)' : isDone ? ' (Tercapai)' : ''}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-gray-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isOver ? 'bg-amber-500' : isDone ? 'bg-emerald-600' : 'bg-primary'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                <span className={`px-2 py-0.5 rounded font-bold ${selectedBank.acak_soal !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                  {selectedBank.acak_soal !== false ? '✓ Acak Soal Aktif' : '✗ Soal Urut'}
                </span>
                <span className={`px-2 py-0.5 rounded font-bold ${selectedBank.acak_opsi !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                  {selectedBank.acak_opsi !== false ? '✓ Acak Opsi Aktif' : '✗ Opsi Urut'}
                </span>
                {(() => {
                  const matchedMapel = mapelList.find((m) => String(m.id) === String(selectedBank.mapel_id));
                  const bankKkm = extractKkmAkademik(matchedMapel?.kkm_mapel, DEFAULT_CBT_KKM);
                  return (
                    <span className="px-2 py-0.5 rounded font-bold bg-blue-100 text-blue-800">
                      Konversi: {getSkemaKonversiLabel(selectedBank.skema_konversi, bankKkm)}
                    </span>
                  );
                })()}
                {parseBankDeskripsiMeta(selectedBank.deskripsi).keyboardAman && (
                  <span className="px-2 py-0.5 rounded font-bold bg-indigo-100 text-indigo-800">
                    ✓ Keyboard Aman (Anti-Terjemahan)
                  </span>
                )}
                {(() => {
                  const kisiMeta = parseBankDeskripsiMeta(selectedBank.deskripsi).kisiKisi;
                  const outdated = isKisiKisiOutdated(kisiMeta, soalList.length);
                  return (
                    <span
                      className={`px-2 py-0.5 rounded font-bold ${
                        kisiMeta?.status === 'published'
                          ? 'bg-emerald-100 text-emerald-800'
                          : kisiMeta
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      {kisiMeta?.status === 'published'
                        ? outdated
                          ? '✓ Kisi-Kisi Terbit (Perlu Pembaruan)'
                          : '✓ Kisi-Kisi Terbit ke Siswa'
                        : kisiMeta
                        ? 'Kisi-Kisi Draf'
                        : 'Kisi-Kisi Belum Dibuat'}
                    </span>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* Aksi KHUSUS Level Paket Soal (3 tombol berlabel jelas — selaras konsep Zona 1 Mobile) */}
          <div className="pt-3 border-t border-gray-100 grid grid-cols-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between gap-2">
            <div className="col-span-2 sm:col-span-1 grid grid-cols-2 sm:flex sm:items-center gap-2">
              <button
                onClick={() => {
                  setBankForm({
                    id: selectedBank.id,
                    kode_bank: selectedBank.kode_bank,
                    judul: selectedBank.judul,
                    mapel_id: selectedBank.mapel_id ? String(selectedBank.mapel_id) : '',
                    tingkat_kelas: String(selectedBank.tingkat_kelas || '7'),
                    jenis_ujian: normalizeJenisUjian(selectedBank.jenis_ujian || 'PSTS'),
                    tahun_pelajaran: selectedBank.tahun_pelajaran || runningPeriod.tahunPelajaran,
                    semester: selectedBank.semester || runningPeriod.semester,
                    guru_id: selectedBank.guru_id || '',
                    deskripsi: getBankPlainDeskripsi(selectedBank.deskripsi),
                  });
                  setIsModalBankOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-primary bg-blue-50/70 hover:bg-blue-100 border border-blue-200 rounded-xl transition"
                title="Edit Info Paket Soal"
              >
                <Edit3 size={14} />
                <span>Edit Paket</span>
              </button>

              <button
                onClick={() => setIsPengaturanSoalOpen(true)}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl transition"
                title="Pengaturan Acak Soal, Acak Opsi, Konversi Nilai"
              >
                <Settings size={14} />
                <span>Pengaturan</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (soalList.length === 0) {
                    Swal.fire('Belum Ada Soal', 'Tambahkan minimal 1 butir soal terlebih dahulu sebelum menyusun kisi-kisi siswa.', 'info');
                    return;
                  }
                  setIsKisiKisiModalOpen(true);
                }}
                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 rounded-xl shadow-sm transition cursor-pointer"
                title="Susun & Terbitkan Kisi-Kisi Ujian untuk Siswa"
              >
                <ClipboardList size={14} />
                <span>Kisi-Kisi Siswa</span>
              </button>
            </div>

            <button
              onClick={() => handleDeleteBank(selectedBank.id)}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-red-600 bg-red-50/70 hover:bg-red-100 border border-red-200 rounded-xl transition"
              title="Hapus Paket Soal beserta seluruh isinya"
            >
              <Trash2 size={14} />
              <span>Hapus Paket</span>
            </button>
          </div>
        </div>
      ) : (
        /* Empty State: Belum Ada Paket Soal */
        <div className="bg-white rounded-2xl p-10 text-center border-2 border-dashed border-gray-200 space-y-4">
          <BookOpen className="w-12 h-12 text-primary/40 mx-auto" />
          <div>
            <div className="flex items-center justify-center gap-2 mb-2">
              {queryJenisUjian && (
                <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-xs font-black rounded-lg border border-indigo-200">
                  Jenis: {queryJenisUjian}
                </span>
              )}
              {queryTingkat && (
                <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-lg border border-emerald-200">
                  Tingkat: Kelas {queryTingkat}
                </span>
              )}
              {activeMapel && (
                <span className="px-2.5 py-1 bg-purple-50 text-purple-700 text-xs font-bold rounded-lg border border-purple-200">
                  Mapel: {activeMapel.nama_mapel}
                </span>
              )}
            </div>
            <h3 className="text-base font-bold text-gray-800">
              Paket Soal Belum Dibuat
            </h3>
            <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
              {activeMapel
                ? `Paket soal untuk mata pelajaran "${activeMapel.nama_mapel}" (${queryJenisUjian || 'PSTS'}${queryTingkat ? ` - Kelas ${queryTingkat}` : ''}) belum tersedia di sistem. Silakan buat paket soal baru terlebih dahulu.`
                : 'Mata pelajaran ini belum memiliki paket soal. Silakan klik tombol di bawah untuk membuat paket soal pertama.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenNewBank}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md transition"
          >
            <Plus size={16} />
            <span>Buat Paket Soal Baru {queryJenisUjian ? `(${queryJenisUjian})` : ''}</span>
          </button>
        </div>
      )}

      {/* ========================================================
          ZONA 2: AKSI MASSAL BUTIR SOAL, FILTER TABS & SKEMA BOBOT
          (Menyamakan Konsep Zona Mobile-App secara Responsif)
      ======================================================== */}
      {selectedBank && (
        <div className="space-y-3">
          {/* Bar Aksi Massal Butir Soal (Templat, Impor Excel, Generate AI) */}
          <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center bg-white p-3 rounded-2xl border border-gray-200 shadow-xs">
            <button
              type="button"
              onClick={handleExportTemplate}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl transition sm:flex-none"
              title="Download Format Excel Soal"
            >
              <Download size={14} />
              <span>Templat</span>
            </button>

            <label className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-700 bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer transition sm:flex-none">
              <Upload size={14} />
              <span>Impor Excel</span>
              <input
                type="file"
                accept=".xlsx, .xls"
                onChange={handleImportExcel}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={handleOpenAiGenerator}
              className="flex items-center justify-center gap-1.5 px-4 py-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-sm transition sm:flex-none"
              title="Generate Butir Soal Massal Otomatis dari Tujuan Pembelajaran (TP)"
            >
              <Sparkles size={14} className="text-amber-200" />
              <span className="truncate">Generate AI</span>
            </button>

            <button
              type="button"
              onClick={() => setIsPrintButirOpen(true)}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-primary bg-primaryContainer hover:bg-indigo-100 border border-indigo-200 rounded-xl transition sm:flex-none cursor-pointer"
              title="Cetak Naskah Butir Soal / Kunci Jawaban Terpisah"
            >
              <Printer size={14} />
              <span>Cetak Butir</span>
            </button>
          </div>

          {/* Filter Tabs Jenis Soal (Semua, PG, Isian, Esai) */}
          <div className="bg-white p-2.5 rounded-2xl border border-gray-200 shadow-xs">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <button
                onClick={() => setActiveTabFilter('all')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTabFilter === 'all'
                    ? 'bg-primary text-white shadow-xs'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <span>Semua Butir Soal</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${activeTabFilter === 'all' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'}`}>
                  {soalList.length}
                </span>
              </button>

              {(soalPolicy.allowPg || pgCount > 0) && (
                <button
                  onClick={() => setActiveTabFilter('pg')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                    activeTabFilter === 'pg'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  <span>Pilihan Ganda</span>
                  {!soalPolicy.allowPg && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black">
                      Nonaktif
                    </span>
                  )}
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${activeTabFilter === 'pg' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'}`}>
                    {pgCount}
                  </span>
                </button>
              )}

              {(soalPolicy.allowIsian || isianCount > 0) && (
                <button
                  onClick={() => setActiveTabFilter('isian')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                    activeTabFilter === 'isian'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  <span>Jawaban Singkat</span>
                  {!soalPolicy.allowIsian && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black">
                      Nonaktif
                    </span>
                  )}
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${activeTabFilter === 'isian' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'}`}>
                    {isianCount}
                  </span>
                </button>
              )}

              {(soalPolicy.allowEsai || esaiCount > 0) && (
                <button
                  onClick={() => setActiveTabFilter('esai')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                    activeTabFilter === 'esai'
                      ? 'bg-purple-600 text-white shadow-xs'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  <span>Esai (AI Rubrik)</span>
                  {!soalPolicy.allowEsai && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black">
                      Nonaktif
                    </span>
                  )}
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${activeTabFilter === 'esai' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'}`}>
                    {esaiCount}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Card Skema Bobot Mandiri + Tombol Seimbangkan & Hapus Semua (Hanya muncul bila ada soal) */}
          {soalList.length > 0 && (
            <div className="bg-white p-3.5 rounded-2xl border border-gray-200 shadow-xs space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-gray-600">Skema Bobot Mandiri (100 Poin/Jenis):</span>
                {pgCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-blue-50 text-blue-700 font-bold border border-blue-200">
                    PG: {pgCount} Soal ({(100 / pgCount).toFixed(1)} Poin/butir = 100 Poin)
                  </span>
                )}
                {isianCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-700 font-bold border border-amber-200">
                    Isian: {isianCount} Soal ({(100 / isianCount).toFixed(1)} Poin/butir = 100 Poin)
                  </span>
                )}
                {esaiCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-purple-50 text-purple-700 font-bold border border-purple-200">
                    Esai: {esaiCount} Soal ({(100 / esaiCount).toFixed(1)} Poin/butir = 100 Poin)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={handleManualSyncBobot}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold border border-indigo-200 transition"
                  title="Hitung ulang pembagian bobot 100 poin untuk masing-masing jenis soal"
                >
                  <RefreshCw size={13} />
                  <span>Seimbangkan Bobot</span>
                </button>
                <button
                  type="button"
                  onClick={handleDeleteAllSoal}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-red-50 hover:bg-red-100 text-red-700 rounded-xl text-xs font-bold border border-red-200 transition"
                  title="Hapus semua butir soal beserta gambarnya di dalam paket soal ini"
                >
                  <Trash2 size={13} />
                  <span>Hapus Semua Soal ({soalList.length})</span>
                </button>
              </div>
            </div>
          )}

          {/* Banner Deteksi Otomatis Soal Esai Singkat (hanya muncul jika Jawaban Singkat aktif & ada Esai < min kata) */}
          {shortEsaiSoalList.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 leading-relaxed">
                  <p className="font-extrabold">
                    Ditemukan {shortEsaiSoalList.length} soal Esai dengan rubrik di bawah minimal {soalPolicy.effectiveMinEsaiWords} kata
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    {convertibleShortEsaiList.length > 0
                      ? `${convertibleShortEsaiList.length} soal di antaranya berkunci singkat (1–${soalPolicy.maxIsianWords} kata) dan dapat dipindahkan otomatis ke Jawaban Singkat dalam 1 klik, atau lengkapi uraian rubriknya bila memang soal Esai.`
                      : `Silakan edit soal Esai tersebut untuk melengkapi uraian pedoman jawaban minimal ${soalPolicy.effectiveMinEsaiWords} kata.`}
                  </p>
                </div>
              </div>
              {convertibleShortEsaiList.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleConvertShortEsaiToIsian(convertibleShortEsaiList)}
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>Pindahkan Semua ke Jawaban Singkat ({convertibleShortEsaiList.length})</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================================
          ZONA 3: DAFTAR BUTIR SOAL (DENGAN DUKUNGAN GAMBAR SOAL & OPSI)
      ======================================================== */}
      {selectedBank && (
        <div className="space-y-4">
          {filteredSoalList.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 text-center border border-gray-200 shadow-sm space-y-4">
              <FileText className="w-11 h-11 text-gray-300 mx-auto" />
              <div>
                <p className="text-sm font-bold text-gray-700">
                  {soalList.length === 0
                    ? 'Paket Soal Masih Kosong'
                    : `Belum ada butir soal kategori ${activeTabFilter.toUpperCase()}`}
                </p>
                <p className="text-xs text-gray-400 mt-1">
                  Tambahkan butir soal secara manual, generate otomatis dengan AI, atau impor dari file Excel.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleOpenTambahSoalModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-sm transition"
                >
                  <Plus size={15} />
                  <span>Tambah Soal Manual</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenAiGenerator}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-sm transition"
                >
                  <Sparkles size={14} className="text-amber-200" />
                  <span>Generate Soal AI</span>
                </button>
                <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer transition">
                  <Upload size={14} />
                  <span>Impor Excel</span>
                  <input
                    type="file"
                    accept=".xlsx, .xls"
                    onChange={handleImportExcel}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {visibleSoalSections.map((section) => {
                const headerTheme =
                  section.key === 'pg'
                    ? {
                        wrap: 'bg-blue-50/80 border-blue-200',
                        badge: 'bg-blue-600 text-white',
                        title: 'text-blue-950',
                        count: 'bg-white text-blue-700 border-blue-200',
                        btn: 'bg-blue-600 hover:bg-blue-700 text-white',
                        numBg: 'bg-primary text-white',
                      }
                    : section.key === 'isian'
                    ? {
                        wrap: 'bg-amber-50/80 border-amber-200',
                        badge: 'bg-amber-600 text-white',
                        title: 'text-amber-950',
                        count: 'bg-white text-amber-800 border-amber-200',
                        btn: 'bg-amber-600 hover:bg-amber-700 text-white',
                        numBg: 'bg-amber-600 text-white',
                      }
                    : {
                        wrap: 'bg-purple-50/80 border-purple-200',
                        badge: 'bg-purple-600 text-white',
                        title: 'text-purple-950',
                        count: 'bg-white text-purple-700 border-purple-200',
                        btn: 'bg-purple-600 hover:bg-purple-700 text-white',
                        numBg: 'bg-purple-600 text-white',
                      };

                return (
                  <div key={section.key} className="space-y-3">
                    {/* Header Kelompok Jenis Soal */}
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-2xl border ${headerTheme.wrap}`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black tracking-wide uppercase ${headerTheme.badge}`}
                        >
                          Bagian {section.code}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className={`text-sm font-black ${headerTheme.title}`}>
                              {section.label}
                            </h3>
                            {!section.isAllowed && (
                              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-black">
                                Dinonaktifkan di Pengaturan Ujian
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-gray-500">
                            Penomoran berurutan mandiri mulai dari No. 1 ({section.count} butir)
                            {section.key === 'isian' ? ` • Maks. ${soalPolicy.maxIsianWords} kata` : ''}
                            {section.key === 'esai'
                              ? soalPolicy.isEsaiMinRelaxed
                                ? ' • Min. 1 kata (keringanan otomatis)'
                                : ` • Min. ${soalPolicy.effectiveMinEsaiWords} kata`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold border ${headerTheme.count}`}
                        >
                          {section.count} Soal
                        </span>
                        {section.isAllowed && (
                          <button
                            type="button"
                            onClick={() => handleOpenTambahSoalModal(section.key)}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-bold shadow-xs transition ${headerTheme.btn}`}
                          >
                            <Plus size={13} />
                            <span>Tambah {section.shortLabel}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Daftar Butir Soal dalam Kelompok */}
                    <div className="space-y-3">
                      {section.items.map((s) => {
                        const nomorTampil = s.displayNomor || s.nomor_urut;
                        return (
                          <div
                            key={s.id}
                            className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 hover:border-blue-200 transition space-y-3"
                          >
                            <div className="flex justify-between items-start">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`w-7 h-7 flex items-center justify-center text-xs font-black rounded-lg ${headerTheme.numBg}`}
                                >
                                  {nomorTampil}
                                </span>
                                <span
                                  className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                                    s.jenis_soal === 'pg'
                                      ? 'bg-blue-50 text-blue-700'
                                      : s.jenis_soal === 'isian'
                                      ? 'bg-amber-50 text-amber-700'
                                      : 'bg-purple-50 text-purple-700'
                                  }`}
                                >
                                  {section.label}
                                </span>
                                <span className="text-xs text-gray-400 font-semibold">
                                  Bobot: {s.bobot_nilai} Poin
                                </span>
                              </div>

                              {/* Tombol Edit & Hapus Soal */}
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => handleOpenEditSoal(s)}
                                  className="p-1.5 text-gray-500 hover:text-primary hover:bg-blue-50 rounded-lg transition"
                                  title="Edit Butir Soal"
                                >
                                  <Edit3 size={15} />
                                </button>
                                <button
                                  onClick={() => handleDeleteSoal(s.id)}
                                  className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                                  title="Hapus Soal"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </div>

                            {/* Teks Pertanyaan */}
                            <div className="text-sm font-semibold text-gray-800 leading-relaxed">
                              <CbtMathRenderer text={s.pertanyaan} />
                            </div>

                            {/* Gambar Soal (Lebar Penuh 100% sampai border kanan card + Klik untuk Zoom) */}
                            {s.gambar_url && (
                              <CbtZoomableImage
                                src={s.gambar_url}
                                alt={`Gambar ${section.label} No ${nomorTampil}`}
                                caption={`Gambar ${section.label} No. ${nomorTampil}`}
                                containerClassName="my-2"
                              />
                            )}

                            {/* Render Opsi Pilihan Ganda (Dengan Gambar Opsi jika ada) */}
                            {s.jenis_soal === 'pg' && s.opsi_jawaban && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                {s.opsi_jawaban.map((op) => {
                                  const isCorrect =
                                    String(op.id).toUpperCase() === String(s.kunci_jawaban).toUpperCase();
                                  return (
                                    <div
                                      key={op.id}
                                      className={`p-2.5 rounded-xl border flex flex-col gap-1.5 text-xs transition ${
                                        isCorrect
                                          ? 'bg-emerald-50/80 border-emerald-400 text-emerald-950 font-bold shadow-xs'
                                          : 'bg-gray-50 border-gray-200 text-gray-700'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                          <span
                                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black ${
                                              isCorrect
                                                ? 'bg-emerald-600 text-white'
                                                : 'bg-gray-300 text-gray-700'
                                            }`}
                                          >
                                            {op.id}
                                          </span>
                                          <span>
                                            <CbtMathRenderer text={op.text} inline />
                                          </span>
                                        </div>
                                        {isCorrect && (
                                          <span className="text-[10px] text-emerald-700 font-black bg-emerald-100 px-1.5 py-0.5 rounded">
                                            Kunci Benar
                                          </span>
                                        )}
                                      </div>

                                      {/* Gambar Opsi Jika Ada (Lebar Penuh Card Opsi + Klik untuk Zoom) */}
                                      {op.gambar_url && (
                                        <CbtZoomableImage
                                          src={op.gambar_url}
                                          alt={`Gambar Opsi ${op.id}`}
                                          caption={`Gambar Opsi ${op.id} (${section.label} No. ${nomorTampil})`}
                                          maxHeightClass="max-h-[45dvh]"
                                          compact
                                          containerClassName="mt-1.5"
                                        />
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Render Detail Khusus Jawaban Singkat */}
                            {s.jenis_soal === 'isian' && (
                              <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl text-xs flex items-center gap-2">
                                <span className="font-bold text-amber-900">Kunci Jawaban Singkat:</span>
                                <span className="font-extrabold text-amber-950 bg-white px-2.5 py-1 rounded border border-amber-300">
                                  <CbtMathRenderer text={s.kunci_jawaban} inline />
                                </span>
                              </div>
                            )}

                            {/* Render Detail Khusus Esai (AI Rubrik) */}
                            {s.jenis_soal === 'esai' && (() => {
                              const rubrikWc = countPlainWords(s.rubrik_esai);
                              const isShortEsai = !soalPolicy.isEsaiMinRelaxed && rubrikWc < soalPolicy.effectiveMinEsaiWords;
                              const canQuickConvert =
                                isShortEsai &&
                                soalPolicy.allowIsian &&
                                Boolean(String(s.rubrik_esai || '').trim()) &&
                                validateGuruSoalByWordPolicy('isian', s.rubrik_esai, '', soalPolicy).valid;
                              return (
                                <div className={`p-3 border rounded-xl text-xs space-y-1.5 ${isShortEsai ? 'bg-amber-50/60 border-amber-300' : 'bg-purple-50/60 border-purple-200'}`}>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className={`text-[11px] font-bold ${isShortEsai ? 'text-amber-900' : 'text-purple-900'}`}>
                                      Rubrik / Konsep Kunci Penilaian AI:
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {isShortEsai && (
                                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold">
                                          {rubrikWc} / min. {soalPolicy.effectiveMinEsaiWords} kata
                                        </span>
                                      )}
                                      {canQuickConvert && (
                                        <button
                                          type="button"
                                          onClick={() => handleConvertShortEsaiToIsian([s])}
                                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-extrabold shadow-xs transition cursor-pointer"
                                        >
                                          <RefreshCw size={11} />
                                          <span>Pindahkan ke Jawaban Singkat</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="text-purple-900 bg-white p-2.5 rounded-lg border border-purple-200 leading-relaxed">
                                    <CbtMathRenderer text={s.rubrik_esai || '-'} />
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================
          MODAL 1: PENGATURAN SOAL
      ======================================================== */}
      {isPengaturanSoalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl p-6 animate-in zoom-in-95">
            <h3 className="text-base font-bold text-primary mb-4 flex items-center gap-2">
              <Settings size={18} />
              <span>Pengaturan Soal CBT</span>
            </h3>

            <form onSubmit={handleSavePengaturanSoal} className="space-y-4">
              <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-bold text-gray-700">Acak Nomor Soal</span>
                  <input
                    type="checkbox"
                    checked={pengaturanSoal.acak_soal}
                    onChange={(e) =>
                      setPengaturanSoal({ ...pengaturanSoal, acak_soal: e.target.checked })
                    }
                    className="h-4 w-4 text-primary rounded"
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-bold text-gray-700">Acak Opsi Pilihan Ganda</span>
                  <input
                    type="checkbox"
                    checked={pengaturanSoal.acak_opsi}
                    onChange={(e) =>
                      setPengaturanSoal({ ...pengaturanSoal, acak_opsi: e.target.checked })
                    }
                    className="h-4 w-4 text-primary rounded"
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-bold text-gray-700">Wajib Dijawab Semua</span>
                  <input
                    type="checkbox"
                    checked={pengaturanSoal.wajib_dijawab}
                    onChange={(e) =>
                      setPengaturanSoal({ ...pengaturanSoal, wajib_dijawab: e.target.checked })
                    }
                    className="h-4 w-4 text-primary rounded"
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-bold text-gray-700">Mode Berkelanjutan (Simpan Otomatis)</span>
                  <input
                    type="checkbox"
                    checked={pengaturanSoal.mode_berkelanjutan}
                    onChange={(e) =>
                      setPengaturanSoal({ ...pengaturanSoal, mode_berkelanjutan: e.target.checked })
                    }
                    className="h-4 w-4 text-primary rounded"
                  />
                </label>

                <label className="flex items-start justify-between gap-3 cursor-pointer pt-2.5 border-t border-slate-200">
                  <div>
                    <span className="text-xs font-extrabold text-primary block">
                      Keyboard Aman Aplikasi (Anti-Terjemahan)
                    </span>
                    <span className="text-[11px] text-gray-500 block leading-snug mt-0.5">
                      Ganti keyboard HP siswa (Gboard/Samsung Translate) dengan keyboard QWERTY internal aplikasi. Sangat disarankan untuk mapel Bahasa Inggris / Bahasa Arab.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(pengaturanSoal.keyboard_aman)}
                    onChange={(e) =>
                      setPengaturanSoal({ ...pengaturanSoal, keyboard_aman: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 text-primary rounded shrink-0"
                  />
                </label>
              </div>

              {(() => {
                const matchedMapel = mapelList.find((m) => String(m.id) === String(selectedBank?.mapel_id));
                const bankKkm = extractKkmAkademik(matchedMapel?.kkm_mapel, DEFAULT_CBT_KKM);
                const kompresFloor = getCbtKompresFloor(bankKkm);
                return (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-xs font-bold text-gray-700">
                        Skema Konversi Nilai
                      </label>
                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                        KKM Mapel: {bankKkm}
                      </span>
                    </div>
                    <select
                      value={pengaturanSoal.skema_konversi}
                      onChange={(e) =>
                        setPengaturanSoal({ ...pengaturanSoal, skema_konversi: e.target.value })
                      }
                      className="w-full text-xs border border-gray-300 rounded-xl p-2.5 bg-white outline-none focus:ring-2 focus:ring-primary"
                    >
                      <option value="asli">Asli (Skala Murni 0–100)</option>
                      <option value="kkm">Di atas KKM (Rentang {bankKkm}–100 / Semua Tuntas)</option>
                      <option value="kompres">Kompres (Rentang {kompresFloor}–100 / KKM - 10 s.d. 100)</option>
                    </select>
                  </div>
                );
              })()}

              <div className="pt-4 border-t border-gray-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsPengaturanSoalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md"
                >
                  Terapkan Pengaturan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 2: CRUD BUTIR SOAL (DENGAN FITUR GAMBAR SOAL & OPSI PG)
      ======================================================== */}
      {isModalSoalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl my-8 overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-5 bg-primary text-white flex justify-between items-center">
              <h3 className="font-bold text-base flex items-center gap-2">
                <FileText size={18} />
                <span>{soalForm.id ? 'Edit Butir Soal' : 'Tambah Butir Soal Baru'}</span>
              </h3>
              <button
                type="button"
                onClick={handleCloseSoalModal}
                className="p-1 rounded-lg hover:bg-white/20 text-white"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSoal} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Pintasan Generate Soal Massal dengan AI (Dari Tujuan Pembelajaran) */}
              {!soalForm.id && (
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-gradient-to-r from-violet-50 to-indigo-50 border border-violet-200 rounded-xl">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-violet-950">
                      <Sparkles size={14} className="text-violet-600" />
                      <span>Ingin Buat Banyak Soal Otomatis dari Tujuan Pembelajaran (TP)?</span>
                    </div>
                    <p className="text-[11px] text-violet-700">
                      Generate hingga {MAX_BULK_QUESTIONS} butir soal (PG, Isian, Esai) sekaligus dari daftar TP aktif.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      handleCloseSoalModal();
                      handleOpenAiGenerator();
                    }}
                    className="px-3.5 py-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Sparkles size={13} />
                    <span>Generate Soal Massal AI</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Nomor Urut <span className="font-normal text-gray-400">(per jenis)</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={soalForm.nomor_urut}
                    onChange={(e) => setSoalForm({ ...soalForm, nomor_urut: e.target.value })}
                    className="w-full text-xs border rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Jenis Soal</label>
                  <select
                    value={soalForm.jenis_soal}
                    onChange={(e) => {
                      const nextJenis = normalizeJenisSoal(e.target.value);
                      const remainingOthers = soalList.filter(
                        (item) => String(item.id) !== String(soalForm.id)
                      );
                      const nextNo = getNextNomorUrutForJenis(remainingOthers, nextJenis);
                      setSoalForm((prev) => ({
                        ...prev,
                        jenis_soal: nextJenis,
                        nomor_urut: nextNo,
                        kunci_jawaban:
                          nextJenis === 'pg'
                            ? ['A', 'B', 'C', 'D'].includes(String(prev.kunci_jawaban || '').toUpperCase())
                              ? String(prev.kunci_jawaban).toUpperCase()
                              : 'A'
                            : nextJenis === 'isian'
                            ? prev.jenis_soal === 'isian'
                              ? prev.kunci_jawaban
                              : ''
                            : '',
                      }));
                    }}
                    className="w-full text-xs border rounded-xl p-2.5 bg-white outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="pg" disabled={!soalPolicy.allowPg}>
                      Pilihan Ganda (PG){!soalPolicy.allowPg ? ' (Dinonaktifkan di Pengaturan Ujian)' : ''}
                    </option>
                    <option value="isian" disabled={!soalPolicy.allowIsian}>
                      Jawaban Singkat (Maks. {soalPolicy.maxIsianWords} kata){!soalPolicy.allowIsian ? ' (Dinonaktifkan)' : ''}
                    </option>
                    <option value="esai" disabled={!soalPolicy.allowEsai}>
                      Esai / Uraian (Min. {soalPolicy.effectiveMinEsaiWords} kata){!soalPolicy.allowEsai ? ' (Dinonaktifkan)' : ''}
                    </option>
                  </select>
                </div>
                <div>
                  <label htmlFor="cbt-soal-bobot-nilai" className="block text-xs font-bold text-gray-700 mb-1">
                    Bobot Nilai
                  </label>
                  <input
                    id="cbt-soal-bobot-nilai"
                    name="bobot_nilai"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.01"
                    value={soalForm.bobot_nilai}
                    onInvalid={(e) =>
                      e.target.setCustomValidity(
                        'Masukkan bobot nilai berupa angka lebih dari 0 (boleh desimal, misalnya 3,33).'
                      )
                    }
                    onChange={(e) => {
                      e.target.setCustomValidity('');
                      setSoalForm({ ...soalForm, bobot_nilai: e.target.value });
                    }}
                    className="w-full text-xs border rounded-xl p-2.5 focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    required
                  />
                </div>
              </div>

              {/* Bilah Alat Simbol Matematika SMP (Khusus Mata Pelajaran Matematika) */}
              {isMatematikaMapel && (
                <CbtMathToolbar
                  onInsert={handleInsertMath}
                  activeTarget={activeMathTarget}
                  onChangeTarget={setActiveMathTarget}
                />
              )}

              {/* Teks Pertanyaan */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Pertanyaan / Instruksi Soal *
                </label>
                <textarea
                  rows={4}
                  placeholder={
                    isMatematikaMapel
                      ? 'Ketik teks pertanyaan soal di sini... (Gunakan $...$ untuk rumus matematika)'
                      : 'Ketik teks pertanyaan soal di sini...'
                  }
                  value={soalForm.pertanyaan}
                  onFocus={() => setActiveMathTarget('pertanyaan')}
                  onChange={(e) => setSoalForm({ ...soalForm, pertanyaan: e.target.value })}
                  className="w-full text-xs border rounded-xl p-3 outline-none focus:ring-2 focus:ring-primary font-sans"
                  required
                />

                {/* Live Preview Rumus Matematika Soal (Khusus Mata Pelajaran Matematika) */}
                {isMatematikaMapel && (
                  <div className="mt-2 p-3 bg-gradient-to-r from-blue-50/70 to-indigo-50/70 rounded-xl border border-indigo-100 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-indigo-900">
                      <span className="flex items-center gap-1.5">
                        <Eye size={13} className="text-indigo-600" />
                        <span>Live Preview Tampilan Soal Siswa:</span>
                      </span>
                      <span className="text-[10px] text-indigo-600 font-semibold bg-white px-2 py-0.5 rounded border border-indigo-200">
                        KaTeX Real-Time
                      </span>
                    </div>
                    <div className="bg-white p-3 rounded-lg border border-indigo-100 text-sm font-medium text-gray-800 min-h-[44px] leading-relaxed shadow-2xs overflow-x-auto">
                      {soalForm.pertanyaan ? (
                        <CbtMathRenderer text={soalForm.pertanyaan} />
                      ) : (
                        <span className="text-gray-400 italic text-xs">
                          Tampilan visual soal beserta rumus matematika ($...$) akan langsung terlihat di sini saat {getSapaanPegawai()} mengetik...
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* FITUR GAMBAR & DIAGRAM SOAL (Untuk SEMUA JENIS SOAL) */}
              <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                    <ImageIcon size={14} className="text-primary" />
                    <span>Gambar / Diagram Soal (Geometri, Diagram Venn, Grafik, Koordinat)</span>
                  </label>
                  {uploadingImage && (
                    <span className="text-[11px] text-primary flex items-center gap-1">
                      <Loader2 size={12} className="animate-spin" /> Mengunggah & Memproses...
                    </span>
                  )}
                </div>

                {soalForm.gambar_url ? (
                  <div className="bg-white p-3 rounded-xl border border-gray-200 space-y-2.5">
                    <CbtZoomableImage
                      src={soalForm.gambar_url}
                      alt="Preview Gambar Soal"
                      caption="Pratinjau Gambar Soal"
                      maxHeightClass="max-h-[55dvh]"
                    />
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-gray-500 font-medium break-all line-clamp-1">
                        {soalForm.gambar_url}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <label className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-primary bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer transition">
                          <Crop size={12} /> Ganti Gambar
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleFileSelectForCrop(e, 'gambar_url')}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={uploadingImage}
                          onClick={async () => {
                            const mObj =
                              selectedBank?.data_mapel ||
                              mapelList.find((m) => String(m.id) === String(selectedBank?.mapel_id || queryMapelId));
                            const promptSource = `${mObj?.nama_mapel || ''} ${soalForm.pertanyaan || selectedBank?.judul || 'materi pelajaran'}`;
                            setUploadingImage(true);
                            try {
                              const newImgUrl = await generateAiDiagramImage(promptSource);
                              setSoalForm((prev) => ({ ...prev, gambar_url: newImgUrl }));
                            } catch (err) {
                              Swal.fire('Gagal Membuat Gambar AI', err.message || 'Terjadi kesalahan.', 'error');
                            } finally {
                              setUploadingImage(false);
                            }
                          }}
                          className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition disabled:opacity-50"
                        >
                          <RefreshCw size={12} className={uploadingImage ? 'animate-spin' : ''} /> {uploadingImage ? 'Menyusun...' : 'Variasi Gambar AI Baru'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSoalForm(prev => ({ ...prev, gambar_url: '' }))}
                          className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition"
                        >
                          <Trash2 size={12} /> Hapus Gambar
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-primary bg-white hover:bg-blue-50 border border-blue-200 rounded-xl cursor-pointer transition shadow-xs">
                        <Crop size={14} className="text-emerald-600" />
                        <span>Unggah & Crop Diagram / Gambar Soal</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleFileSelectForCrop(e, 'gambar_url')}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={async () => {
                          if (!soalForm.pertanyaan || !soalForm.pertanyaan.trim()) {
                            Swal.fire('Teks Soal Kosong', 'Ketik teks pertanyaan terlebih dahulu agar AI dapat membuat gambar ilustrasi yang sesuai.', 'info');
                            return;
                          }
                          const mObj =
                            selectedBank?.data_mapel ||
                            mapelList.find((m) => String(m.id) === String(selectedBank?.mapel_id || queryMapelId));
                          const promptSource = `${mObj?.nama_mapel || ''} ${soalForm.pertanyaan}`;
                          setUploadingImage(true);
                          try {
                            const aiUrl = await generateAiDiagramImage(promptSource);
                            setSoalForm((prev) => ({ ...prev, gambar_url: aiUrl }));
                          } catch (err) {
                            Swal.fire('Gagal Membuat Gambar AI', err.message || 'Terjadi kesalahan.', 'error');
                          } finally {
                            setUploadingImage(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 rounded-xl cursor-pointer transition shadow-xs disabled:opacity-50"
                      >
                        {uploadingImage ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        <span>{uploadingImage ? 'Membuat Gambar AI...' : 'Generate Gambar AI Otomatis'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1">
                      Unggah gambar manual (JPG/PNG/WebP) atau klik <strong>Generate Gambar AI Otomatis</strong> sesuai isi teks soal.
                    </p>
                  </div>
                )}
              </div>

              {/* FITUR PILIHAN GANDA (Dengan Dukungan Gambar & Rumus per Opsi) */}
              {soalForm.jenis_soal === 'pg' && (
                <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-800">
                      Opsi Pilihan Ganda & Centang Kunci Jawaban Benar:
                    </span>
                    <span className="text-[11px] text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded">
                      Kunci Terpilih: {soalForm.kunci_jawaban}
                    </span>
                  </div>

                  {['A', 'B', 'C', 'D'].map((opsiKey) => {
                    const imgField = `opsi_${opsiKey.toLowerCase()}_gambar`;
                    const currentImg = soalForm[imgField];
                    const currentText = soalForm[`opsi_${opsiKey.toLowerCase()}`];

                    return (
                      <div key={opsiKey} className="bg-white p-3 rounded-xl border border-gray-200 space-y-2">
                        <div className="flex items-center gap-2.5">
                          {/* Checklist / Radio Kunci Jawaban */}
                          <label className="flex items-center gap-1 cursor-pointer bg-slate-50 px-2.5 py-1.5 rounded-lg border border-gray-200 hover:border-emerald-500">
                            <input
                              type="radio"
                              name="kunci_jawaban_pg"
                              value={opsiKey}
                              checked={soalForm.kunci_jawaban === opsiKey}
                              onChange={(e) => setSoalForm({ ...soalForm, kunci_jawaban: e.target.value })}
                              className="text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                            />
                            <span className="text-xs font-black text-gray-800">{opsiKey}</span>
                          </label>

                          {/* Input Text Pilihan */}
                          <input
                            type="text"
                            placeholder={
                              isMatematikaMapel
                                ? `Teks pilihan jawaban ${opsiKey} (cth: $x = 5$ atau $\\frac{1}{2}$)`
                                : `Teks pilihan jawaban ${opsiKey}`
                            }
                            value={currentText}
                            onFocus={() => setActiveMathTarget(`opsi_${opsiKey.toLowerCase()}`)}
                            onChange={(e) =>
                              setSoalForm({ ...soalForm, [`opsi_${opsiKey.toLowerCase()}`]: e.target.value })
                            }
                            className="flex-1 text-xs border rounded-xl p-2.5 bg-white outline-none focus:ring-2 focus:ring-primary"
                          />

                          {/* Tombol Unggah Gambar Opsi */}
                          <label
                            className={`p-2 rounded-xl border cursor-pointer transition flex items-center justify-center ${
                              currentImg
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-600'
                            }`}
                            title={`Unggah & Crop Gambar Opsi ${opsiKey}`}
                          >
                            <Crop size={15} />
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleFileSelectForCrop(e, imgField)}
                              className="hidden"
                            />
                          </label>

                          {/* Tombol Generate Gambar AI untuk Opsi */}
                          <button
                            type="button"
                            disabled={uploadingImage}
                            onClick={async () => {
                              if (!currentText?.trim() && !soalForm.pertanyaan?.trim()) {
                                Swal.fire(
                                  'Teks Opsi Kosong',
                                  `Ketik teks pilihan ${opsiKey} atau pertanyaan soal terlebih dahulu agar AI dapat membuat gambar yang sesuai.`,
                                  'info'
                                );
                                return;
                              }
                              const mObj =
                                selectedBank?.data_mapel ||
                                mapelList.find((m) => String(m.id) === String(selectedBank?.mapel_id || queryMapelId));
                              const promptSource = `${mObj?.nama_mapel || ''} - Ilustrasi khusus untuk pilihan jawaban ${opsiKey}: "${currentText || ''}". Konteks pertanyaan: "${soalForm.pertanyaan || ''}"`;
                              setUploadingImage(true);
                              try {
                                const aiUrl = await generateAiDiagramImage(promptSource);
                                setSoalForm((prev) => ({ ...prev, [imgField]: aiUrl }));
                              } catch (err) {
                                Swal.fire('Gagal Membuat Gambar AI', err.message || 'Terjadi kesalahan.', 'error');
                              } finally {
                                setUploadingImage(false);
                              }
                            }}
                            className="p-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white transition flex items-center justify-center shadow-xs disabled:opacity-50"
                            title={`Generate Gambar AI untuk Opsi ${opsiKey}`}
                          >
                            {uploadingImage ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                          </button>
                        </div>

                        {/* Live Preview Rumus Opsi jika ada teks (Khusus Matematika) */}
                        {isMatematikaMapel && currentText && (
                          <div className="mt-1 pl-11 text-xs text-indigo-800 bg-indigo-50/80 py-1 px-3 rounded-lg border border-indigo-200/80 inline-flex items-center gap-2 font-medium">
                            <span className="text-[10px] text-indigo-600 font-bold bg-white px-1.5 py-0.5 rounded border border-indigo-200">
                              Preview {opsiKey}:
                            </span>
                            <CbtMathRenderer text={currentText} inline />
                          </div>
                        )}

                        {/* Preview Gambar Opsi Jika Ada (Lebar Penuh + Klik untuk Zoom) */}
                        {currentImg && (
                          <div className="space-y-1.5 pt-1">
                            <CbtZoomableImage
                              src={currentImg}
                              alt={`Preview Opsi ${opsiKey}`}
                              caption={`Pratinjau Gambar Opsi ${opsiKey}`}
                              maxHeightClass="max-h-[40dvh]"
                              compact
                            />
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => setSoalForm(prev => ({ ...prev, [imgField]: '' }))}
                                className="text-[11px] text-red-600 hover:text-red-700 font-semibold flex items-center gap-1"
                              >
                                <X size={13} /> Hapus gambar opsi {opsiKey}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* FITUR JAWABAN SINGKAT */}
              {soalForm.jenis_soal === 'isian' && (() => {
                const isianCheck = validateGuruSoalByWordPolicy('isian', soalForm.kunci_jawaban, '', soalPolicy);
                const alts = splitIsianAlternatives(soalForm.kunci_jawaban);
                const maxAltWords = alts.reduce((m, a) => Math.max(m, countPlainWords(a)), 0);
                const isOver = Boolean(soalForm.kunci_jawaban.trim() && !isianCheck.valid);
                return (
                  <div className={`p-4 rounded-xl border space-y-2 ${isOver ? 'bg-red-50/70 border-red-300' : 'bg-amber-50/60 border-amber-200'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-amber-900">
                        Kunci Jawaban Singkat (1 Input Teks) *
                      </label>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                          isOver
                            ? 'bg-red-100 text-red-700 border-red-300'
                            : 'bg-white text-amber-800 border-amber-300'
                        }`}
                      >
                        {maxAltWords} / maks. {soalPolicy.maxIsianWords} kata per alternatif
                      </span>
                    </div>
                    <input
                      type="text"
                      placeholder={isMatematikaMapel ? 'Contoh: 25 cm atau $x = 4$' : 'Ketik kunci jawaban singkat (pisahkan alternatif dengan koma)...'}
                      value={soalForm.kunci_jawaban}
                      onFocus={() => setActiveMathTarget('kunci_jawaban')}
                      onChange={(e) => setSoalForm({ ...soalForm, kunci_jawaban: e.target.value })}
                      className={`w-full text-xs border rounded-xl p-2.5 bg-white outline-none focus:ring-2 font-bold ${
                        isOver ? 'border-red-400 focus:ring-red-500' : 'border-amber-300 focus:ring-amber-500'
                      }`}
                      required
                    />
                    {isMatematikaMapel && soalForm.kunci_jawaban && (
                      <div className="mt-1 text-xs text-amber-900 bg-amber-100/70 py-1 px-3 rounded-lg border border-amber-300 inline-flex items-center gap-2 font-bold">
                        <span className="text-[10px] text-amber-600">Preview:</span>
                        <CbtMathRenderer text={soalForm.kunci_jawaban} inline />
                      </div>
                    )}
                    <p className={`text-[11px] ${isOver ? 'text-red-700 font-bold' : 'text-amber-700'}`}>
                      {isOver
                        ? isianCheck.message
                        : `Batas maksimal ${soalPolicy.maxIsianWords} kata per jawaban/alternatif (pisahkan variasi kunci dengan koma ","). Jika butuh ${soalPolicy.minEsaiWords} kata atau lebih, gunakan kategori Esai / Uraian.`}
                    </p>
                    {isOver && soalPolicy.allowEsai && (
                      <button
                        type="button"
                        onClick={() => {
                          const remainingOthers = soalList.filter((item) => String(item.id) !== String(soalForm.id));
                          setSoalForm((prev) => ({
                            ...prev,
                            jenis_soal: 'esai',
                            nomor_urut: getNextNomorUrutForJenis(remainingOthers, 'esai'),
                            rubrik_esai: String(prev.kunci_jawaban || '').trim(),
                            kunci_jawaban: '',
                          }));
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-extrabold shadow-xs transition cursor-pointer"
                      >
                        <RefreshCw size={12} />
                        <span>Pindahkan Teks Ini ke Esai / Uraian</span>
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* FITUR ESSAY (AI RUBRIK) */}
              {soalForm.jenis_soal === 'esai' && (() => {
                const reqEsaiWords = soalPolicy.effectiveMinEsaiWords;
                const esaiWords = countPlainWords(soalForm.rubrik_esai);
                const isEnough = esaiWords >= reqEsaiWords;
                const canSwitchToIsian =
                  !isEnough &&
                  soalPolicy.allowIsian &&
                  Boolean(String(soalForm.rubrik_esai || '').trim()) &&
                  validateGuruSoalByWordPolicy('isian', soalForm.rubrik_esai, '', soalPolicy).valid;
                return (
                  <div className={`p-4 rounded-xl border space-y-2 ${!isEnough && soalForm.rubrik_esai.trim() ? 'bg-amber-50/70 border-amber-300' : 'bg-purple-50/60 border-purple-200'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-purple-900">
                        Rubrik Penilaian &amp; Pedoman Jawaban Esai *
                      </label>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                          isEnough
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-amber-100 text-amber-800 border-amber-300'
                        }`}
                      >
                        {esaiWords} / min. {reqEsaiWords} kata
                      </span>
                    </div>
                    <textarea
                      rows={4}
                      placeholder={
                        soalPolicy.isEsaiMinRelaxed
                          ? 'Tuliskan kunci jawaban / pedoman penilaian esai (minimal 1 kata karena Jawaban Singkat nonaktif)...'
                          : `Tuliskan uraian pedoman jawaban minimal ${reqEsaiWords} kata (konsep kunci, langkah penyelesaian, dan indikator penilaian esai)...`
                      }
                      value={soalForm.rubrik_esai}
                      onFocus={() => setActiveMathTarget('rubrik_esai')}
                      onChange={(e) => setSoalForm({ ...soalForm, rubrik_esai: e.target.value })}
                      className="w-full text-xs border border-purple-300 rounded-xl p-3 bg-white outline-none focus:ring-2 focus:ring-purple-500"
                      required
                    />
                    {isMatematikaMapel && soalForm.rubrik_esai && (
                      <div className="p-2.5 bg-white rounded-lg border border-purple-200 text-xs text-purple-900">
                        <span className="text-[10px] font-bold text-purple-600 block mb-1">Preview Rubrik:</span>
                        <CbtMathRenderer text={soalForm.rubrik_esai} />
                      </div>
                    )}
                    <p className={`text-[11px] ${isEnough ? 'text-purple-700' : 'text-amber-800 font-semibold'}`}>
                      {soalPolicy.isEsaiMinRelaxed
                        ? 'Keringanan otomatis aktif karena Jawaban Singkat sedang dinonaktifkan (minimal 1 kata diterima untuk Esai).'
                        : isEnough
                        ? 'Memenuhi batas minimal kata Esai. Model AI akan mencocokkan semantik jawaban esai siswa dengan rubrik ini.'
                        : `Wajib minimal ${reqEsaiWords} kata agar soal Esai benar-benar berupa uraian (bukan Jawaban Singkat maks. ${soalPolicy.maxIsianWords} kata).`}
                    </p>
                    {canSwitchToIsian && (
                      <button
                        type="button"
                        onClick={() => {
                          const remainingOthers = soalList.filter((item) => String(item.id) !== String(soalForm.id));
                          setSoalForm((prev) => ({
                            ...prev,
                            jenis_soal: 'isian',
                            nomor_urut: getNextNomorUrutForJenis(remainingOthers, 'isian'),
                            kunci_jawaban: String(prev.rubrik_esai || '').trim(),
                            rubrik_esai: '',
                          }));
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold shadow-xs transition cursor-pointer"
                      >
                        <RefreshCw size={12} />
                        <span>Pindahkan Teks Ini ke Jawaban Singkat</span>
                      </button>
                    )}
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={handleCloseSoalModal}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={uploadingImage}
                  className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md disabled:opacity-50 flex items-center gap-1.5"
                >
                  {uploadingImage && <Loader2 size={13} className="animate-spin" />}
                  <span>Simpan Butir Soal</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Crop & Penyesuaian Gambar Soal / Opsi Jawaban */}
      <CbtImageCropModal
        isOpen={cropModalData.isOpen}
        imageFile={cropModalData.file}
        title={
          cropModalData.field?.startsWith('opsi_')
            ? 'Sesuaikan & Crop Gambar Opsi Jawaban'
            : 'Sesuaikan & Crop Gambar Soal'
        }
        onCropComplete={handleCropCompleteAndUpload}
        onCancel={() => setCropModalData({ isOpen: false, file: null, field: null })}
      />

      {/* ========================================================
          MODAL 2B: GENERATE SOAL MASSAL DENGAN AI (BERBASIS TP)
      ======================================================== */}
      {isModalAiOpen && selectedBank && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl my-8 overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Header Modal AI */}
            <div className="p-5 bg-gradient-to-r from-violet-700 via-indigo-700 to-blue-800 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-white/15 rounded-xl">
                  <Sparkles size={22} className="text-amber-300" />
                </div>
                <div>
                  <h3 className="font-black text-base flex items-center gap-2">
                    <span>Generate Soal Massal dengan AI (Dari Tujuan Pembelajaran)</span>
                  </h3>
                  <p className="text-[11px] text-indigo-100 mt-0.5">
                    Paket: <strong>{selectedBank.judul}</strong> • Kelas {selectedBank.tingkat_kelas} • Maksimal {MAX_BULK_QUESTIONS} Butir Soal Sekali Generate
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={generatingAi}
                onClick={() => setIsModalAiOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/20 text-white disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleGenerateAndSaveAiSoal} className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              {/* BAGIAN 1: DAFTAR TUJUAN PEMBELAJARAN (TP) OTOMATIS */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Target size={16} className="text-indigo-600" />
                    <span className="text-xs font-black text-gray-800 uppercase tracking-wide">
                      1. Pilih Tujuan Pembelajaran (TP) yang Akan Diujikan
                    </span>
                    <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded-full text-[11px] font-extrabold">
                      { filteredTpForModal.filter((t) => selectedTpIds.includes(t.id)).length } / {filteredTpForModal.length} TP Terpilih
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      value={tpFilterSemester}
                      onChange={(e) => setTpFilterSemester(e.target.value)}
                      className="text-[11px] font-bold border border-gray-300 rounded-lg px-2 py-1 bg-white text-gray-700 outline-none"
                    >
                      <option value="Semua">Semua Semester</option>
                      <option value="Ganjil">Semester Ganjil</option>
                      <option value="Genap">Semester Genap</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => setSelectedTpIds(filteredTpForModal.map((t) => t.id))}
                      className="px-2.5 py-1 text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg border border-indigo-200 transition"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTpIds([])}
                      className="px-2.5 py-1 text-[11px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg transition"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {/* List TP */}
                {loadingTp ? (
                  <div className="py-8 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
                    <Loader2 size={16} className="animate-spin text-indigo-600" />
                    <span>Mengambil data Tujuan Pembelajaran dari kurikulum...</span>
                  </div>
                ) : filteredTpForModal.length === 0 ? (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-center space-y-2">
                    <p className="text-xs font-bold text-amber-900">
                      Belum ada Tujuan Pembelajaran (TP) yang tersimpan untuk Mapel ini
                      {selectedBank?.tingkat_kelas && String(selectedBank.tingkat_kelas) !== 'Semua'
                        ? ` pada Kelas ${selectedBank.tingkat_kelas}`
                        : ''}
                      .
                    </p>
                    <p className="text-[11px] text-amber-700">
                      {getSapaanPegawai()} dapat langsung mengetik TP baru pada kolom tambah cepat di bawah ini, atau mengelolanya di menu{' '}
                      <button
                        type="button"
                        onClick={() => navigate('/tujuan-pembelajaran')}
                        className="underline font-bold text-indigo-700 hover:text-indigo-900"
                      >
                        Tujuan Pembelajaran
                      </button>.
                    </p>
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {filteredTpForModal.map((tp, idx) => {
                      const isChecked = selectedTpIds.includes(tp.id);
                      return (
                        <label
                          key={tp.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition text-xs ${
                            isChecked
                              ? 'bg-indigo-50/80 border-indigo-300 text-indigo-950 font-semibold shadow-2xs'
                              : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              setSelectedTpIds((prev) =>
                                prev.includes(tp.id)
                                  ? prev.filter((id) => id !== tp.id)
                                  : [...prev, tp.id]
                              );
                            }}
                            className="mt-0.5 h-4 w-4 text-indigo-600 rounded focus:ring-indigo-500"
                          />
                          <div className="flex-1 leading-relaxed">
                            <span className="font-bold text-indigo-700 mr-1.5">TP {idx + 1}:</span>
                            <span>{tp.tujuan_pembelajaran}</span>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-500 whitespace-nowrap">
                            Kls {tp.id_kelas} • {tp.semester}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {/* Input Tambah TP Cepat (Langsung Tersimpan ke Tabel tujuan_pembelajaran) */}
                <div className="pt-2 border-t border-slate-200/80 flex items-center gap-2">
                  <input
                    type="text"
                    value={quickTpText}
                    onChange={(e) => setQuickTpText(e.target.value)}
                    placeholder="Tambah Tujuan Pembelajaran (TP) baru secara cepat di sini..."
                    className="flex-1 text-xs border border-gray-300 rounded-xl p-2.5 bg-white outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    disabled={savingQuickTp || !quickTpText.trim()}
                    onClick={handleAddQuickTp}
                    className="px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition flex items-center gap-1 whitespace-nowrap"
                  >
                    {savingQuickTp ? <Loader2 size={13} className="animate-spin" /> : <Plus size={14} />}
                    <span>Simpan TP</span>
                  </button>
                </div>
              </div>

              {/* BAGIAN 2: KOMPOSISI JUMLAH SOAL MASSAL */}
              <div className="bg-indigo-50/40 p-4 rounded-2xl border border-indigo-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-indigo-950 uppercase tracking-wide">
                    2. Atur Komposisi Jumlah Soal Massal
                  </span>
                  {(() => {
                    const totalReq =
                      (soalPolicy.allowPg ? parseInt(aiGenConfig.jumlah_pg, 10) || 0 : 0) +
                      (soalPolicy.allowIsian ? parseInt(aiGenConfig.jumlah_isian, 10) || 0 : 0) +
                      (soalPolicy.allowEsai ? parseInt(aiGenConfig.jumlah_esai, 10) || 0 : 0);
                    const isOver = totalReq > MAX_BULK_QUESTIONS;
                    return (
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-black border ${
                          isOver
                            ? 'bg-red-100 text-red-700 border-red-300'
                            : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        }`}
                      >
                        Total: {totalReq} / {MAX_BULK_QUESTIONS} Butir Soal
                      </span>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className={`p-3 rounded-xl border space-y-1 ${soalPolicy.allowPg ? 'bg-white border-blue-200' : 'bg-gray-100/80 border-gray-200 opacity-65'}`}>
                    <label className="block text-[11px] font-extrabold text-blue-800">
                      Jumlah Pilihan Ganda (PG)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      disabled={!soalPolicy.allowPg}
                      value={soalPolicy.allowPg ? aiGenConfig.jumlah_pg : 0}
                      onChange={(e) => setAiGenConfig({ ...aiGenConfig, jumlah_pg: e.target.value })}
                      className="w-full text-sm font-black text-gray-900 border border-gray-200 rounded-lg p-2 outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
                    />
                    <p className="text-[10px] text-gray-500">
                      {soalPolicy.allowPg ? 'Opsi A, B, C, D + Kunci Benar' : 'Dinonaktifkan di Pengaturan Ujian'}
                    </p>
                  </div>

                  <div className={`p-3 rounded-xl border space-y-1 ${soalPolicy.allowIsian ? 'bg-white border-amber-200' : 'bg-gray-100/80 border-gray-200 opacity-65'}`}>
                    <label className="block text-[11px] font-extrabold text-amber-800">
                      Jumlah Jawaban Singkat
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      disabled={!soalPolicy.allowIsian}
                      value={soalPolicy.allowIsian ? aiGenConfig.jumlah_isian : 0}
                      onChange={(e) => setAiGenConfig({ ...aiGenConfig, jumlah_isian: e.target.value })}
                      className="w-full text-sm font-black text-gray-900 border border-gray-200 rounded-lg p-2 outline-none focus:ring-2 focus:ring-amber-500 disabled:bg-gray-100"
                    />
                    <p className="text-[10px] text-gray-500">
                      {soalPolicy.allowIsian
                        ? `Kunci singkat maks. ${soalPolicy.maxIsianWords} kata`
                        : 'Dinonaktifkan di Pengaturan Ujian'}
                    </p>
                  </div>

                  <div className={`p-3 rounded-xl border space-y-1 ${soalPolicy.allowEsai ? 'bg-white border-purple-200' : 'bg-gray-100/80 border-gray-200 opacity-65'}`}>
                    <label className="block text-[11px] font-extrabold text-purple-800">
                      Jumlah Esai / Uraian
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      disabled={!soalPolicy.allowEsai}
                      value={soalPolicy.allowEsai ? aiGenConfig.jumlah_esai : 0}
                      onChange={(e) => setAiGenConfig({ ...aiGenConfig, jumlah_esai: e.target.value })}
                      className="w-full text-sm font-black text-gray-900 border border-gray-200 rounded-lg p-2 outline-none focus:ring-2 focus:ring-purple-500 disabled:bg-gray-100"
                    />
                    <p className="text-[10px] text-gray-500">
                      {soalPolicy.allowEsai
                        ? soalPolicy.isEsaiMinRelaxed
                          ? 'Rubrik uraian min. 1 kata (keringanan otomatis)'
                          : `Rubrik uraian min. ${soalPolicy.effectiveMinEsaiWords} kata`
                        : 'Dinonaktifkan di Pengaturan Ujian'}
                    </p>
                  </div>
                </div>

                {/* Preset Cepat Komposisi Soal */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] font-bold text-gray-500 mr-1">Preset Cepat:</span>
                  {[
                    { label: 'Paket 20 Soal (15 PG + 5 Esai)', pg: 15, isian: 0, esai: 5 },
                    { label: 'Paket 30 Soal (20 PG + 5 Isian + 5 Esai)', pg: 20, isian: 5, esai: 5 },
                    { label: 'Paket 40 Soal (30 PG + 5 Isian + 5 Esai)', pg: 30, isian: 5, esai: 5 },
                    { label: 'Paket Maks 50 Soal (40 PG + 5 Isian + 5 Esai)', pg: 40, isian: 5, esai: 5 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setAiGenConfig((prev) => ({
                          ...prev,
                          jumlah_pg: soalPolicy.allowPg ? preset.pg : 0,
                          jumlah_isian: soalPolicy.allowIsian ? preset.isian : 0,
                          jumlah_esai: soalPolicy.allowEsai ? preset.esai : 0,
                        }))
                      }
                      className="px-2.5 py-1 text-[10px] font-bold bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg transition"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* BAGIAN 3: LEVEL KOGNITIF, GAMBAR ILUSTRASI OTOMATIS & INSTRUKSI KHUSUS */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Tingkat Kesulitan Soal
                  </label>
                  <select
                    value={aiGenConfig.cognitive_level}
                    onChange={(e) => setAiGenConfig({ ...aiGenConfig, cognitive_level: e.target.value })}
                    className="w-full text-xs border border-gray-300 rounded-xl p-2.5 bg-white font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="Campuran Proporsional (Mudah, Menengah, Susah)">
                      Campuran Proporsional (Mudah, Menengah, Susah)
                    </option>
                    <option value="Mudah - Pemahaman & Ingatan Dasar">
                      Mudah - Pemahaman &amp; Ingatan Dasar
                    </option>
                    <option value="Menengah - Penerapan & Aplikasi Konsep">
                      Menengah - Penerapan &amp; Aplikasi Konsep
                    </option>
                    <option value="Susah - Penalaran & Analisis Kritis">
                      Susah - Penalaran &amp; Analisis Kritis
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Mode Gambar Ilustrasi AI
                  </label>
                  <select
                    value={aiGenConfig.image_mode || 'auto'}
                    onChange={(e) => setAiGenConfig({ ...aiGenConfig, image_mode: e.target.value })}
                    className="w-full text-xs border border-indigo-300 rounded-xl p-2.5 bg-indigo-50/50 text-indigo-950 font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="auto">
                      ✨ Otomatis Sesuai Kebutuhan Soal (Rekomendasi)
                    </option>
                    <option value="none">
                      📝 Tanpa Gambar (Hanya Teks Soal)
                    </option>
                    <option value="all">
                      🖼️ Sertakan Gambar di Semua Butir Soal
                    </option>
                  </select>
                  <p className="text-[10px] text-gray-500 mt-1">
                    Mode Otomatis hanya menambahkan gambar pada butir soal yang membutuhkan ilustrasi/diagram.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Catatan / Konteks Soal Tambahan (Opsional)
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: Gunakan studi kasus kehidupan sehari-hari..."
                    value={aiGenConfig.custom_instruction}
                    onChange={(e) =>
                      setAiGenConfig({ ...aiGenConfig, custom_instruction: e.target.value })
                    }
                    className="w-full text-xs border border-gray-300 rounded-xl p-2.5 bg-white outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Status Engine AI Sekolah (Dikelola Terpusat oleh Operator di Identitas Lembaga) */}
              <div className={`border rounded-xl p-3 ${geminiApiKeyInput?.trim() ? 'border-emerald-200 bg-emerald-50/40' : 'border-amber-200 bg-amber-50/60'}`}>
                {geminiApiKeyInput?.trim() ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-emerald-700 flex items-center gap-1.5">
                      <CheckCircle2 size={14} />
                      <span>Google Gemini AI Sekolah Aktif (Terpusat)</span>
                    </span>
                    <span className="text-[10px] text-emerald-700/80 font-medium">Siap digunakan</span>
                  </div>
                ) : (
                  <span className="text-[11px] font-bold text-amber-800 flex items-center gap-1.5">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>Google Gemini API Key sekolah belum diatur oleh Operator Sekolah di menu Identitas Lembaga.</span>
                  </span>
                )}
              </div>

              {/* Tombol Aksi */}
              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  disabled={generatingAi}
                  onClick={() => setIsModalAiOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={generatingAi}
                  className="px-5 py-2.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-md disabled:opacity-50 flex items-center gap-2"
                >
                  {generatingAi ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Sedang Men-generate Soal...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={15} />
                      <span>Generate &amp; Simpan ke Paket Soal</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Floating Loading Indicator di Tengah Layar Saat AI Sedang Men-generate Soal */}
            {generatingAi && (
              <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs z-[70] flex items-center justify-center p-4">
                <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-violet-950 text-white w-full max-w-md rounded-2xl p-6 shadow-2xl border border-indigo-400/30 space-y-4 animate-in zoom-in-95 duration-200">
                  <div className="flex items-center gap-3.5">
                    <div className="p-3 bg-indigo-500/20 border border-indigo-400/30 rounded-2xl relative flex items-center justify-center">
                      <Loader2 size={26} className="animate-spin text-amber-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-black text-sm text-white flex items-center gap-1.5">
                          <Sparkles size={15} className="text-amber-300" />
                          <span>AI Sedang Menyusun Soal...</span>
                        </h4>
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-black">
                          {aiProgress.total > 0
                            ? `${Math.max(5, Math.round((aiProgress.completed / aiProgress.total) * 100))}%`
                            : '15%'}
                        </span>
                      </div>
                      <p className="text-xs text-indigo-200 mt-1 leading-snug">
                        {aiProgress.stageText || 'Menyusun butir soal & ilustrasi dari Tujuan Pembelajaran...'}
                      </p>
                    </div>
                  </div>

                  {/* Bar Progress Mengambang */}
                  <div className="space-y-1.5">
                    <div className="w-full h-3 bg-indigo-950/90 rounded-full overflow-hidden border border-indigo-800/80 p-0.5">
                      <div
                        className="h-full bg-gradient-to-r from-amber-400 via-emerald-400 to-cyan-400 rounded-full transition-all duration-300"
                        style={{
                          width: `${
                            aiProgress.total > 0
                              ? Math.max(10, Math.round((aiProgress.completed / aiProgress.total) * 100))
                              : 18
                          }%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-indigo-300 font-semibold">
                      <span>
                        {aiProgress.totalBatches > 0
                          ? `Gelombang ${aiProgress.batchIndex}/${aiProgress.totalBatches}`
                          : 'Memproses Tujuan Pembelajaran'}
                      </span>
                      <span>
                        {aiProgress.total > 0
                          ? `${aiProgress.completed} dari ${aiProgress.total} butir soal`
                          : 'Mohon tunggu sebentar...'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL 3: BUAT / EDIT PAKET SOAL
      ======================================================== */}
      {isModalBankOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl p-6 animate-in zoom-in-95">
            <h3 className="text-base font-bold text-primary mb-4 flex items-center gap-2">
              <BookOpen size={18} />
              <span>{bankForm.id ? 'Edit Paket Soal' : 'Buat Paket Soal Baru'}</span>
            </h3>

            <form onSubmit={handleSaveBank} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Jenis Ujian *</label>
                  <select
                    value={normalizeJenisUjian(bankForm.jenis_ujian || 'PSTS')}
                    onChange={(e) => {
                      const val = normalizeJenisUjian(e.target.value);
                      setBankForm((prev) => ({
                        ...prev,
                        jenis_ujian: val,
                        judul: buildAutoPaketJudul({
                          jenisUjian: val,
                          tingkatKelas: prev.tingkat_kelas,
                          mapelId: prev.mapel_id,
                        }),
                        kode_bank: prev.id
                          ? prev.kode_bank
                          : buildAutoPaketKode({
                              jenisUjian: val,
                              tingkatKelas: prev.tingkat_kelas,
                              mapelId: prev.mapel_id,
                            }),
                      }));
                    }}
                    className="w-full text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl p-2.5 font-bold text-primary outline-none focus:ring-2 focus:ring-primary transition"
                    required
                  >
                    {JENIS_UJIAN_OPTIONS.map((ju) => (
                      <option key={ju} value={ju}>
                        {ju}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Tingkat Kelas *</label>
                  <select
                    value={bankForm.tingkat_kelas}
                    onChange={(e) => handleTingkatKelasChange(e.target.value)}
                    className="w-full text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl p-2.5 font-semibold outline-none focus:ring-2 focus:ring-primary transition"
                  >
                    {availableTingkatOptions.map((tk) => (
                      <option key={tk} value={tk}>
                        Kelas {tk}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Mata Pelajaran *</label>
                <select
                  value={bankForm.mapel_id}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBankForm((prev) => ({
                      ...prev,
                      mapel_id: val,
                      judul: buildAutoPaketJudul({
                        jenisUjian: prev.jenis_ujian,
                        tingkatKelas: prev.tingkat_kelas,
                        mapelId: val,
                      }),
                      kode_bank: prev.id
                        ? prev.kode_bank
                        : buildAutoPaketKode({
                            jenisUjian: prev.jenis_ujian,
                            tingkatKelas: prev.tingkat_kelas,
                            mapelId: val,
                          }),
                    }));
                  }}
                  className="w-full text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary transition"
                  required
                >
                  <option value="">-- Pilih Mapel --</option>
                  {availableMapelOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nama_mapel}
                    </option>
                  ))}
                </select>
                {taughtTingkatList.length > 0 && (
                  <p className="text-[11px] text-gray-400 mt-1">
                    * Menampilkan mata pelajaran yang {getSapaanPegawai()} ampu di Kelas {bankForm.tingkat_kelas}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-blue-50/80 border border-blue-100 text-[11px] text-primary">
                <Sparkles size={14} className="shrink-0 text-primary" />
                <span>
                  Periode berjalan (otomatis):{' '}
                  <strong>
                    Semester {runningPeriod.semester} • Tahun Pelajaran {runningPeriod.tahunPelajaran}
                  </strong>
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-bold text-gray-700">
                    Judul Paket Soal *
                    <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-md bg-blue-50 text-primary text-[10px] font-semibold">
                      Otomatis
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setBankForm((prev) => ({
                        ...prev,
                        judul: buildAutoPaketJudul({
                          jenisUjian: prev.jenis_ujian,
                          tingkatKelas: prev.tingkat_kelas,
                          mapelId: prev.mapel_id,
                        }),
                      }))
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    title="Sesuaikan ulang judul berdasarkan menu yang dipilih & periode berjalan"
                  >
                    <RefreshCw size={11} />
                    <span>Sinkronkan</span>
                  </button>
                </div>
                <input
                  type="text"
                  placeholder={`Contoh: PSTS - Matematika - Kelas 7 (Semester ${runningPeriod.semester} TP ${runningPeriod.tahunPelajaran})`}
                  value={bankForm.judul}
                  onChange={(e) => setBankForm({ ...bankForm, judul: e.target.value })}
                  className="w-full text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl p-2.5 font-semibold outline-none focus:ring-2 focus:ring-primary transition"
                  required
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Judul otomatis mengikuti Jenis Ujian, Kelas, Mata Pelajaran, serta Semester &amp; Tahun Pelajaran berjalan.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Kode Paket Soal *</label>
                <input
                  type="text"
                  value={bankForm.kode_bank}
                  onChange={(e) => setBankForm({ ...bankForm, kode_bank: e.target.value })}
                  className="w-full text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl p-2.5 uppercase font-bold outline-none focus:ring-2 focus:ring-primary transition"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Deskripsi / Petunjuk</label>
                <textarea
                  rows={2}
                  value={bankForm.deskripsi}
                  onChange={(e) => setBankForm({ ...bankForm, deskripsi: e.target.value })}
                  className="w-full text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary transition"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsModalBankOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-sm transition"
                >
                  Simpan Paket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Kisi-Kisi Ujian Siswa */}
      <CbtKisiKisiModal
        isOpen={isKisiKisiModalOpen}
        onClose={() => setIsKisiKisiModalOpen(false)}
        bank={selectedBank}
        initialSoalList={soalList}
        canEdit={true}
        onSaved={(updatedBank) => {
          setSelectedBank((prev) => (prev ? { ...prev, ...updatedBank } : prev));
          setBankList((prev) =>
            prev.map((b) => (Number(b.id) === Number(updatedBank.id) ? { ...b, ...updatedBank } : b))
          );
        }}
      />

      {/* Modal Cetak Butir Soal & Kunci Jawaban Terpisah */}
      <CbtButirSoalPrintModal
        isOpen={isPrintButirOpen}
        bank={selectedBank}
        mapelName={selectedBank?.data_mapel?.nama_mapel || activeMapel?.nama_mapel || '-'}
        soalList={soalList}
        mode={printButirMode}
        onChangeMode={setPrintButirMode}
        onPrint={() => window.print()}
        onClose={() => setIsPrintButirOpen(false)}
      />

      {/* Tombol Mengambang (FAB) Tambah Butir Soal — Selaras Konsep Mobile-App */}
      {selectedBank && (
        <button
          type="button"
          onClick={handleOpenTambahSoalModal}
          className="fixed bottom-6 right-6 z-40 flex items-center gap-2 px-5 py-3.5 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-full shadow-xl hover:shadow-2xl transition transform hover:-translate-y-0.5 print:hidden"
          title="Tambah Butir Soal Baru"
        >
          <Plus size={18} />
          <span>Tambah Butir Soal</span>
        </button>
      )}
    </div>

    {/* Container Cetak A4 Khusus Butir Soal (`@media print`) */}
    {selectedBank && (
      <div className="hidden print:block">
        <CbtButirSoalPrintSheet
          bank={selectedBank}
          mapelName={selectedBank?.data_mapel?.nama_mapel || activeMapel?.nama_mapel || '-'}
          soalList={soalList}
          mode={printButirMode}
        />
      </div>
    )}
    </>
  );
}
