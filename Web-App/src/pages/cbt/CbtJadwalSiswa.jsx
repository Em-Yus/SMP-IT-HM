import React, { useState, useEffect, useRef, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Clock,
  BookOpen,
  Users,
  UserCheck,
  CheckCircle2,
  PlayCircle,
  Lock,
  FileQuestion,
  Award,
  Building,
  Radio,
  RefreshCw,
  AlertCircle,
  ShieldAlert,
  FileText,
  X,
  Check,
  XCircle,
  HelpCircle,
  Eye,
  ClipboardList,
  Lightbulb,
  ChevronDown,
  Pause,
  Play,
  RotateCcw,
  CalendarClock
} from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import { resolveFreshSiswaSession } from '../../utils/resolveFreshSiswaSession';
import Swal from 'sweetalert2';
import { checkSiswaCbtExamEligibility } from '../../utils/cbtKeuanganHelper';
import { fetchPublishedKisiKisiForSiswa, normalizeDifficultyLevel } from '../../utils/cbtKisiKisiHelper';
import { computeStudentExamRanks, isActiveStudentRow } from '../../utils/cbtRankingHelper';
import {
  DEFAULT_CBT_TIME_SETTINGS,
  mergeExamTimeSettings,
  getExamOperationalDateStr,
  evaluateExamScheduleWindow,
} from '../../utils/cbtExamTimeHelper';
import { DEFAULT_CBT_KKM, fetchMapelKkmMap } from '../../services/cbt/scoringService';
import { autoFinalizeExpiredCbtSessions } from '../../services/cbt/cbtAutoFinalizeService';
import { resolveJadwalRemedialSusulanFlags } from '../../utils/cbtRemedialSusulanHelper';
import CbtZoomableImage from '../../components/cbt/CbtZoomableImage';

const formatDateIndo = (dateStr) => {
  if (!dateStr) return 'Sesuai Jadwal';
  const parts = String(dateStr).split('-');
  const d =
    parts.length === 3
      ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
      : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
};

// Komponen Teks Berjalan Kanan -> Kiri (hanya bergerak jika teks melebihi lebar kontainer, patuh prefers-reduced-motion & dapat dijeda)
function MarqueeText({ text, className = '', align = 'left', as: Component = 'span' }) {
  const containerRef = useRef(null);
  const measureRef = useRef(null);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    const checkOverflow = () => {
      if (!containerRef.current || !measureRef.current) return;
      setIsOverflowing(measureRef.current.scrollWidth > containerRef.current.clientWidth + 2);
    };
    checkOverflow();
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [text]);

  const durationSec = Math.max(8, Math.min(18, String(text || '').length * 0.24));

  return (
    <div className="flex items-center gap-1 min-w-0 w-full">
      <div
        ref={containerRef}
        className={`relative flex-1 min-w-0 overflow-hidden whitespace-nowrap ${
          align === 'center' ? 'text-center' : 'text-left'
        }`}
      >
        <Component
          ref={measureRef}
          className={`inline-block whitespace-nowrap m-0 ${
            isOverflowing ? 'cbt-siswa-marquee-track' : ''
          } ${className}`}
          data-running={isOverflowing && !isPaused ? 'true' : 'false'}
          style={isOverflowing ? { '--marquee-duration': `${durationSec}s` } : undefined}
          title={text}
        >
          {text}
        </Component>
      </div>
      {isOverflowing && (
        <button
          type="button"
          onClick={() => setIsPaused((prev) => !prev)}
          aria-label={isPaused ? `Putar teks berjalan ${text}` : `Jeda teks berjalan ${text}`}
          className="shrink-0 p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          {isPaused ? <Play size={11} aria-hidden="true" /> : <Pause size={11} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}

const DEFAULT_PENGATURAN_UJIAN = {
  ...DEFAULT_CBT_TIME_SETTINGS,
  hentikan_timer: false,
  tampilkan_kamera: true,
  durasi_blokir_menit: 5,
  tampilkan_hasil: false,
  tampilkan_ranking: false,
  tampilkan_kesalahan: false,
  blokir_menengok: true,
  blokir_tekan_tombol: true,
  blokir_keluar_browser: true,
  tampilkan_tombol_selesai_menit: 15,
};

export default function CbtJadwalSiswa() {
  const navigate = useNavigate();
  const stickyHeaderRef = useStickyPageHeader();
  const componentUid = useId();
  const [siswa, setSiswa] = useState(null);
  const [jadwalList, setJadwalList] = useState([]);
  const [sesiMap, setSesiMap] = useState({});
  const [settingsUjian, setSettingsUjian] = useState(DEFAULT_PENGATURAN_UJIAN);
  const [rankingMap, setRankingMap] = useState({});
  const [kkmMap, setKkmMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState('semua');
  const [publishedKisiList, setPublishedKisiList] = useState([]);
  const [selectedKisiPreview, setSelectedKisiPreview] = useState(null);
  const [isStudentActive, setIsStudentActive] = useState(true);
  const [statusKeaktifan, setStatusKeaktifan] = useState('Aktif');
  const [statusCheckError, setStatusCheckError] = useState(null);
  const [financialEligibility, setFinancialEligibility] = useState({ isEligible: true });
  const [expandedPengampuMap, setExpandedPengampuMap] = useState({});
  const [expandedPengawasMap, setExpandedPengawasMap] = useState({});

  const togglePengampuCard = (jadwalId) => {
    const key = String(jadwalId);
    setExpandedPengampuMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const togglePengawasCard = (jadwalId) => {
    const key = String(jadwalId);
    setExpandedPengawasMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // State Review Lembar Koreksi Soal
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [selectedReviewJadwal, setSelectedReviewJadwal] = useState(null);
  const [selectedReviewSesi, setSelectedReviewSesi] = useState(null);
  const [reviewSoalList, setReviewSoalList] = useState([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewTabFilter, setReviewTabFilter] = useState('all');

  const navigateToExam = async (targetJadwalId, requestedMode = '') => {
    const targetJadwal = jadwalList.find((j) => String(j.id) === String(targetJadwalId));
    if (siswa?.id) {
      const freshFin = await checkSiswaCbtExamEligibility(siswa.id, {
        jadwalId: targetJadwalId,
        namaUjian: targetJadwal?.nama_ujian,
        jenisUjian: targetJadwal?.jenis_ujian,
        tanggalUjian: targetJadwal?.tanggal_ujian,
      });
      setFinancialEligibility(freshFin);
      if (!freshFin.isEligible) {
        if (freshFin.reason === 'CHECK_ERROR') {
          Swal.fire({
            icon: 'warning',
            title: 'Gagal Memverifikasi Akses',
            text:
              freshFin.errorMessage ||
              'Tidak dapat memverifikasi status administrasi keuangan. Periksa koneksi internet kamu dan coba lagi.',
            confirmButtonColor: '#2a2c87',
          });
        } else {
          handleShowFinancialBlockModal(freshFin, targetJadwal);
        }
        return;
      }
    }

    const sesi = sesiMap[targetJadwalId];
    const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(targetJadwal);
    const kkmMapel = kkmMap[String(targetJadwal?.mapel_id)] ?? DEFAULT_CBT_KKM;
    const mode = requestedMode || (sesi?.status === 'mengerjakan' ? (sesi?.is_remedial ? 'remedial' : sesi?.is_susulan ? 'susulan' : '') : '');

    if (mode === 'remedial' && sesi?.status === 'selesai') {
      const nilaiSekarang = sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined ? Number(sesi.nilai_akhir) : null;
      if (!bukaRemedial || nilaiSekarang === null || Number.isNaN(nilaiSekarang) || nilaiSekarang >= kkmMapel) {
        Swal.fire({
          icon: 'info',
          title: 'Remedial Tidak Tersedia',
          text: 'Sesi remedial belum dibuka oleh guru atau nilai kamu sudah mencapai KKM.',
          confirmButtonColor: '#2a2c87',
        });
        return;
      }
      const mapelLabel = targetJadwal?.data_mapel?.nama_mapel || targetJadwal?.nama_ujian || 'mata pelajaran ini';
      const showHasil = Boolean(settingsUjian?.tampilkan_hasil);
      const confirmRes = await Swal.fire({
        icon: 'question',
        title: 'Ikuti Ujian Remedial?',
        html: `
          <div class="text-left text-sm space-y-2.5">
            <p class="text-gray-700">Kamu akan mengerjakan ulang <strong>${mapelLabel}</strong> dalam mode <strong>Remedial</strong>.</p>
            ${showHasil ? `<div class="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700 flex justify-between"><span>Nilai Awal Saat Ini:</span><strong class="text-rose-700">${nilaiSekarang.toFixed(1)}</strong></div>` : ''}
            <div class="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 leading-relaxed">
              <strong>Ketentuan Nilai Remedial:</strong><br/>
              • Nilai akhir remedial berada di atas <strong>KKM (${kkmMapel})</strong> dan tidak melebihi nilai terkecil siswa yang lulus ujian reguler di kelasmu.<br/>
              • Nilai akhir tidak akan lebih rendah dari nilai awal kamu (selama minimal 1 soal dikerjakan).<br/>
              • Lembar jawaban sebelumnya akan digantikan oleh pengerjaan remedial ini.
            </div>
          </div>
        `,
        showCancelButton: true,
        confirmButtonText: 'Ya, Mulai Remedial',
        cancelButtonText: 'Batal',
        confirmButtonColor: '#d97706',
        cancelButtonColor: '#64748b',
      });
      if (!confirmRes.isConfirmed) return;
      navigate(`/cbt/ujian/${targetJadwalId}?mode=remedial`);
      return;
    }

    if (mode === 'susulan' && (!sesi || sesi.status === 'belum_mulai')) {
      if (!bukaSusulan) {
        Swal.fire({
          icon: 'info',
          title: 'Susulan Belum Dibuka',
          text: 'Akses ujian susulan untuk jadwal ini belum diaktifkan oleh guru atau panitia.',
          confirmButtonColor: '#2a2c87',
        });
        return;
      }
      navigate(`/cbt/ujian/${targetJadwalId}?mode=susulan`);
      return;
    }

    if (targetJadwal && (!sesi || (sesi.status !== 'mengerjakan' && sesi.status !== 'diblokir' && sesi.status !== 'dijeda'))) {
      const timeEval = evaluateExamScheduleWindow(targetJadwal, settingsUjian);
      if (!timeEval.isOperationalDayMatch) {
        Swal.fire({
          icon: 'warning',
          title: 'Bukan Hari Ujian',
          text: `Ujian ini dijadwalkan pada tanggal ${targetJadwal.tanggal_ujian}. Hari operasional aktif saat ini adalah ${timeEval.operationalTodayStr} (pergantian hari pukul 18.00 WIB).`,
          confirmButtonColor: '#2a2c87',
        });
        return;
      }
      if (timeEval.isBeforeStart) {
        Swal.fire({
          icon: 'info',
          title: 'Ujian Belum Dimulai',
          text: `Ujian ini baru dapat diakses pada tanggal ${targetJadwal.tanggal_ujian} pukul ${timeEval.jamMulaiLabel} WIB.`,
          confirmButtonColor: '#2a2c87',
        });
        return;
      }
      if (timeEval.isAfterEnd) {
        Swal.fire({
          icon: 'error',
          title: 'Waktu Ujian Berakhir',
          text: `Akses masuk ujian ini telah ditutup pada pukul ${timeEval.jamSelesaiLabel} WIB.`,
          confirmButtonColor: '#2a2c87',
        });
        return;
      }
    }
    const modeQuery = mode ? `?mode=${encodeURIComponent(mode)}` : '';
    navigate(`/cbt/ujian/${targetJadwalId}${modeQuery}`);
  };

  useEffect(() => {
    loadSiswaAndJadwal();
  }, []);

  const loadSiswaAndJadwal = async () => {
    try {
      setLoading(true);
      const userStr = localStorage.getItem('user_siswa');
      if (!userStr) {
        navigate('/login-siswa');
        return;
      }

      let parsedSiswa = JSON.parse(userStr);
      setSiswa(parsedSiswa);

      // 1. Resolusi data siswa segar dari Supabase (dengan retry & auto-heal fallback via NISN/NIPD)
      const resolved = await resolveFreshSiswaSession(parsedSiswa);
      if (resolved.status === 'network_error') {
        setStatusCheckError(
          resolved.errorMessage ||
            'Gagal memeriksa status akun karena koneksi internet tidak stabil.'
        );
        setIsStudentActive(true);
        setJadwalList([]);
        setLoading(false);
        return;
      }
      if (resolved.status !== 'active') {
        setStatusCheckError(null);
        setIsStudentActive(false);
        setStatusKeaktifan(resolved.statusKeaktifan || 'Nonaktif');
        setJadwalList([]);
        setLoading(false);
        return;
      }

      parsedSiswa = resolved.siswa;
      const dbSiswa = resolved.dbSiswa;
      setSiswa(parsedSiswa);
      setStatusCheckError(null);
      setIsStudentActive(true);
      setStatusKeaktifan('Aktif');

      // Validasi kelayakan administrasi keuangan (Syarat Mutlak Mengikuti Ujian)
      try {
        const finRes = await checkSiswaCbtExamEligibility(parsedSiswa.id);
        setFinancialEligibility(finRes);
      } catch (errFin) {
        console.warn('Gagal cek kelayakan keuangan CBT:', errFin);
      }

      const kelasSiswa = dbSiswa?.kelas || parsedSiswa.kelas || '';

      // Tentukan kelasId, tingkatSiswa, serta ruang default kelas
      let kelasId = null;
      let tingkatSiswa = null;
      let kelasRuangId = null;
      let kelasRuangNama = null;
      let resolvedKelasNama = kelasSiswa.trim() || null;
      if (kelasSiswa) {
        const { data: kelasData } = await supabase
          .from('data_kelas')
          .select('id, nama_kelas, tingkat, ruang_id, data_ruang(id, nama_ruang)')
          .ilike('nama_kelas', kelasSiswa.trim())
          .maybeSingle();
        if (kelasData) {
          kelasId = kelasData.id;
          if (kelasData.nama_kelas) resolvedKelasNama = kelasData.nama_kelas;
          if (kelasData.tingkat) tingkatSiswa = String(kelasData.tingkat);
          if (kelasData.ruang_id) kelasRuangId = kelasData.ruang_id;
          const kRuangRel = Array.isArray(kelasData.data_ruang) ? kelasData.data_ruang[0] : kelasData.data_ruang;
          if (kRuangRel?.nama_ruang) kelasRuangNama = kRuangRel.nama_ruang;
        }
      }

      if (!tingkatSiswa && kelasSiswa) {
        const upper = kelasSiswa.toUpperCase().trim();
        if (upper.includes('VII') && !upper.includes('VIII')) tingkatSiswa = '7';
        else if (upper.includes('VIII')) tingkatSiswa = '8';
        else if (upper.includes('IX')) tingkatSiswa = '9';
        else {
          const m = upper.match(/\b([789])\b/);
          if (m) tingkatSiswa = m[1];
        }
      }

      // Ambil daftar Kisi-Kisi Ujian yang sudah diterbitkan guru untuk tingkat kelas siswa (tanpa akses cbt_soal)
      fetchPublishedKisiKisiForSiswa(supabase, { tingkatSiswa, kelasId })
        .then((list) => setPublishedKisiList(list || []))
        .catch(() => setPublishedKisiList([]));

      // 2. Cek apakah siswa terdaftar di cbt_peserta_ruang
      const { data: pRuangData } = await supabase
        .from('cbt_peserta_ruang')
        .select('jadwal_id, ruang_id, nomor_meja, data_ruang(id, nama_ruang)')
        .eq('siswa_id', parsedSiswa.id);

      const pRuangMap = new Map();
      let defaultPRuang = null;
      (pRuangData || []).forEach((pr) => {
        pRuangMap.set(Number(pr.jadwal_id), pr);
        if (!defaultPRuang) defaultPRuang = pr;
      });
      const allocatedJadwalIds = Array.from(pRuangMap.keys());

      // 3. Ambil jadwal ujian yang relevan (ikutkan ruang, pengawas utama & pengampu)
      let query = supabase
        .from('cbt_jadwal_ujian')
        .select(`
          id, nama_ujian, jenis_ujian, tanggal_ujian, jam_mulai, jam_selesai, durasi_menit, status, kelas_id,
          mapel_id, data_mapel(nama_mapel),
          ruang_id, data_ruang(id, nama_ruang),
          guru_id, data_guru:data_guru!cbt_jadwal_ujian_guru_id_fkey(nama),
          pengawas_guru_id, pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama),
          bank_soal_id, cbt_bank_soal(id, judul, total_soal, tingkat_kelas, guru_id)
        `)
        .order('tanggal_ujian', { ascending: true })
        .order('jam_mulai', { ascending: true });

      if (allocatedJadwalIds.length > 0) {
        if (kelasId) {
          query = query.or(`id.in.(${allocatedJadwalIds.join(',')}),kelas_id.eq.${kelasId},kelas_id.is.null`);
        } else {
          query = query.or(`id.in.(${allocatedJadwalIds.join(',')}),kelas_id.is.null`);
        }
      } else if (kelasId) {
        query = query.or(`kelas_id.eq.${kelasId},kelas_id.is.null`);
      }

      const { data: jadwalData, error: jadwalErr } = await query;
      if (jadwalErr) throw jadwalErr;

      const allJadwalIds = Array.from(new Set((jadwalData || []).map((j) => j.id).filter(Boolean)));
      const allMapelIds = Array.from(new Set((jadwalData || []).map((j) => j.mapel_id).filter(Boolean)));

      // Selesaikan otomatis sesi milik siswa ini yang sudah melewati batas (18.00 WIB fleksibel / jam_selesai ketat)
      await autoFinalizeExpiredCbtSessions(supabase, { siswaId: parsedSiswa.id });

      // 4. Ambil paralel: bank soal tingkat kelas, pengaturan global, riwayat sesi, pengawas ruangan (cbt_berita_acara), guru pengampu, & KKM mapel
      const [
        { data: availableBanks },
        { data: setRes },
        { data: sesiData },
        baRes,
        jadPelRes,
        pemRes,
        guruAktifRes,
        allKelasRes,
        fetchedKkmMap,
      ] = await Promise.all([
        supabase
          .from('cbt_bank_soal')
          .select('id, judul, total_soal, mapel_id, tingkat_kelas, jenis_ujian, tahun_pelajaran, semester, guru_id, data_guru:data_guru!cbt_bank_soal_guru_id_fkey(nama)')
          .or(`tingkat_kelas.eq.${tingkatSiswa || '0'},tingkat_kelas.eq.Semua`),
        supabase
          .from('cbt_pengaturan_ujian')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('cbt_sesi_siswa')
          .select('*')
          .eq('siswa_id', parsedSiswa.id),
        allJadwalIds.length > 0
          ? supabase
              .from('cbt_berita_acara')
              .select('jadwal_id, ruang_id, pengawas_guru_id, data_guru(id, nama, tanggal_keluar), data_ruang(id, nama_ruang)')
              .in('jadwal_id', allJadwalIds)
          : Promise.resolve({ data: [] }),
        allMapelIds.length > 0
          ? supabase
              .from('jadwal_pelajaran')
              .select('kelas_id, mapel_id, guru_id, is_istirahat, data_kelas(id, nama_kelas), data_guru(id, nama, tanggal_keluar)')
              .in('mapel_id', allMapelIds)
          : Promise.resolve({ data: [] }),
        allMapelIds.length > 0
          ? supabase
              .from('pembelajaran')
              .select('kelas_id, mapel_id, guru_id')
              .in('mapel_id', allMapelIds)
          : Promise.resolve({ data: [] }),
        allMapelIds.length > 0
          ? supabase.from('data_guru').select('id, nama').is('tanggal_keluar', null)
          : Promise.resolve({ data: [] }),
        allMapelIds.length > 0
          ? supabase.from('data_kelas').select('id, nama_kelas')
          : Promise.resolve({ data: [] }),
        fetchMapelKkmMap(supabase, allMapelIds, DEFAULT_CBT_KKM),
      ]);
      setKkmMap(fetchedKkmMap || {});

      const guruAktifById = new Map();
      (guruAktifRes?.data || []).forEach((g) => guruAktifById.set(Number(g.id), g.nama));
      const kelasNamaById = new Map();
      (allKelasRes?.data || []).forEach((k) => kelasNamaById.set(Number(k.id), k.nama_kelas));

      // Pemetaan pengawas ruangan dari cbt_berita_acara (hanya guru aktif)
      const pengawasRuangByJadwal = {};
      (baRes?.data || []).forEach((item) => {
        const guruRel = Array.isArray(item.data_guru) ? item.data_guru[0] : item.data_guru;
        const ruangRel = Array.isArray(item.data_ruang) ? item.data_ruang[0] : item.data_ruang;
        if (guruRel?.tanggal_keluar) return;
        if (item.jadwal_id && item.pengawas_guru_id && guruRel?.nama) {
          const jKey = String(item.jadwal_id);
          if (!pengawasRuangByJadwal[jKey]) pengawasRuangByJadwal[jKey] = [];
          const exists = pengawasRuangByJadwal[jKey].some(
            (x) => Number(x.ruang_id) === Number(item.ruang_id) && Number(x.guru_id) === Number(item.pengawas_guru_id)
          );
          if (!exists) {
            pengawasRuangByJadwal[jKey].push({
              ruang_id: item.ruang_id,
              nama_ruang: ruangRel?.nama_ruang || `Ruang ${item.ruang_id}`,
              guru_id: item.pengawas_guru_id,
              guru_nama: guruRel.nama,
            });
          }
        }
      });
      Object.values(pengawasRuangByJadwal).forEach((list) => {
        list.sort((a, b) => String(a.nama_ruang).localeCompare(String(b.nama_ruang), 'id', { numeric: true }));
      });

      // Helper pemetaan Guru Pengampu per kelas untuk setiap mapel (sinkron dengan CbtJadwalUjian)
      const buildPengampuMap = (rows) => {
        const temp = {};
        (rows || []).forEach((row) => {
          if (row?.is_istirahat === true) return;
          if (!row?.mapel_id || !row?.kelas_id || !row?.guru_id) return;
          const guruRel = Array.isArray(row.data_guru) ? row.data_guru[0] : row.data_guru;
          const kelasRel = Array.isArray(row.data_kelas) ? row.data_kelas[0] : row.data_kelas;
          if (guruRel?.tanggal_keluar) return;
          const namaGuru = guruRel?.nama || guruAktifById.get(Number(row.guru_id));
          const namaKelas = kelasRel?.nama_kelas || kelasNamaById.get(Number(row.kelas_id)) || `Kelas ${row.kelas_id}`;
          if (!namaGuru) return;

          const mKey = String(row.mapel_id);
          const kId = Number(row.kelas_id);
          if (!temp[mKey]) temp[mKey] = new Map();
          if (!temp[mKey].has(kId)) {
            temp[mKey].set(kId, { kelas_id: kId, nama_kelas: namaKelas, guruNames: new Set() });
          }
          temp[mKey].get(kId).guruNames.add(namaGuru);
        });
        const res = {};
        Object.entries(temp).forEach(([mKey, kMap]) => {
          res[mKey] = Array.from(kMap.values())
            .map((it) => ({
              kelas_id: it.kelas_id,
              nama_kelas: it.nama_kelas,
              guru_nama: Array.from(it.guruNames).join(', '),
            }))
            .sort((a, b) => String(a.nama_kelas).localeCompare(String(b.nama_kelas), 'id', { numeric: true }));
        });
        return res;
      };

      const jadPelPengampuMap = buildPengampuMap(jadPelRes?.data || []);
      const pembPengampuMap = buildPengampuMap(pemRes?.data || []);

      const activeSettings = mergeExamTimeSettings(DEFAULT_PENGATURAN_UJIAN, setRes);
      setSettingsUjian(activeSettings);

      const mapping = {};
      sesiData?.forEach(s => {
        mapping[s.jadwal_id] = s;
      });
      setSesiMap(mapping);

      // Hitung peringkat rombel & angkatan (khusus angkatan >1 rombel) jika pengaturan tampilkan_ranking aktif
      const finishedSesiList = (sesiData || []).filter((s) => s.status === 'selesai');
      if (activeSettings.tampilkan_ranking && finishedSesiList.length > 0) {
        try {
          const finishedJadwalIds = Array.from(new Set(finishedSesiList.map((s) => s.jadwal_id)));
          const [{ data: allFinishedSesi }, { data: allKelasRows }] = await Promise.all([
            supabase
              .from('cbt_sesi_siswa')
              .select('id, jadwal_id, siswa_id, nilai_akhir')
              .in('jadwal_id', finishedJadwalIds)
              .eq('status', 'selesai'),
            supabase.from('data_kelas').select('id, nama_kelas, tingkat'),
          ]);

          const participantIds = Array.from(new Set((allFinishedSesi || []).map((s) => s.siswa_id).filter(Boolean)));
          const participantMetaMap = new Map();
          if (participantIds.length > 0) {
            const { data: participantRows } = await supabase
              .from('data_siswa')
              .select('id, kelas, status_keaktifan')
              .in('id', participantIds);
            (participantRows || []).forEach((r) => {
              participantMetaMap.set(String(r.id), {
                kelas: (r.kelas || '').trim(),
                aktif: isActiveStudentRow(r),
              });
            });
          }

          const jadwalById = new Map();
          (jadwalData || []).forEach((j) => jadwalById.set(String(j.id), j));

          const computedRanks = {};
          finishedJadwalIds.forEach((jId) => {
            const mySesi = mapping[jId];
            if (!mySesi) return;
            const rowsForJadwal = (allFinishedSesi || []).filter((r) => String(r.jadwal_id) === String(jId));
            const rankInfo = computeStudentExamRanks({
              mySiswaId: mySesi.siswa_id,
              myScore: Number(mySesi.nilai_akhir ?? 0),
              myKelasNama: resolvedKelasNama || kelasSiswa,
              jadwalKelasId: jadwalById.get(String(jId))?.kelas_id ?? null,
              finishedRows: rowsForJadwal,
              participantMetaMap,
              allKelasRows: allKelasRows || [],
            });
            if (rankInfo) {
              computedRanks[jId] = rankInfo;
            }
          });
          setRankingMap(computedRanks);
        } catch (rankErr) {
          console.warn('Gagal menghitung peringkat siswa:', rankErr);
          setRankingMap({});
        }
      } else {
        setRankingMap({});
      }

      // Gunakan tanggal operasional sekolah (pergantian hari otomatis pada pukul 18.00 WIB)
      const todayStr = getExamOperationalDateStr();
      const normKelasSiswa = (resolvedKelasNama || '').trim().toLowerCase();

      const filtered = (jadwalData || []).filter((j) => {
        const sesi = mapping[j.id];
        const { bukaSusulan } = resolveJadwalRemedialSusulanFlags(j);

        // A. Validasi Kesesuaian Kelas:
        // Jika jadwal memiliki kelas_id tertentu (bukan Semua Kelas / null), pastikan kelas siswa cocok
        if (j.kelas_id && kelasId && Number(j.kelas_id) !== Number(kelasId)) {
          if (!pRuangMap.has(Number(j.id))) return false;
        }

        // B. Riwayat Ujian Selesai / Sedang Dikerjakan (selalu tampil)
        if (sesi?.status === 'selesai' || sesi?.status === 'mengerjakan' || sesi?.status === 'diblokir') {
          return true;
        }

        // B2. Ujian Susulan Aktif untuk siswa yang belum mengerjakan (tampil meskipun bukan tanggal ujian asli)
        if (bukaSusulan && (!sesi || sesi.status === 'belum_mulai')) {
          return true;
        }

        // C. Validasi Tanggal Ujian: Hanya tampil jika tanggal ujian adalah hari ini
        if (j.tanggal_ujian !== todayStr) {
          return false;
        }

        return true;
      }).map((j) => {
        const pr = pRuangMap.get(Number(j.id)) || defaultPRuang;
        const prRuangRel = Array.isArray(pr?.data_ruang) ? pr.data_ruang[0] : pr?.data_ruang;
        const jRuangRel = Array.isArray(j.data_ruang) ? j.data_ruang[0] : j.data_ruang;
        const studentRuangId = pr?.ruang_id || kelasRuangId || j.ruang_id || null;
        const studentRuangNama =
          prRuangRel?.nama_ruang ||
          (pr?.ruang_id ? `Ruang ${pr.ruang_id}` : null) ||
          kelasRuangNama ||
          jRuangRel?.nama_ruang ||
          null;

        // Cari bank soal yang cocok untuk tingkat kelas & jenis ujian siswa
        const jDateParts = String(j.tanggal_ujian || '').split('-');
        const safeCardDate =
          jDateParts.length === 3
            ? new Date(Number(jDateParts[0]), Number(jDateParts[1]) - 1, Number(jDateParts[2]))
            : new Date();
        const cardYear = safeCardDate.getFullYear();
        const cardIsGanjil = safeCardDate.getMonth() >= 6;
        const cardTahun = cardIsGanjil ? `${cardYear}/${cardYear + 1}` : `${cardYear - 1}/${cardYear}`;
        const cardSem = cardIsGanjil ? 'ganjil' : 'genap';

        const gradeBanks = (availableBanks || []).filter(
          (b) =>
            Number(b.mapel_id) === Number(j.mapel_id) &&
            (String(b.tingkat_kelas) === String(tingkatSiswa) || String(b.tingkat_kelas) === 'Semua')
        );
        const exactBank = gradeBanks.find(
          (b) =>
            (!b.jenis_ujian || !j.jenis_ujian || String(b.jenis_ujian).toUpperCase() === String(j.jenis_ujian).toUpperCase()) &&
            (!b.tahun_pelajaran || String(b.tahun_pelajaran).trim() === cardTahun) &&
            (!b.semester || String(b.semester).trim().toLowerCase() === cardSem)
        );
        const matchedBank = exactBank || gradeBanks[0] || null;
        const effBank = matchedBank || (j.bank_soal_id ? (Array.isArray(j.cbt_bank_soal) ? j.cbt_bank_soal[0] : j.cbt_bank_soal) : null);

        // Resolusi Guru Pengampu untuk kelas siswa
        const mKey = String(j.mapel_id || '');
        const jpRows = jadPelPengampuMap[mKey] || [];
        const pbRows = pembPengampuMap[mKey] || [];
        const allPengampuRows = jpRows.length > 0 ? jpRows : pbRows;
        const findMyClassRow = (rows) =>
          rows.find(
            (r) =>
              (kelasId && Number(r.kelas_id) === Number(kelasId)) ||
              (normKelasSiswa && String(r.nama_kelas || '').trim().toLowerCase() === normKelasSiswa)
          );
        const myPengampuRow = findMyClassRow(jpRows) || findMyClassRow(pbRows) || null;
        const bankGuruRel = Array.isArray(effBank?.data_guru) ? effBank.data_guru[0] : effBank?.data_guru;
        const jGuruRel = Array.isArray(j.data_guru) ? j.data_guru[0] : j.data_guru;
        const pengampuNama =
          myPengampuRow?.guru_nama ||
          jGuruRel?.nama ||
          bankGuruRel?.nama ||
          (allPengampuRows.length === 1 ? allPengampuRows[0].guru_nama : null);

        // Resolusi Pengawas Ruangan untuk ruang ujian siswa
        const rProctors = pengawasRuangByJadwal[String(j.id)] || [];
        const matchedRoomProctors = studentRuangId
          ? rProctors.filter((rp) => Number(rp.ruang_id) === Number(studentRuangId))
          : studentRuangNama
          ? rProctors.filter(
              (rp) => String(rp.nama_ruang || '').trim().toLowerCase() === String(studentRuangNama).trim().toLowerCase()
            )
          : [];
        const jPengawasRel = Array.isArray(j.pengawas) ? j.pengawas[0] : j.pengawas;
        const pengawasNama =
          matchedRoomProctors.length > 0
            ? Array.from(new Set(matchedRoomProctors.map((p) => p.guru_nama))).join(', ')
            : jPengawasRel?.nama ||
              (!studentRuangId && !studentRuangNama && rProctors.length === 1 ? rProctors[0].guru_nama : null);
        const finalRuangNama =
          studentRuangNama ||
          (matchedRoomProctors[0]?.nama_ruang || (rProctors.length === 1 ? rProctors[0].nama_ruang : null));

        return {
          ...j,
          cbt_bank_soal: effBank || j.cbt_bank_soal,
          kelas_siswa_nama: resolvedKelasNama,
          ruang_id_siswa: studentRuangId,
          ruang_nama: finalRuangNama,
          nomor_meja: pr?.nomor_meja || null,
          pengampu_nama: pengampuNama,
          pengampu_rows: allPengampuRows,
          pengawas_nama: pengawasNama,
          pengawas_rows: rProctors,
        };
      });

      setJadwalList(filtered);

      // Evaluasi ulang kelayakan keuangan dengan konteks jadwal ujian aktif bila ada
      const activeJadwal = filtered.find(j => mapping[j.id]?.status !== 'selesai') || filtered[0];
      if (activeJadwal) {
        try {
          const finResWithJadwal = await checkSiswaCbtExamEligibility(parsedSiswa.id, {
            namaUjian: activeJadwal.nama_ujian,
            jenisUjian: activeJadwal.jenis_ujian,
            tanggalUjian: activeJadwal.tanggal_ujian
          });
          setFinancialEligibility(finResWithJadwal);
        } catch (errFin2) {
          console.warn('Gagal update kelayakan keuangan jadwal:', errFin2);
        }
      }
    } catch (err) {
      console.error('Error load jadwal CBT:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredJadwal = jadwalList.filter(item => {
    const sesi = sesiMap[item.id];
    const { bukaRemedial } = resolveJadwalRemedialSusulanFlags(item);
    const kkmMapel = kkmMap[String(item.mapel_id)] ?? DEFAULT_CBT_KKM;
    const rawNilai = sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined ? Number(sesi.nilai_akhir) : null;
    const eligibleRemedial = sesi?.status === 'selesai' && bukaRemedial && rawNilai !== null && !Number.isNaN(rawNilai) && rawNilai < kkmMapel;

    if (filterTab === 'selesai') {
      return sesi?.status === 'selesai';
    }
    if (filterTab === 'aktif') {
      return sesi?.status !== 'selesai' || eligibleRemedial;
    }
    return true;
  });

  const handleShowFinancialBlockModal = (fin, jadwal) => {
    Swal.fire({
      icon: 'error',
      title: 'Akses Ujian Ditolak',
      html: `
        <div class="text-left text-sm space-y-3">
          <p class="text-gray-700 leading-relaxed">
            Sesuai ketentuan tata tertib akademik sekolah, <strong>pelunasan administrasi keuangan merupakan syarat mutlak untuk mengikuti ujian CBT</strong> (${jadwal?.nama_ujian || 'Ujian CBT'}).
          </p>
          <div class="bg-red-50 border border-red-200 p-3 rounded-xl text-red-900">
            <div class="flex justify-between text-xs">
              <span>Kewajiban Pembayaran:</span>
              <span class="font-bold">Rp ${(fin.targetWajib || 0).toLocaleString('id-ID')}</span>
            </div>
            <div class="flex justify-between text-xs mt-1">
              <span>Telah Diterima:</span>
              <span class="font-bold text-emerald-700">Rp ${(fin.totalSudahBayar || 0).toLocaleString('id-ID')}</span>
            </div>
            <div class="flex justify-between text-xs mt-1.5 pt-1.5 border-t border-red-200 font-bold text-red-700 text-sm">
              <span>Sisa Tunggakan:</span>
              <span>Rp ${(fin.sisaTunggakan || 0).toLocaleString('id-ID')}</span>
            </div>
          </div>
          <p class="text-xs text-gray-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200 leading-relaxed">
            ⚠️ <em>Aplikasi otomatis menolak hak akses ke aplikasi ujian bagi siswa yang belum melunasi, <strong>kecuali ada persetujuan resmi dari Kepala Sekolah</strong>.</em>
          </p>
          <p class="text-xs text-gray-500">
            Silakan segera hubungi <strong>Bendahara Sekolah</strong> untuk konfirmasi pembayaran atau menghadap <strong>Kepala Sekolah</strong>.
          </p>
        </div>
      `,
      confirmButtonText: 'Tutup',
      confirmButtonColor: '#dc2626'
    });
  };

  const handleOpenReviewModal = async (jadwalItem, sesiItem) => {
    try {
      setSelectedReviewJadwal(jadwalItem);
      setSelectedReviewSesi(sesiItem);
      setIsReviewModalOpen(true);
      setReviewLoading(true);
      setReviewTabFilter(settingsUjian?.tampilkan_kesalahan && !settingsUjian?.tampilkan_hasil ? 'salah' : 'all');

      // Jika rincian kesalahan dinonaktifkan, cukup tampilkan ringkasan nilai/peringkat tanpa memuat kunci soal
      if (!settingsUjian?.tampilkan_kesalahan) {
        setReviewSoalList([]);
        setReviewLoading(false);
        return;
      }

      let targetBankId = jadwalItem.bank_soal_id;
      if (!targetBankId && jadwalItem.cbt_bank_soal?.id) {
        targetBankId = jadwalItem.cbt_bank_soal.id;
      }

      if (!targetBankId) {
        const { data: bData } = await supabase
          .from('cbt_bank_soal')
          .select('id')
          .eq('mapel_id', jadwalItem.mapel_id)
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (bData?.id) targetBankId = bData.id;
      }

      if (!targetBankId) {
        setReviewSoalList([]);
        setReviewLoading(false);
        return;
      }

      // 1. Ambil seluruh butir soal
      const { data: soals, error: sErr } = await supabase
        .from('cbt_soal')
        .select('*')
        .eq('bank_soal_id', targetBankId)
        .order('nomor_urut', { ascending: true });
      if (sErr) throw sErr;

      // 2. Ambil seluruh jawaban siswa untuk sesi ini
      const { data: answers, error: aErr } = await supabase
        .from('cbt_jawaban_siswa')
        .select('*')
        .eq('sesi_id', sesiItem.id);
      if (aErr) throw aErr;

      const answerMap = new Map();
      (answers || []).forEach(a => answerMap.set(a.soal_id, a));

      // 3. Gabungkan butir soal dengan lembar koreksi
      const combined = (soals || []).map(s => {
        const a = answerMap.get(s.id);
        const userAns = a?.jawaban_siswa ?? '';
        let isCorrect = a?.is_benar;
        let skorEarned = a?.skor_final_guru ?? a?.skor_ai ?? 0;

        if (s.jenis_soal === 'pg') {
          if (isCorrect === null || isCorrect === undefined) {
            isCorrect = String(userAns).trim().toUpperCase() === String(s.kunci_jawaban).trim().toUpperCase() && userAns !== '';
          }
          if (isCorrect && !skorEarned) {
            skorEarned = parseFloat(s.bobot_nilai || 1);
          }
        } else if (s.jenis_soal === 'isian') {
          if (isCorrect === null || isCorrect === undefined) {
            const keyAnsList = (s.kunci_jawaban || '').split(/[,;|]/).map(k => k.trim().toLowerCase());
            isCorrect = userAns !== '' && (keyAnsList.includes(userAns.toLowerCase()) || userAns.toLowerCase() === (s.kunci_jawaban || '').trim().toLowerCase());
          }
          if (isCorrect && !skorEarned) {
            skorEarned = parseFloat(s.bobot_nilai || 1);
          }
        }

        return {
          ...s,
          jawaban_siswa: userAns,
          is_benar: isCorrect,
          skor_diperoleh: skorEarned,
          skor_ai: a?.skor_ai,
          feedback_ai: a?.feedback_ai,
          status_koreksi: a?.status_koreksi || 'selesai'
        };
      });

      setReviewSoalList(combined);
    } catch (err) {
      console.error('Error open review modal:', err);
    } finally {
      setReviewLoading(false);
    }
  };

  return (
    <div className="min-h-screen pb-16 space-y-[26px]">
      {/* Sticky Page Header (Standar SMP IT HM 4B + Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
      >
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Radio size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] font-bold text-primary tracking-[-0.015em] truncate">
                Jadwal &amp; Ruang Ujian CBT
              </h1>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-0.5 truncate">
                {siswa ? (
                  <>
                    <strong className="text-gray-900">{siswa.nama || 'Siswa'}</strong> • Kelas{' '}
                    <strong className="text-gray-900">{siswa.kelas || '-'}</strong> • NISN{' '}
                    <strong className="text-gray-900">{siswa.nisn || siswa.nipd || '-'}</strong>
                  </>
                ) : (
                  'Daftar sesi ujian online, alokasi ruang, dan nomor meja peserta.'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadSiswaAndJadwal}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 transition cursor-pointer shrink-0 disabled:opacity-60"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </header>

      {/* Filter Tabs */}
      <div className="bg-white p-4 rounded-[16px] border border-gray-200 shadow-sm">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilterTab('semua')}
            className={`px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold transition whitespace-nowrap cursor-pointer ${
              filterTab === 'semua'
                ? 'bg-primary text-white shadow-xs'
                : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'
            }`}
          >
            Semua ({jadwalList.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('aktif')}
            className={`px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold transition whitespace-nowrap cursor-pointer ${
              filterTab === 'aktif'
                ? 'bg-primary text-white shadow-xs'
                : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'
            }`}
          >
            Belum / Sedang Ujian
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('selesai')}
            className={`px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold transition whitespace-nowrap cursor-pointer ${
              filterTab === 'selesai'
                ? 'bg-primary text-white shadow-xs'
                : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'
            }`}
          >
            Selesai
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('kisi_kisi')}
            className={`px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold transition whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
              filterTab === 'kisi_kisi'
                ? 'bg-primary text-white shadow-xs'
                : 'bg-primaryContainer text-primary border border-indigo-200 hover:bg-indigo-100'
            }`}
          >
            <ClipboardList size={15} />
            <span>Kisi-Kisi ({publishedKisiList.length})</span>
          </button>
        </div>
      </div>

      {/* Warning Banner Penolakan Hak Akses Ujian (Syarat Keuangan) */}
      {!loading && !financialEligibility.isEligible && (
        <div className="bg-red-50 border border-red-200 rounded-[16px] p-5 sm:p-[26px] flex flex-col sm:flex-row items-start gap-4 shadow-sm">
          <div className="p-3 bg-red-100 rounded-[12px] text-red-700 shrink-0">
            <ShieldAlert size={28} />
          </div>
          <div className="flex-1 text-[13px] leading-[21px]">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold text-red-900 text-[16px]">Hak Akses Ujian CBT Dikunci</h3>
              <span className="bg-red-100 text-red-800 border border-red-200 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                Syarat Keuangan
              </span>
            </div>
            <p className="mt-1.5 text-gray-700">
              Pelunasan administrasi keuangan merupakan <strong>syarat mutlak keikutsertaan ujian CBT</strong>.
              Tercatat kamu masih memiliki sisa tunggakan sebesar <strong className="text-red-700 font-bold tabular-nums">Rp {financialEligibility.sisaTunggakan?.toLocaleString('id-ID')}</strong>.
            </p>
            <p className="mt-1 text-gray-600 text-xs">
              Aplikasi otomatis menolak hak akses pengerjaan ujian, <em>kecuali telah mendapatkan persetujuan / dispensasi resmi dari Kepala Sekolah</em>. Silakan segera menghubungi <strong>Bendahara Sekolah</strong> atau menghadap <strong>Kepala Sekolah</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Content Cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" role="status" aria-live="polite">
          {[1, 2, 3, 4].map((n) => (
            <div key={`skel-jadwal-${n}`} className="bg-white rounded-[16px] border border-gray-200 p-[26px] space-y-3 animate-pulse">
              <div className="h-4 w-28 bg-gray-200 rounded-lg" />
              <div className="h-6 w-3/4 bg-gray-200 rounded-lg" />
              <div className="h-4 w-1/2 bg-gray-200 rounded-lg" />
              <div className="h-10 w-full bg-gray-200 rounded-[10px] mt-4" />
            </div>
          ))}
        </div>
      ) : statusCheckError ? (
        <div className="bg-amber-50 border-2 border-amber-200 rounded-3xl p-8 text-center max-w-2xl mx-auto shadow-sm">
          <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <AlertCircle size={36} />
          </div>
          <h3 className="text-xl font-bold text-amber-900 mb-2">Koneksi Tidak Stabil</h3>
          <p className="text-sm text-amber-800 leading-relaxed mb-5">
            {statusCheckError}
          </p>
          <button
            type="button"
            onClick={loadSiswaAndJadwal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition cursor-pointer"
          >
            <RefreshCw size={15} />
            <span>Coba Lagi</span>
          </button>
        </div>
      ) : !isStudentActive ? (
        <div className="bg-rose-50 border-2 border-rose-200 rounded-3xl p-8 text-center max-w-2xl mx-auto shadow-sm">
          <div className="w-16 h-16 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
            <XCircle size={36} />
          </div>
          <h3 className="text-xl font-bold text-rose-900 mb-2">Akses Ujian Tidak Tersedia</h3>
          <p className="text-sm text-rose-700 leading-relaxed mb-4">
            Status akun siswa kamu saat ini adalah <span className="font-bold underline uppercase">{statusKeaktifan}</span>.
            Sesuai ketentuan, hanya siswa dengan status keaktifan <strong>Aktif</strong> yang berhak mengikuti ujian CBT.
          </p>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 bg-white px-4 py-2 rounded-xl border border-rose-200 shadow-sm">
            Silakan hubungi pihak sekolah / Tata Usaha jika terdapat kekeliruan data status keaktifan kamu.
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={loadSiswaAndJadwal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition cursor-pointer"
            >
              <RefreshCw size={14} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem('user_siswa');
                  localStorage.removeItem('siswa_user');
                } catch (_e) {}
                navigate('/login-siswa');
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-rose-100 text-rose-700 border border-rose-300 text-xs font-bold shadow-sm transition cursor-pointer"
            >
              <span>Login Ulang</span>
            </button>
          </div>
        </div>
      ) : filterTab === 'kisi_kisi' ? (
        publishedKisiList.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 bg-white rounded-3xl border border-gray-100 shadow-sm text-center">
            <div className="w-16 h-16 rounded-2xl bg-[#ECEEFF] flex items-center justify-center text-[#1E257F] mb-4">
              <ClipboardList size={32} />
            </div>
            <h3 className="text-base font-bold text-gray-800">Belum Ada Kisi-Kisi Diterbitkan</h3>
            <p className="text-xs text-gray-500 max-w-md mt-1">
              Kisi-kisi mata pelajaran akan otomatis muncul di sini begitu guru menyelesaikan penyusunan soal dan menerbitkan kisi-kisinya.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {publishedKisiList.map((entry) => {
              const komp = entry.kisiKisi?.komposisi || { pg: 0, isian: 0, esai: 0, total: entry.totalSoal };
              return (
                <div
                  key={entry.bankId}
                  className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm flex flex-col justify-between gap-3 hover:border-indigo-300 transition"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#1E257F] text-white">
                        {entry.jenisUjian}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#ECEEFF] text-[#1E257F]">
                        {komp.total} Soal ({[komp.pg ? `${komp.pg} PG` : '', komp.isian ? `${komp.isian} Isian` : '', komp.esai ? `${komp.esai} Esai` : ''].filter(Boolean).join(' • ')})
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-gray-900">{entry.namaMapel}</h3>
                    <p className="text-xs text-gray-500">
                      {entry.kisiKisi?.items?.length || 0} Pokok Bahasan
                      {entry.namaGuru && entry.namaGuru !== '-' ? ` • Guru: ${entry.namaGuru}` : ''}
                    </p>
                    {entry.kisiKisi?.ringkasan && (
                      <p className="text-xs text-gray-600 line-clamp-2 bg-gray-50 p-2.5 rounded-xl border border-gray-100">
                        {entry.kisiKisi.ringkasan}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => setSelectedKisiPreview(entry)}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-[#1E257F] hover:bg-blue-900 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <ClipboardList size={14} />
                      <span>Lihat Kisi-Kisi</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/cbt/kisi-kisi-siswa?bankId=${entry.bankId}`)}
                      className="py-2.5 px-3 rounded-xl bg-[#ECEEFF] hover:bg-indigo-100 text-[#1E257F] text-xs font-bold transition cursor-pointer"
                    >
                      Halaman Penuh
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : filteredJadwal.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-16 bg-white rounded-3xl border border-gray-100 shadow-sm text-center">
          <div className="w-16 h-16 rounded-2xl bg-gray-100 flex items-center justify-center text-gray-400 mb-4">
            <FileQuestion size={32} />
          </div>
          <h3 className="text-base font-bold text-gray-800">Tidak Ada Jadwal Ujian</h3>
          <p className="text-xs text-gray-500 max-w-sm mt-1">
            Saat ini belum ada sesi ujian CBT yang dijadwalkan untuk kamu pada filter ini.
          </p>
        </div>
      ) : (
        <>
        <style>{`
          @keyframes cbtSiswaMarqueeRtl {
            0% { transform: translateX(100%); }
            100% { transform: translateX(-100%); }
          }
          @media (prefers-reduced-motion: no-preference) {
            .cbt-siswa-marquee-track[data-running="true"] {
              animation: cbtSiswaMarqueeRtl var(--marquee-duration, 12s) linear infinite;
            }
            .cbt-siswa-marquee-track[data-running="true"]:hover {
              animation-play-state: paused;
            }
          }
        `}</style>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredJadwal.map((jadwal) => {
            const sesi = sesiMap[jadwal.id];
            const isSelesai = sesi?.status === 'selesai';
            const isMengerjakan = sesi?.status === 'mengerjakan';
            const isDiblokir = sesi?.status === 'diblokir';
            const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(jadwal);
            const kkmMapelCard = kkmMap[String(jadwal.mapel_id)] ?? DEFAULT_CBT_KKM;
            const rawScoreCard = sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined ? Number(sesi.nilai_akhir) : null;
            const isSelesaiBelumTuntas = isSelesai && rawScoreCard !== null && !Number.isNaN(rawScoreCard) && rawScoreCard < kkmMapelCard;
            const canJoinRemedial = isSelesaiBelumTuntas && bukaRemedial;
            const canJoinSusulan = (!sesi || sesi.status === 'belum_mulai') && !isSelesai && !isMengerjakan && !isDiblokir && bukaSusulan;

            const timeEval = evaluateExamScheduleWindow(jadwal, settingsUjian);
            const jamMulaiStr = timeEval.jamMulaiLabel;
            const jamSelesaiStr = timeEval.jamSelesaiLabel;
            const isBelumMulai = !isMengerjakan && !isSelesai && !isDiblokir && !canJoinSusulan && timeEval.isBeforeStart;
            const isLewatWaktu = !isMengerjakan && !isSelesai && !isDiblokir && !canJoinSusulan && timeEval.isAfterEnd;
            const rankInfo = rankingMap[jadwal.id];
            const showHasil = Boolean(settingsUjian?.tampilkan_hasil);
            const showRanking = Boolean(settingsUjian?.tampilkan_ranking);
            const showKesalahan = Boolean(settingsUjian?.tampilkan_kesalahan);

            const mapelTitle = jadwal.data_mapel?.nama_mapel || jadwal.nama_ujian || '-';
            const pengampuRows = jadwal.pengampu_rows || [];
            const pengawasRows = jadwal.pengawas_rows || [];
            const isPengampuOpen = Boolean(expandedPengampuMap[String(jadwal.id)]);
            const isPengawasOpen = Boolean(expandedPengawasMap[String(jadwal.id)]);
            const pengampuPanelId = `${componentUid}-pengampu-${jadwal.id}`;
            const pengawasPanelId = `${componentUid}-pengawas-${jadwal.id}`;

            const statusBadge = canJoinRemedial
              ? { label: 'REMEDIAL DIBUKA', cls: 'bg-amber-50 text-amber-700 border border-amber-300 motion-safe:animate-pulse' }
              : isSelesai
              ? { label: 'SELESAI', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' }
              : isMengerjakan
              ? {
                  label: sesi?.is_remedial ? 'REMEDIAL' : sesi?.is_susulan ? 'SUSULAN' : 'MENGERJAKAN',
                  cls: 'bg-amber-50 text-amber-700 border border-amber-200 motion-safe:animate-pulse',
                }
              : isDiblokir
              ? { label: 'DIBLOKIR', cls: 'bg-rose-50 text-rose-700 border border-rose-200' }
              : canJoinSusulan
              ? { label: 'SUSULAN DIBUKA', cls: 'bg-rose-50 text-rose-700 border border-rose-300 motion-safe:animate-pulse' }
              : isLewatWaktu
              ? { label: 'BERAKHIR', cls: 'bg-rose-50 text-rose-700 border border-rose-200' }
              : isBelumMulai
              ? { label: 'TERJADWAL', cls: 'bg-blue-50 text-blue-700' }
              : { label: 'BERLANGSUNG', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200 motion-safe:animate-pulse' };

            const matchedKisi = publishedKisiList.find(
              (k) =>
                (jadwal.bank_soal_id && Number(k.bankId) === Number(jadwal.bank_soal_id)) ||
                (Number(k.mapelId) === Number(jadwal.mapel_id) &&
                  (!k.jenisUjian ||
                    !jadwal.jenis_ujian ||
                    String(k.jenisUjian).toLowerCase() === String(jadwal.jenis_ujian).toLowerCase()))
            );
            const showKisiShortcut = Boolean(matchedKisi && !isSelesai);
            const canStartOrContinue = !isSelesai && !isDiblokir && (canJoinSusulan || (!isLewatWaktu && !isBelumMulai)) && financialEligibility.isEligible;

            const hasBankSoal = Boolean(jadwal.cbt_bank_soal?.judul || jadwal.cbt_bank_soal?.total_soal);
            const soalSummaryText = jadwal.cbt_bank_soal?.judul
              ? `${jadwal.cbt_bank_soal.judul} (${jadwal.cbt_bank_soal.total_soal || 0} butir)`
              : jadwal.cbt_bank_soal?.total_soal
              ? `Paket Soal CBT (${jadwal.cbt_bank_soal.total_soal} butir)`
              : 'Belum ada paket soal';

            return (
              <div
                key={jadwal.id}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition p-4 flex flex-col justify-between space-y-2.5"
              >
                <div>
                  {/* Baris Atas (Selaras Card Jadwal CBT Guru): [PSAS/CBT] — [Nama Mapel di tengah, marquee jika panjang] — [● STATUS] */}
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="shrink-0 px-2.5 py-0.5 bg-indigo-50 text-primary text-[11px] font-black rounded-lg uppercase">
                      {jadwal.jenis_ujian || 'CBT'}
                    </span>

                    <div className="flex-1 min-w-0 px-1">
                      <MarqueeText
                        as="h2"
                        text={mapelTitle}
                        align="center"
                        className="text-sm font-black text-gray-900"
                      />
                    </div>

                    <span className={`shrink-0 px-2 py-0.5 text-[10px] font-extrabold rounded-lg uppercase ${statusBadge.cls}`}>
                      ● {statusBadge.label}
                    </span>
                  </div>

                  {/* Kotak Tanggal & Waktu Ringkas (Selaras Card Jadwal CBT Guru) */}
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-100 rounded-xl text-[11px] font-semibold text-slate-700">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Calendar size={13} className="text-primary shrink-0" aria-hidden="true" />
                      <span className="truncate">{formatDateIndo(jadwal.tanggal_ujian)}</span>
                    </div>
                    <div className="h-3.5 w-px bg-slate-200 shrink-0" />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Clock size={13} className="text-sky-600 shrink-0" aria-hidden="true" />
                      <span>
                        {jamMulaiStr || '--:--'} - {jamSelesaiStr || '--:--'} ({jadwal.durasi_menit}m)
                      </span>
                    </div>
                  </div>

                  {/* Kotak Guru Pengampu (Gaya Indigo selaras Card Jadwal CBT Guru) */}
                  <div className="mt-2 bg-indigo-50/60 border border-indigo-200/80 rounded-xl overflow-hidden">
                    {jadwal.pengampu_nama || pengampuRows.length === 0 ? (
                      <>
                        <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-900 min-w-0">
                            <Users size={13} className="text-indigo-600 shrink-0" aria-hidden="true" />
                            <span>Guru Pengampu</span>
                          </div>
                          {jadwal.kelas_siswa_nama && (
                            <span className="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700 text-[10px] font-extrabold shrink-0">
                              Kelas {jadwal.kelas_siswa_nama}
                            </span>
                          )}
                        </div>
                        <div className="px-2.5 pb-1.5 pt-1 border-t border-indigo-200/60 pl-3.5">
                          <div className="flex items-start gap-1.5 text-[11px]">
                            <span className="text-indigo-600 font-bold leading-none select-none" aria-hidden="true">•</span>
                            <span className={jadwal.pengampu_nama ? 'font-semibold text-slate-700' : 'text-slate-500'}>
                              {jadwal.pengampu_nama || 'Belum diatur'}
                            </span>
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-expanded={isPengampuOpen}
                          aria-controls={pengampuPanelId}
                          onClick={() => togglePengampuCard(jadwal.id)}
                          className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-indigo-100/50 transition cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-900 min-w-0">
                            <Users size={13} className="text-indigo-600 shrink-0" aria-hidden="true" />
                            <span>Guru Pengampu</span>
                            <span className="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">
                              {pengampuRows.length} Kelas
                            </span>
                          </div>
                          <div className="flex items-center gap-1 text-[10px] font-bold text-indigo-600 shrink-0">
                            <span>{isPengampuOpen ? 'Tutup' : 'Lihat'}</span>
                            <ChevronDown
                              size={14}
                              aria-hidden="true"
                              className={`transition-transform duration-200 ${isPengampuOpen ? 'rotate-180' : ''}`}
                            />
                          </div>
                        </button>
                        {isPengampuOpen && (
                          <div id={pengampuPanelId} className="px-2.5 pb-2 pt-1 border-t border-indigo-200/60 space-y-0.5 pl-3.5">
                            {pengampuRows.map((pg) => (
                              <div key={pg.kelas_id} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                                <span className="text-indigo-600 font-bold leading-none select-none" aria-hidden="true">•</span>
                                <div className="flex-1 min-w-0">
                                  <span className="font-bold text-slate-800">{pg.nama_kelas}: </span>
                                  <span className="text-slate-600">{pg.guru_nama}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Kotak Pengawas Ruangan & Info Ruang/Meja (Gaya Slate/Teal selaras Card Jadwal CBT Guru) */}
                  <div className="mt-1.5 bg-slate-50/80 border border-slate-200/80 rounded-xl overflow-hidden">
                    {jadwal.pengawas_nama || pengawasRows.length === 0 ? (
                      <>
                        <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-teal-800 min-w-0">
                            <UserCheck size={13} className="text-teal-600 shrink-0" aria-hidden="true" />
                            <span>Pengawas Ruangan</span>
                          </div>
                          {jadwal.ruang_nama ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-teal-100/80 text-teal-800 text-[10px] font-extrabold shrink-0">
                              <Building size={10} aria-hidden="true" />
                              <span>
                                {jadwal.ruang_nama}
                                {jadwal.nomor_meja ? ` • Meja #${jadwal.nomor_meja}` : ''}
                              </span>
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded-md bg-slate-200/80 text-slate-600 text-[10px] font-extrabold shrink-0">
                              Belum diatur
                            </span>
                          )}
                        </div>
                        <div className="px-2.5 pb-1.5 pt-1 border-t border-slate-200/70 pl-3.5">
                          <div className="flex items-start gap-1.5 text-[11px]">
                            <span className="text-teal-600 font-bold leading-none select-none" aria-hidden="true">•</span>
                            <span className={jadwal.pengawas_nama ? 'font-semibold text-slate-700' : 'text-slate-500'}>
                              {jadwal.pengawas_nama || 'Belum diatur'}
                            </span>
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-expanded={isPengawasOpen}
                          aria-controls={pengawasPanelId}
                          onClick={() => togglePengawasCard(jadwal.id)}
                          className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 transition cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-teal-800 min-w-0">
                            <UserCheck size={13} className="text-teal-600 shrink-0" aria-hidden="true" />
                            <span>Pengawas Ruangan</span>
                            <span className="px-1.5 py-0.5 rounded-md bg-teal-100/80 text-teal-800 text-[10px] font-extrabold">
                              {jadwal.ruang_nama
                                ? `${jadwal.ruang_nama}${jadwal.nomor_meja ? ` • Meja #${jadwal.nomor_meja}` : ''}`
                                : `${pengawasRows.length} Ruang`}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 text-[10px] font-bold text-teal-700 shrink-0">
                            <span>{isPengawasOpen ? 'Tutup' : 'Lihat'}</span>
                            <ChevronDown
                              size={14}
                              aria-hidden="true"
                              className={`transition-transform duration-200 ${isPengawasOpen ? 'rotate-180' : ''}`}
                            />
                          </div>
                        </button>
                        {isPengawasOpen && (
                          <div id={pengawasPanelId} className="px-2.5 pb-2 pt-1 border-t border-slate-200/70 space-y-0.5 pl-3.5">
                            {pengawasRows.map((rp, idx) => (
                              <div key={idx} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                                <span className="text-teal-600 font-bold leading-none select-none" aria-hidden="true">•</span>
                                <div className="flex-1 min-w-0">
                                  <span className="font-bold text-slate-800">{rp.nama_ruang}: </span>
                                  <span className="text-slate-600">{rp.guru_nama}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Tombol Aksi Siswa & Baris Bawah Keterangan Jumlah Soal (Selaras Card Jadwal CBT Guru) */}
                <div className="pt-2 border-t border-gray-100 space-y-1.5">
                  {isSelesai ? (() => {
                    const kkmMapel = kkmMap[String(jadwal.mapel_id)] ?? DEFAULT_CBT_KKM;
                    const hasScore = showHasil && sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined;
                    const numericScore = hasScore ? Number(sesi.nilai_akhir) : null;
                    const isLulus = hasScore ? numericScore >= kkmMapel : null;
                    const isBelumTuntas = hasScore ? numericScore < kkmMapel : false;

                    return (
                    <div className="space-y-1.5">
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                          isBelumTuntas
                            ? 'bg-rose-50 text-rose-900 border-rose-300'
                            : 'bg-emerald-50 text-emerald-900 border-emerald-300'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold text-[11px] flex-wrap">
                          {isBelumTuntas ? (
                            <AlertCircle size={15} className="text-rose-600 shrink-0" aria-hidden="true" />
                          ) : (
                            <Award size={15} className="text-emerald-600 shrink-0" aria-hidden="true" />
                          )}
                          <span>Ujian Selesai Dikumpulkan</span>
                          {sesi?.is_remedial && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300 text-[9.5px] font-extrabold uppercase">
                              Remedial
                            </span>
                          )}
                          {sesi?.is_susulan && !sesi?.is_remedial && (
                            <span className="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 text-[9.5px] font-extrabold uppercase">
                              Susulan
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {hasScore && (
                            <>
                              <span
                                className={`font-extrabold text-xs bg-white px-2.5 py-0.5 rounded-lg border shadow-2xs ${
                                  isBelumTuntas
                                    ? 'text-rose-900 border-rose-200'
                                    : 'text-emerald-900 border-emerald-200'
                                }`}
                              >
                                Nilai: {numericScore.toFixed(1)}
                              </span>
                              <span className="font-bold text-[10.5px] text-slate-700 bg-white border border-slate-300 px-2 py-0.5 rounded-lg">
                                KKM: {kkmMapel}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 font-black text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-lg border ${
                                  isLulus
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : 'bg-rose-600 text-white border-rose-700'
                                }`}
                              >
                                {isLulus ? (
                                  <CheckCircle2 size={11} aria-hidden="true" />
                                ) : (
                                  <XCircle size={11} aria-hidden="true" />
                                )}
                                <span>{isLulus ? 'LULUS' : 'BELUM TUNTAS'}</span>
                              </span>
                            </>
                          )}
                          {showRanking && rankInfo && (
                            <>
                              <span
                                className="font-extrabold text-[11px] text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-lg"
                                title={`Peringkat di ${rankInfo.rombelLabel}`}
                              >
                                {rankInfo.angkatanRank !== null
                                  ? `Rombel #${rankInfo.rombelRank}/${rankInfo.rombelTotal}`
                                  : `Peringkat #${rankInfo.rombelRank}/${rankInfo.rombelTotal}`}
                              </span>
                              {rankInfo.angkatanRank !== null && (
                                <span
                                  className="font-extrabold text-[11px] text-indigo-900 bg-indigo-100 border border-indigo-300 px-2 py-0.5 rounded-lg"
                                  title={`Peringkat di ${rankInfo.angkatanLabel}`}
                                >
                                  Angkatan #{rankInfo.angkatanRank}/{rankInfo.angkatanTotal}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {canJoinRemedial && (
                        financialEligibility.isEligible ? (
                          <button
                            type="button"
                            onClick={() => navigateToExam(jadwal.id, 'remedial')}
                            className="w-full py-2.5 px-3 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition shadow-sm bg-amber-500 hover:bg-amber-600 text-white cursor-pointer"
                          >
                            <RotateCcw size={14} aria-hidden="true" />
                            <span>Ikuti Ujian Remedial</span>
                            <span className="sr-only"> {mapelTitle}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleShowFinancialBlockModal(financialEligibility, jadwal)}
                            className="w-full py-2 px-3 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 transition shadow-sm bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                          >
                            <Lock size={13} aria-hidden="true" />
                            <span>Remedial Terkunci (Administrasi Keuangan)</span>
                            <span className="sr-only"> {mapelTitle}</span>
                          </button>
                        )
                      )}

                      {(showHasil || showKesalahan) ? (
                        <button
                          type="button"
                          onClick={() => handleOpenReviewModal(jadwal, sesi)}
                          className="w-full py-2 px-3 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 transition shadow-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer"
                        >
                          <FileText size={13} aria-hidden="true" />
                          <span>
                            {showKesalahan && showHasil
                              ? 'Lihat Hasil & Koreksian Soal'
                              : showKesalahan
                              ? 'Lihat Daftar Kesalahan Soal'
                              : 'Lihat Ringkasan Nilai'}
                          </span>
                          <span className="sr-only"> {mapelTitle}</span>
                        </button>
                      ) : (
                        <div className="text-[11px] text-gray-500 bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-center">
                          Nilai dan koreksi soal disembunyikan sesuai pengaturan ujian.
                        </div>
                      )}
                    </div>
                    );
                  })() : isDiblokir ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 bg-rose-50 text-rose-800 px-2.5 py-2 rounded-xl border border-rose-200 text-[11px] font-semibold">
                        <Lock size={14} className="text-rose-600 shrink-0" aria-hidden="true" />
                        <span>Akses kamu telah diblokir pengawas. Harap hubungi pengawas ruang.</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateToExam(jadwal.id)}
                        className="w-full py-2 px-3 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 transition shadow-sm bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                      >
                        <ShieldAlert size={14} aria-hidden="true" />
                        <span>Kembali ke Halaman Terblokir</span>
                        <span className="sr-only"> {mapelTitle}</span>
                      </button>
                    </div>
                  ) : isLewatWaktu ? (
                    <button
                      type="button"
                      disabled
                      className="w-full py-2 px-3 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 bg-rose-50 text-rose-500 cursor-not-allowed border border-rose-200"
                    >
                      <Lock size={13} aria-hidden="true" />
                      <span>Waktu Ujian Telah Berakhir ({jamSelesaiStr} WIB)</span>
                    </button>
                  ) : isBelumMulai ? (
                    <button
                      type="button"
                      disabled
                      className="w-full py-2 px-3 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200"
                    >
                      <Lock size={13} aria-hidden="true" />
                      <span>Ujian Dimulai Pukul {jamMulaiStr} WIB</span>
                    </button>
                  ) : !financialEligibility.isEligible ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 bg-red-50 text-red-800 px-2.5 py-1.5 rounded-xl border border-red-200 text-[11px] font-semibold">
                        <Lock size={13} className="text-red-600 shrink-0" aria-hidden="true" />
                        <span>Akses Ujian Terkunci (Administrasi Keuangan)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleShowFinancialBlockModal(financialEligibility, jadwal)}
                        className="w-full py-2 px-3 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 transition shadow-sm bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                      >
                        <ShieldAlert size={13} aria-hidden="true" />
                        <span>Lihat Rincian & Syarat Akses</span>
                        <span className="sr-only"> {mapelTitle}</span>
                      </button>
                    </div>
                  ) : showKisiShortcut ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedKisiPreview(matchedKisi)}
                        className="py-2 px-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                      >
                        <ClipboardList size={13} aria-hidden="true" />
                        <span>Kisi-Kisi ({matchedKisi.kisiKisi?.items?.length || 0})</span>
                        <span className="sr-only"> {mapelTitle}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateToExam(jadwal.id, canJoinSusulan ? 'susulan' : '')}
                        className={`py-2 px-2.5 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer ${
                          canJoinSusulan
                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                            : isMengerjakan
                            ? 'bg-amber-500 hover:bg-amber-600 text-white'
                            : 'bg-primary hover:bg-blue-900 text-white'
                        }`}
                      >
                        {canJoinSusulan ? (
                          <CalendarClock size={13} aria-hidden="true" />
                        ) : (
                          <PlayCircle size={13} aria-hidden="true" />
                        )}
                        <span>
                          {canJoinSusulan
                            ? 'Ikuti Susulan'
                            : isMengerjakan
                            ? sesi?.is_remedial
                              ? 'Lanjutkan Remedial'
                              : sesi?.is_susulan
                              ? 'Lanjutkan Susulan'
                              : 'Lanjutkan Ujian'
                            : 'Mulai Ujian'}
                        </span>
                        <span className="sr-only"> {mapelTitle}</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigateToExam(jadwal.id, canJoinSusulan ? 'susulan' : '')}
                      className={`w-full py-2 px-3 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 transition shadow-sm cursor-pointer ${
                        canJoinSusulan
                          ? 'bg-rose-600 hover:bg-rose-700 text-white'
                          : isMengerjakan
                          ? 'bg-amber-500 hover:bg-amber-600 text-white'
                          : 'bg-primary hover:bg-blue-900 text-white'
                      }`}
                    >
                      {canJoinSusulan ? (
                        <CalendarClock size={14} aria-hidden="true" />
                      ) : (
                        <PlayCircle size={14} aria-hidden="true" />
                      )}
                      <span>
                        {canJoinSusulan
                          ? 'Ikuti Ujian Susulan'
                          : isMengerjakan
                          ? sesi?.is_remedial
                            ? 'Lanjutkan Ujian Remedial'
                            : sesi?.is_susulan
                            ? 'Lanjutkan Ujian Susulan'
                            : 'Lanjutkan Pengerjaan Ujian'
                          : 'Mulai Kerjakan Ujian Sekarang'}
                      </span>
                      <span className="sr-only"> {mapelTitle}</span>
                    </button>
                  )}

                  {/* Pintasan Kisi-Kisi Ujian jika belum digabung sejajar tombol Mulai */}
                  {showKisiShortcut && !canStartOrContinue && (
                    <button
                      type="button"
                      onClick={() => setSelectedKisiPreview(matchedKisi)}
                      className="w-full py-1.5 px-3 rounded-xl bg-[#ECEEFF] hover:bg-indigo-100 text-[#1E257F] border border-indigo-200 text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <ClipboardList size={13} aria-hidden="true" />
                      <span>Lihat Kisi-Kisi ({matchedKisi.kisiKisi?.items?.length || 0} Materi)</span>
                      <span className="sr-only"> {mapelTitle}</span>
                    </button>
                  )}

                  {/* Baris Paling Bawah (Selaras Card Jadwal CBT Guru): Keterangan Jumlah Soal */}
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100">
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <BookOpen size={12} className="text-purple-600 shrink-0" aria-hidden="true" />
                      <div className="flex-1 min-w-0">
                        <MarqueeText
                          text={soalSummaryText}
                          className={`text-[11px] font-semibold ${
                            hasBankSoal ? 'text-slate-600' : 'text-rose-500'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}

      {/* MODAL PREVIEW KISI-KISI UJIAN SISWA */}
      {selectedKisiPreview && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl border border-gray-100 overflow-hidden">
            <div className="px-5 py-4 bg-gradient-to-r from-[#1E257F] to-[#2e36a1] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#84D43F]">
                  Kisi-Kisi {selectedKisiPreview.jenisUjian} • Kelas {selectedKisiPreview.tingkatKelas}
                </p>
                <h3 className="text-lg font-extrabold truncate">{selectedKisiPreview.namaMapel}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedKisiPreview(null)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 bg-[#F8F9FA] space-y-4">
              {selectedKisiPreview.kisiKisi?.ringkasan && (
                <div className="p-3.5 rounded-xl bg-[#ECEEFF]/70 border border-indigo-100 text-xs text-gray-800">
                  <strong className="text-[#1E257F] block mb-1">Ringkasan Materi:</strong>
                  {selectedKisiPreview.kisiKisi.ringkasan}
                </div>
              )}

              <div className="space-y-2.5">
                {(selectedKisiPreview.kisiKisi?.items || []).map((p, idx) => (
                  <div key={p.id || idx} className="p-3.5 rounded-xl bg-white border border-gray-200 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#1E257F]">
                        {idx + 1}. {p.materi}
                      </span>
                      <div className="flex items-center gap-1.5 text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-[#1E257F]">{p.bentuk_soal}</span>
                        {(() => {
                          const diff = normalizeDifficultyLevel(p.level_kognitif);
                          return (
                            <span
                              className={`px-2 py-0.5 rounded ${
                                diff === 'Susah'
                                  ? 'bg-rose-100 text-rose-700'
                                  : diff === 'Mudah'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {diff}
                            </span>
                          );
                        })()}
                        {p.jumlah_soal > 0 && <span className="text-gray-500">± {p.jumlah_soal} soal</span>}
                      </div>
                    </div>
                    <p className="text-xs text-gray-700 leading-relaxed">{p.indikator}</p>
                  </div>
                ))}
              </div>

              {selectedKisiPreview.kisiKisi?.tips_belajar?.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                  <h4 className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                    <Lightbulb size={14} className="text-amber-600" /> Tips Belajar
                  </h4>
                  <ul className="list-disc pl-5 text-xs text-amber-950 space-y-1">
                    {selectedKisiPreview.kisiKisi.tips_belajar.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-white border-t border-gray-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const id = selectedKisiPreview.bankId;
                  setSelectedKisiPreview(null);
                  navigate(`/cbt/kisi-kisi-siswa?bankId=${id}`);
                }}
                className="text-xs font-bold text-[#1E257F] hover:underline"
              >
                Buka di Halaman Kisi-Kisi & Cetak
              </button>
              <button
                type="button"
                onClick={() => setSelectedKisiPreview(null)}
                className="px-4 py-2 rounded-xl bg-[#1E257F] text-white text-xs font-bold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL REVIEW HASIL KOREKSIAN UJIAN SISWA (READ-ONLY)
      ======================================================== */}
      {isReviewModalOpen && selectedReviewJadwal && (() => {
        const showModalHasil = Boolean(settingsUjian?.tampilkan_hasil);
        const showModalRanking = Boolean(settingsUjian?.tampilkan_ranking);
        const showModalKesalahan = Boolean(settingsUjian?.tampilkan_kesalahan);
        const modalRankInfo = rankingMap[selectedReviewJadwal.id];
        const modalKkm = kkmMap[String(selectedReviewJadwal.mapel_id)] ?? DEFAULT_CBT_KKM;
        const modalHasScore =
          showModalHasil &&
          selectedReviewSesi?.nilai_akhir !== null &&
          selectedReviewSesi?.nilai_akhir !== undefined;
        const modalNumericScore = modalHasScore ? Number(selectedReviewSesi.nilai_akhir) : null;
        const modalIsLulus = modalHasScore ? modalNumericScore >= modalKkm : null;
        const isSoalSalah = (s) => {
          if (s.jenis_soal === 'pg' || s.jenis_soal === 'isian') return !s.is_benar;
          const bobot = Number(s.bobot_nilai || 1);
          return Number(s.skor_diperoleh || 0) < bobot * 0.6;
        };
        const wrongSoalList = reviewSoalList.filter(isSoalSalah);

        return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl border border-gray-100 overflow-hidden animate-in zoom-in-95">
            {/* Modal Header */}
            <div className="px-6 py-5 bg-gradient-to-r from-primary to-[#281b54] text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center backdrop-blur-sm">
                  <FileText className="text-white" size={20} />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold leading-tight">
                    {showModalKesalahan ? 'Lembar Hasil Koreksi Ujian' : 'Ringkasan Hasil Ujian'}
                  </h2>
                  <p className="text-xs text-white/80 mt-0.5">
                    {selectedReviewJadwal.data_mapel?.nama_mapel || selectedReviewJadwal.nama_ujian} • {selectedReviewJadwal.nama_ujian}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReviewModalOpen(false)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Score Metric Cards, Ranking & Filter Tabs */}
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-100 space-y-3">
              {showModalHasil && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div
                    className={`p-3 rounded-2xl border shadow-2xs ${
                      modalIsLulus === false
                        ? 'bg-rose-50 border-rose-300'
                        : 'bg-emerald-50 border-emerald-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider ${
                          modalIsLulus === false ? 'text-rose-800' : 'text-emerald-800'
                        }`}
                      >
                        Nilai Akhir
                      </span>
                      <span className="text-[10px] font-bold text-slate-700 bg-white border border-slate-300 px-1.5 py-0.5 rounded-md">
                        KKM {modalKkm}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 mt-1">
                      <div
                        className={`text-xl sm:text-2xl font-black leading-none ${
                          modalIsLulus === false ? 'text-rose-900' : 'text-emerald-900'
                        }`}
                      >
                        {modalHasScore ? modalNumericScore.toFixed(1) : '-'}
                      </div>
                      {modalHasScore && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[9.5px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md border ${
                            modalIsLulus
                              ? 'bg-emerald-600 text-white border-emerald-700'
                              : 'bg-rose-600 text-white border-rose-700'
                          }`}
                        >
                          {modalIsLulus ? (
                            <CheckCircle2 size={10} aria-hidden="true" />
                          ) : (
                            <XCircle size={10} aria-hidden="true" />
                          )}
                          <span>{modalIsLulus ? 'LULUS' : 'BELUM TUNTAS'}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="bg-white p-3 rounded-2xl border border-blue-100 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 block">Pilihan Ganda</span>
                    <div className="text-lg sm:text-xl font-black text-blue-900 mt-0.5">
                      {selectedReviewSesi?.skor_pg !== null && selectedReviewSesi?.skor_pg !== undefined
                        ? Number(selectedReviewSesi.skor_pg).toFixed(1)
                        : '0.0'}{' '}
                      <span className="text-xs font-semibold text-gray-400">/ 100</span>
                    </div>
                  </div>

                  <div className="bg-white p-3 rounded-2xl border border-amber-100 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 block">Isian Singkat</span>
                    <div className="text-lg sm:text-xl font-black text-amber-900 mt-0.5">
                      {selectedReviewSesi?.skor_isian !== null && selectedReviewSesi?.skor_isian !== undefined
                        ? Number(selectedReviewSesi.skor_isian).toFixed(1)
                        : '0.0'}{' '}
                      <span className="text-xs font-semibold text-gray-400">/ 100</span>
                    </div>
                  </div>

                  <div className="bg-white p-3 rounded-2xl border border-purple-100 shadow-2xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-purple-600 block">Esai</span>
                    <div className="text-lg sm:text-xl font-black text-purple-900 mt-0.5">
                      {selectedReviewSesi?.skor_esai !== null && selectedReviewSesi?.skor_esai !== undefined
                        ? Number(selectedReviewSesi.skor_esai).toFixed(1)
                        : '0.0'}{' '}
                      <span className="text-xs font-semibold text-gray-400">/ 100</span>
                    </div>
                  </div>
                </div>
              )}

              {showModalRanking && modalRankInfo && (
                <div className={`grid gap-2 ${modalRankInfo.angkatanRank !== null ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                  <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 px-4 py-2.5 rounded-2xl">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                      <Award size={16} className="text-amber-600 shrink-0" />
                      <span>Peringkat Rombel ({modalRankInfo.rombelLabel})</span>
                    </div>
                    <span className="text-sm font-black text-amber-900 bg-white px-3 py-1 rounded-xl border border-amber-200 whitespace-nowrap">
                      #{modalRankInfo.rombelRank} / {modalRankInfo.rombelTotal}
                    </span>
                  </div>
                  {modalRankInfo.angkatanRank !== null && (
                    <div className="flex items-center justify-between gap-2 bg-indigo-50 border border-indigo-200 px-4 py-2.5 rounded-2xl">
                      <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                        <Award size={16} className="text-indigo-600 shrink-0" />
                        <span>Peringkat {modalRankInfo.angkatanLabel}</span>
                      </div>
                      <span className="text-sm font-black text-indigo-900 bg-white px-3 py-1 rounded-xl border border-indigo-200 whitespace-nowrap">
                        #{modalRankInfo.angkatanRank} / {modalRankInfo.angkatanTotal}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {showModalKesalahan && !reviewLoading && reviewSoalList.length > 0 && (
                <div className={`px-4 py-2.5 rounded-2xl border text-xs flex flex-wrap items-center gap-2 ${
                  wrongSoalList.length > 0
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}>
                  <span className="font-bold">
                    {wrongSoalList.length > 0
                      ? `Butir Salah (${wrongSoalList.length}):`
                      : 'Tidak ada butir soal yang salah (Sempurna!).'}
                  </span>
                  {wrongSoalList.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {wrongSoalList.map((ws) => (
                        <span
                          key={ws.id}
                          className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-black"
                        >
                          No. {ws.nomor_urut}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tabs Filter (hanya jika tampilkan_kesalahan aktif) */}
              {showModalKesalahan && (
                <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
                  <button
                    type="button"
                    onClick={() => setReviewTabFilter('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                      reviewTabFilter === 'all'
                        ? 'bg-primary text-white shadow-xs'
                        : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
                    }`}
                  >
                    Semua ({reviewSoalList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewTabFilter('salah')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                      reviewTabFilter === 'salah'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'bg-white text-rose-600 hover:bg-rose-50 border border-rose-200'
                    }`}
                  >
                    Salah ({wrongSoalList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewTabFilter('pg')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                      reviewTabFilter === 'pg'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
                    }`}
                  >
                    Pilihan Ganda ({reviewSoalList.filter(s => s.jenis_soal === 'pg').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewTabFilter('isian')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                      reviewTabFilter === 'isian'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
                    }`}
                  >
                    Isian Singkat ({reviewSoalList.filter(s => s.jenis_soal === 'isian').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewTabFilter('esai')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                      reviewTabFilter === 'esai'
                        ? 'bg-purple-600 text-white shadow-xs'
                        : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
                    }`}
                  >
                    Esai ({reviewSoalList.filter(s => s.jenis_soal === 'esai').length})
                  </button>
                </div>
              )}
            </div>

            {/* Modal Body - Question List */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {!showModalKesalahan ? (
                <div className="py-14 text-center space-y-2">
                  <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-primary flex items-center justify-center mx-auto">
                    <Eye size={28} />
                  </div>
                  <p className="text-sm font-bold text-gray-800">Rincian Butir Soal &amp; Kunci Disembunyikan</p>
                  <p className="text-xs text-gray-500 max-w-md mx-auto">
                    Pengaturan &quot;Tampilkan Kesalahan&quot; sedang nonaktif sehingga daftar butir soal salah dan kunci jawaban tidak ditampilkan.
                  </p>
                </div>
              ) : reviewLoading ? (
                <div className="py-16 text-center">
                  <div className="w-9 h-9 border-3 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
                  <p className="text-xs font-semibold text-gray-500 mt-3">Memuat lembar koreksi...</p>
                </div>
              ) : reviewSoalList.length === 0 ? (
                <div className="py-16 text-center text-gray-400">
                  <FileQuestion size={36} className="mx-auto text-gray-300 mb-2" />
                  <p className="text-sm font-bold text-gray-600">Tidak ada butir soal yang ditemukan.</p>
                </div>
              ) : (
                reviewSoalList
                  .filter(s =>
                    reviewTabFilter === 'all'
                      ? true
                      : reviewTabFilter === 'salah'
                      ? isSoalSalah(s)
                      : s.jenis_soal === reviewTabFilter
                  )
                  .map((soal) => {
                    const isPg = soal.jenis_soal === 'pg';
                    const isIsian = soal.jenis_soal === 'isian';
                    const isEsai = soal.jenis_soal === 'esai';

                    return (
                      <div
                        key={soal.id}
                        className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 shadow-xs space-y-3"
                      >
                        {/* Header Butir */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="w-7 h-7 flex items-center justify-center bg-primary text-white text-xs font-black rounded-lg">
                              {soal.nomor_urut}
                            </span>
                            <span
                              className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                                isPg
                                  ? 'bg-blue-50 text-blue-700'
                                  : isIsian
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-purple-50 text-purple-700'
                              }`}
                            >
                              {isPg ? 'Pilihan Ganda' : isIsian ? 'Isian Singkat' : 'Esai'}
                            </span>
                            {showModalHasil && (
                              <span className="text-xs text-gray-400 font-semibold">
                                Bobot: {soal.bobot_nilai} Poin
                              </span>
                            )}
                          </div>

                          {/* Status Badge */}
                          {isPg || isIsian ? (
                            soal.jawaban_siswa ? (
                              soal.is_benar ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <CheckCircle2 size={13} />
                                  <span>
                                    {showModalHasil
                                      ? `Benar (+${Number(isIsian ? (soal.skor_diperoleh ?? soal.bobot_nilai) : soal.bobot_nilai).toFixed(1)} Poin)`
                                      : 'Benar'}
                                  </span>
                                </span>
                              ) : isIsian && Number(soal.skor_diperoleh || 0) > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <span>
                                    {showModalHasil
                                      ? `Parsial (+${Number(soal.skor_diperoleh).toFixed(1)} / ${Number(soal.bobot_nilai).toFixed(1)} Poin)`
                                      : 'Sebagian Tepat'}
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                  <XCircle size={13} />
                                  <span>{showModalHasil ? 'Salah (0 Poin)' : 'Salah'}</span>
                                </span>
                              )
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-gray-100 text-gray-500 border border-gray-200">
                                <span>{showModalHasil ? 'Tidak Dijawab (0 Poin)' : 'Tidak Dijawab'}</span>
                              </span>
                            )
                          ) : showModalHasil ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
                              <span>Skor: {Number(soal.skor_diperoleh || 0).toFixed(1)} / {Number(soal.bobot_nilai).toFixed(1)} Poin</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
                              <span>{isSoalSalah(soal) ? 'Perlu Perbaikan' : 'Sudah Tepat'}</span>
                            </span>
                          )}
                        </div>

                        {/* Teks Pertanyaan */}
                        <p className="text-sm font-semibold text-gray-800 leading-relaxed whitespace-pre-wrap">
                          {soal.pertanyaan}
                        </p>

                        {/* Gambar Soal (Lebar Penuh + Zoom) */}
                        {soal.gambar_url && (
                          <CbtZoomableImage
                            src={soal.gambar_url}
                            alt={`Gambar Soal No ${soal.nomor_urut}`}
                            caption={`Gambar Soal No. ${soal.nomor_urut}`}
                            containerClassName="my-2"
                          />
                        )}

                        {/* Render Opsi Pilihan Ganda */}
                        {isPg && soal.opsi_jawaban && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            {soal.opsi_jawaban.map((op) => {
                              const isChosen = String(soal.jawaban_siswa || '').trim().toUpperCase() === String(op.id).toUpperCase();
                              const isKey = String(soal.kunci_jawaban || '').trim().toUpperCase() === String(op.id).toUpperCase();

                              let cardStyle = 'bg-gray-50 border-gray-200 text-gray-700';
                              let badge = null;

                              if (isChosen && isKey) {
                                cardStyle = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold shadow-xs';
                                badge = (
                                  <span className="text-[10px] text-emerald-800 font-black bg-emerald-100 px-2 py-0.5 rounded">
                                    Jawaban Kamu (Benar) ✓
                                  </span>
                                );
                              } else if (isChosen && !isKey) {
                                cardStyle = 'bg-rose-50 border-rose-300 text-rose-950 font-bold';
                                badge = (
                                  <span className="text-[10px] text-rose-800 font-black bg-rose-100 px-2 py-0.5 rounded">
                                    Jawaban Kamu (Salah) ✗
                                  </span>
                                );
                              } else if (!isChosen && isKey) {
                                cardStyle = 'bg-emerald-50/60 border-emerald-300 text-emerald-900 font-medium';
                                badge = (
                                  <span className="text-[10px] text-emerald-700 font-bold bg-emerald-100/80 px-2 py-0.5 rounded">
                                    Kunci Jawaban
                                  </span>
                                );
                              }

                              return (
                                <div
                                  key={op.id}
                                  className={`p-3 rounded-xl border flex flex-col gap-1.5 text-xs transition ${cardStyle}`}
                                >
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black ${
                                          isChosen && isKey
                                            ? 'bg-emerald-600 text-white'
                                            : isChosen && !isKey
                                            ? 'bg-rose-600 text-white'
                                            : isKey
                                            ? 'bg-emerald-500 text-white'
                                            : 'bg-gray-300 text-gray-700'
                                        }`}
                                      >
                                        {op.id}
                                      </span>
                                      <span className="leading-snug">{op.text}</span>
                                    </div>
                                    {badge}
                                  </div>

                                  {op.gambar_url && (
                                    <CbtZoomableImage
                                      src={op.gambar_url}
                                      alt={`Gambar Opsi ${op.id}`}
                                      caption={`Gambar Pilihan ${op.id} (Soal No. ${soal.nomor_urut})`}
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

                        {/* Render Isian Singkat */}
                        {isIsian && (
                          <div className="space-y-2.5 pt-1">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className={`p-3 rounded-xl border text-xs ${
                                soal.jawaban_siswa
                                  ? soal.is_benar
                                    ? 'bg-emerald-50 border-emerald-200'
                                    : 'bg-rose-50 border-rose-200'
                                  : 'bg-gray-50 border-gray-200'
                              }`}>
                                <span className="text-[11px] font-bold text-gray-600 block mb-1">
                                  Jawaban Kamu:
                                </span>
                                <div className="font-extrabold text-gray-900 bg-white p-2 rounded-lg border border-gray-200">
                                  {soal.jawaban_siswa || <span className="text-gray-400 italic font-normal">(Tidak dijawab)</span>}
                                </div>
                              </div>

                              <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl text-xs">
                                <span className="text-[11px] font-bold text-amber-900 block mb-1">
                                  Kunci Jawaban Resmi:
                                </span>
                                <div className="font-extrabold text-amber-950 bg-white p-2 rounded-lg border border-amber-300">
                                  {soal.kunci_jawaban}
                                </div>
                              </div>
                            </div>

                            {soal.feedback_ai && (
                              <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-xl text-xs">
                                <span className="text-[11px] font-bold text-purple-900 block mb-0.5">
                                  Evaluasi Koreksi AI:
                                </span>
                                <p className="text-purple-900 leading-relaxed">{soal.feedback_ai}</p>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Render Esai */}
                        {isEsai && (
                          <div className="space-y-2 pt-1 text-xs">
                            <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl">
                              <span className="text-[11px] font-bold text-gray-700 block mb-1">
                                Jawaban Uraian Kamu:
                              </span>
                              <div className="bg-white p-2.5 rounded-lg border border-gray-200 text-gray-800 whitespace-pre-wrap leading-relaxed">
                                {soal.jawaban_siswa || <span className="text-gray-400 italic">(Tidak ada jawaban uraian)</span>}
                              </div>
                            </div>

                            {soal.rubrik_esai && (
                              <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-xl">
                                <span className="text-[11px] font-bold text-purple-900 block mb-1">
                                  Rubrik & Konsep Penilaian Guru:
                                </span>
                                <div className="bg-white p-2.5 rounded-lg border border-purple-200 text-purple-900 leading-relaxed">
                                  {soal.rubrik_esai}
                                </div>
                              </div>
                            )}

                            {soal.feedback_ai && (
                              <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl">
                                <span className="text-[11px] font-bold text-purple-900 block mb-0.5">
                                  Evaluasi Semantik Model AI:
                                </span>
                                <p className="text-purple-900 leading-relaxed">{soal.feedback_ai}</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-gray-500 font-medium">
                Lembar hasil koreksi ini bersifat <b className="text-gray-700">read-only</b> untuk evaluasi belajar peserta didik.
              </span>
              <button
                type="button"
                onClick={() => setIsReviewModalOpen(false)}
                className="px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl hover:bg-primary/90 transition shadow-sm"
              >
                Tutup Lembar Koreksi
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
