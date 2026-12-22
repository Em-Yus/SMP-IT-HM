import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  LayoutDashboard,
  Clock,
  CalendarDays,
  Award,
  Megaphone,
  Wallet,
  ChevronRight,
  Laptop,
  ClipboardList,
  RefreshCw,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { getOperationalDayName } from '../utils/dateUtils';
import { isPengumumanVisibleForSiswa } from '../utils/pengumumanHelper';
import { resolveStudentBiayaMutu } from '../utils/biayaMutuHelper';
import { fetchPublishedKisiKisiForSiswa } from '../utils/cbtKisiKisiHelper';
import { fetchStudentMergedNilai, groupStudentNilaiByMapel } from '../utils/nilaiHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

function DashboardSiswaSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Memuat ringkasan dashboard siswa"
      className="space-y-6"
    >
      <span className="sr-only">Memuat ringkasan dashboard siswa...</span>

      {/* Skeleton Kartu Identitas */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-3.5 w-32 bg-gray-200 rounded animate-pulse" />
          <div className="h-7 w-56 max-w-full bg-gray-200 rounded-lg animate-pulse" />
          <div className="h-3.5 w-64 max-w-full bg-gray-200 rounded animate-pulse" />
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="h-7 w-24 bg-gray-200 rounded-full animate-pulse" />
          <div className="h-7 w-32 bg-gray-200 rounded-full animate-pulse" />
        </div>
      </div>

      {/* Skeleton 3 Kartu Metrik */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[1, 2, 3].map((item) => (
          <div key={item} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-4 w-28 bg-gray-200 rounded animate-pulse" />
              <div className="w-10 h-10 bg-gray-200 rounded-xl animate-pulse" />
            </div>
            <div className="h-8 w-32 bg-gray-200 rounded-lg animate-pulse" />
            <div className="h-3.5 w-40 bg-gray-200 rounded animate-pulse" />
          </div>
        ))}
      </div>

      {/* Skeleton Jadwal & Pengumuman */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[1, 2].map((col) => (
          <div key={col} className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="h-4 w-40 bg-gray-200 rounded animate-pulse" />
              <div className="h-4 w-20 bg-gray-200 rounded animate-pulse" />
            </div>
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-14 bg-gray-200 rounded-xl animate-pulse" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DashboardSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const [userData, setUserData] = useState(null);
  const [pengumuman, setPengumuman] = useState([]);
  const [isLoadingPengumuman, setIsLoadingPengumuman] = useState(true);
  const [isLoadingMetrics, setIsLoadingMetrics] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [metrics, setMetrics] = useState({
    kehadiran: 0,
    tagihan: 0,
    jadwal: [],
    rataRata: 0,
  });

  const [activeExam, setActiveExam] = useState(null);
  const [publishedKisiList, setPublishedKisiList] = useState([]);

  const fetchDashboardData = useCallback(async (user) => {
    if (!user) return;
    setIsLoadingMetrics(true);
    setErrorMsg('');
    try {
      // 1. Fetch Presensi
      const targetNipd = user.nipd || user.nisn || user.nis;
      let kehadiranRate = 0;

      if (targetNipd) {
        let presensiQuery = supabase.from('presensi_siswa').select('status');
        if (user.nipd && user.nisn && user.nipd !== user.nisn) {
          presensiQuery = presensiQuery.or(`nipd.eq.${user.nipd},nipd.eq.${user.nisn}`);
        } else {
          presensiQuery = presensiQuery.eq('nipd', targetNipd);
        }

        const { data: presensi } = await presensiQuery;

        if (presensi && presensi.length > 0) {
          const hadir = presensi.filter((p) => {
            const s = (p.status || '').toLowerCase();
            return s.includes('hadir') || s.includes('terlambat') || s.includes('dispensasi') || s === 'h' || s === 't';
          }).length;
          kehadiranRate = Math.round((hadir / presensi.length) * 100);
        }
      }

      // 2. Fetch Jadwal Hari Ini & Info Kelas (pergantian hari pukul 18.00 WIB)
      const today = getOperationalDayName();

      let jadwalHariIni = [];
      let tingkatSiswa = 7;
      let kelasId = null;

      if (user.kelas) {
        const { data: dataKelasRes } = await supabase
          .from('data_kelas')
          .select('id, tingkat')
          .ilike('nama_kelas', user.kelas)
          .maybeSingle();

        if (dataKelasRes) {
          kelasId = dataKelasRes.id;
          if (dataKelasRes.tingkat) tingkatSiswa = dataKelasRes.tingkat;
        }

        if (!dataKelasRes?.tingkat) {
          const match = String(user.kelas).match(/\d+/);
          if (match) {
            tingkatSiswa = parseInt(match[0], 10);
          }
        }

        if (kelasId) {
          const { data: jadwal } = await supabase
            .from('jadwal_pelajaran')
            .select('jam_ke, waktu, is_istirahat, data_mapel(nama_mapel), data_guru(nama), master_jam(urutan, waktu_mulai, waktu_selesai)')
            .eq('hari', today)
            .or(`kelas_id.eq.${kelasId},is_istirahat.eq.true`);

          if (jadwal) {
            jadwal.sort((a, b) => (a.master_jam?.urutan || 999) - (b.master_jam?.urutan || 999));
            const top5 = jadwal.slice(0, 5);
            jadwalHariIni = top5.map((j) => ({
              jam_ke: j.jam_ke,
              waktu: j.master_jam?.waktu_mulai
                ? `${j.master_jam.waktu_mulai.substring(0, 5)} - ${j.master_jam.waktu_selesai?.substring(0, 5)}`
                : j.waktu,
              mapel: j.is_istirahat ? 'ISTIRAHAT' : (j.data_mapel?.nama_mapel || '-'),
              guru: j.is_istirahat ? '-' : (j.data_guru?.nama || '-'),
              is_istirahat: j.is_istirahat,
            }));
          }
        }
      }

      // 3. Kalkulasi Tagihan Aktif (Selaras Mobile App)
      let totalTagihan = 0;
      try {
        const semester = 'Tahunan';
        const now = new Date();
        const currentSchoolYear = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
        const defaultTahun = `${currentSchoolYear}/${currentSchoolYear + 1}`;
        const tahunPelajaran = user.tahun_ajaran || defaultTahun;

        const { data: bpmList } = await supabase
          .from('biaya_pengembangan_mutu')
          .select('data_anggaran, tipe_siswa, tahun_pelajaran, semester')
          .eq('semester', semester)
          .eq('tahun_pelajaran', tahunPelajaran);

        const { totalHarus1Tahun: totalBiaya } = resolveStudentBiayaMutu({
          siswa: user,
          allConfigs: bpmList || [],
          defaultTahun,
          tingkat: tingkatSiswa,
          forcedTahun: tahunPelajaran,
        });

        const { data: pemasukan } = await supabase
          .from('tb_pemasukan_siswa')
          .select('nominal')
          .eq('siswa_id', user.id)
          .eq('tahun_pelajaran', tahunPelajaran)
          .eq('semester', semester);

        const totalPemasukan = (pemasukan || []).reduce((sum, item) => sum + Number(item.nominal || 0), 0);

        const { data: saldo } = await supabase
          .from('tb_saldo_siswa')
          .select('saldo_sebelumnya, subsidi_pip')
          .eq('siswa_id', user.id)
          .eq('tahun_pelajaran', tahunPelajaran)
          .eq('semester', semester)
          .maybeSingle();

        const saldoSblm = Number(saldo?.saldo_sebelumnya || 0);
        const subsidi = Number(saldo?.subsidi_pip || 0);

        totalTagihan = totalBiaya - (totalPemasukan + saldoSblm + subsidi);
        if (totalTagihan < 0) totalTagihan = 0;
      } catch (errTagihan) {
        console.error('Error calculating tagihan:', errTagihan);
      }

      // 4. Fetch Rata-rata Nilai (gabungan nilai_siswa + hasil Ujian CBT selesai)
      let avgNilai = 0;
      try {
        const { rows: mergedNilaiRows } = await fetchStudentMergedNilai(supabase, {
          siswa: user,
          filterTahun: 'Semua',
          filterSemester: 'Semua',
        });
        const { rataRataKeseluruhan, countMapelWithScores } = groupStudentNilaiByMapel(mergedNilaiRows);
        avgNilai = countMapelWithScores > 0 ? rataRataKeseluruhan : 0;
      } catch (errNilai) {
        console.error('Error calculating rata-rata nilai:', errNilai);
      }

      setMetrics({
        kehadiran: kehadiranRate,
        tagihan: totalTagihan,
        jadwal: jadwalHariIni,
        rataRata: avgNilai,
      });
      setHasLoadedOnce(true);
    } catch (err) {
      console.error('Error fetching metrics:', err);
      setErrorMsg('Gagal memuat ringkasan data siswa. Periksa koneksi internet lalu coba muat ulang.');
    } finally {
      setIsLoadingMetrics(false);
    }
  }, []);

  const fetchPengumuman = useCallback(async (targetUser) => {
    setIsLoadingPengumuman(true);
    try {
      const { data, error } = await supabase
        .from('cms_pengumuman')
        .select('*')
        .eq('status', 'Aktif')
        .order('created_at', { ascending: false });

      if (error) throw error;
      const filtered = (data || []).filter((item) => isPengumumanVisibleForSiswa(item.target, targetUser)).slice(0, 5);
      setPengumuman(filtered);
    } catch (err) {
      console.error('Gagal memuat pengumuman:', err);
    } finally {
      setIsLoadingPengumuman(false);
    }
  }, []);

  const checkActiveCbt = useCallback(async (targetUser) => {
    try {
      const u = targetUser || (() => {
        const sessionStr = localStorage.getItem('user_siswa');
        return sessionStr ? JSON.parse(sessionStr) : null;
      })();
      if (!u) return;

      const { data: dbCheckSiswa } = await supabase
        .from('data_siswa')
        .select('status_keaktifan')
        .eq('id', u.id)
        .maybeSingle();

      if (!dbCheckSiswa || (dbCheckSiswa.status_keaktifan || '').trim().toLowerCase() !== 'aktif') {
        setActiveExam(null);
        return;
      }

      let kelasId = u.kelas_id;
      let tingkatSiswa = null;
      if (u.kelas) {
        const { data: kData } = await supabase.from('data_kelas').select('id, tingkat').ilike('nama_kelas', u.kelas).maybeSingle();
        if (kData) {
          kelasId = kData.id;
          if (kData.tingkat) tingkatSiswa = String(kData.tingkat);
        }
      }

      if (!tingkatSiswa && u.kelas) {
        const upper = u.kelas.toUpperCase().trim();
        if (upper.includes('VII') && !upper.includes('VIII')) tingkatSiswa = '7';
        else if (upper.includes('VIII')) tingkatSiswa = '8';
        else if (upper.includes('IX')) tingkatSiswa = '9';
        else {
          const m = upper.match(/\b([789])\b/);
          if (m) tingkatSiswa = m[1];
        }
      }

      fetchPublishedKisiKisiForSiswa(supabase, { tingkatSiswa, kelasId })
        .then((list) => setPublishedKisiList(list || []))
        .catch(() => setPublishedKisiList([]));

      let allocatedJadwalIds = [];
      if (u.id) {
        const { data: pRuangData } = await supabase
          .from('cbt_peserta_ruang')
          .select('jadwal_id')
          .eq('siswa_id', u.id);
        if (pRuangData && pRuangData.length > 0) {
          allocatedJadwalIds = pRuangData.map((p) => Number(p.jadwal_id)).filter(Boolean);
        }
      }

      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const todayStr = `${year}-${month}-${day}`;
      const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      let cbtQuery = supabase
        .from('cbt_jadwal_ujian')
        .select(`
          *,
          data_mapel(nama_mapel),
          data_ruang(nama_ruang),
          cbt_bank_soal(id, tingkat_kelas)
        `);

      if (allocatedJadwalIds.length > 0) {
        cbtQuery = cbtQuery.or(`id.in.(${allocatedJadwalIds.join(',')}),tanggal_ujian.eq.${todayStr}`);
      } else {
        cbtQuery = cbtQuery.eq('tanggal_ujian', todayStr);
        if (kelasId) {
          cbtQuery = cbtQuery.or(`kelas_id.eq.${kelasId},kelas_id.is.null`);
        } else {
          cbtQuery = cbtQuery.is('kelas_id', null);
        }
      }

      const { data: jadwals } = await cbtQuery;

      if (jadwals && jadwals.length > 0) {
        const active = jadwals.find((j) => {
          const isAllocated = allocatedJadwalIds.includes(Number(j.id));
          if (j.status === 'selesai' || j.status === 'dibatalkan') return false;
          const isToday = j.tanggal_ujian === todayStr;
          const mulai = j.jam_mulai?.slice(0, 5) || '00:00';
          const selesai = j.jam_selesai?.slice(0, 5) || '23:59';
          const inTime = isToday && (currentTime >= mulai && currentTime <= selesai);

          if (!inTime) return false;

          if (allocatedJadwalIds.length > 0) return isAllocated;

          const bTingkat = j.cbt_bank_soal?.tingkat_kelas;
          if (!bTingkat || bTingkat === 'Semua' || bTingkat === tingkatSiswa) return true;

          return false;
        });
        setActiveExam(active || null);
      } else {
        setActiveExam(null);
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  const loadAll = useCallback(
    async (sessionData) => {
      if (!sessionData) {
        setIsLoadingMetrics(false);
        setIsLoadingPengumuman(false);
        return;
      }
      let resolvedUser = sessionData;
      try {
        let query = supabase.from('data_siswa').select('*');
        if (sessionData.nipd) query = query.eq('nipd', sessionData.nipd);
        else if (sessionData.nisn) query = query.eq('nisn', sessionData.nisn);
        else if (sessionData.nama) query = query.eq('nama', sessionData.nama);
        else query = null;

        if (query) {
          const { data } = await query.maybeSingle();
          if (data) {
            resolvedUser = data;
            setUserData(data);
            localStorage.setItem('user_siswa', JSON.stringify(data));
          }
        }
      } catch (err) {
        console.error(err);
      }

      await Promise.all([
        fetchDashboardData(resolvedUser),
        fetchPengumuman(resolvedUser),
        checkActiveCbt(resolvedUser),
      ]);
    },
    [fetchDashboardData, fetchPengumuman, checkActiveCbt]
  );

  useEffect(() => {
    const sessionStr = localStorage.getItem('user_siswa');
    if (sessionStr) {
      try {
        const parsed = JSON.parse(sessionStr);
        setUserData(parsed);
        loadAll(parsed);
      } catch {
        setIsLoadingMetrics(false);
        setIsLoadingPengumuman(false);
      }
    } else {
      setIsLoadingMetrics(false);
      setIsLoadingPengumuman(false);
    }
  }, [loadAll]);

  const handleRefresh = () => {
    if (userData) {
      loadAll(userData);
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Selamat Pagi';
    if (hour < 15) return 'Selamat Siang';
    if (hour < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  };

  const formatDate = (dateString) => {
    try {
      const date = new Date(dateString);
      return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
    } catch {
      return '-';
    }
  };

  const formatRupiah = (number) => {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(number || 0);
  };

  const isInitialLoading = isLoadingMetrics && !hasLoadedOnce;
  const isRefreshing = (isLoadingMetrics || isLoadingPengumuman) && hasLoadedOnce;
  const todayDayName = getOperationalDayName();

  return (
    <div>
      {/* STICKY PAGE HEADER (Standar SKILL.md 4B: z-30 selalu di atas header tabel z-20) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <LayoutDashboard size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Dashboard Siswa
              </h2>
              <p className="text-xs sm:text-sm text-gray-600 mt-0.5 truncate">
                {getGreeting()} · {todayDayName}, {formatDate(new Date())}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isLoadingMetrics}
              aria-busy={isLoadingMetrics}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-primary text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
            >
              <RefreshCw
                size={14}
                className={isLoadingMetrics ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Memperbarui...' : 'Muat Ulang'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* ERROR STATE */}
      {errorMsg && (
        <div
          role="alert"
          className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-red-800 text-xs sm:text-sm">
            <AlertCircle size={18} className="text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Coba Lagi</span>
          </button>
        </div>
      )}

      {/* INITIAL LOADING SKELETON SHIMMER (Standar SKILL.md 4F) */}
      {isInitialLoading ? (
        <DashboardSiswaSkeleton />
      ) : (
        <div
          aria-busy={isRefreshing}
          className={`space-y-6 transition-opacity duration-200 ${
            isRefreshing ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          {/* KARTU IDENTITAS SISWA (Focal Navy #1E257F + High-Contrast #84D43F Badge) */}
          <section className="bg-primary rounded-2xl p-5 sm:p-6 text-white shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#E0E7FF]">Portal Siswa SIAKAD</p>
                <h3 className="text-xl sm:text-2xl font-bold text-white mt-1 tracking-tight truncate">
                  {userData?.nama || 'Siswa'}
                </h3>
                <p className="text-xs sm:text-sm text-[#E0E7FF] mt-1">
                  Pantau kehadiran, jadwal pelajaran, ujian CBT, nilai, dan tagihan kamu di satu tempat.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-secondary text-primary">
                  {userData?.kelas ? `Kelas ${userData.kelas}` : 'Siswa Aktif'}
                </span>
                {(userData?.nisn || userData?.nipd) && (
                  <span className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/15 text-white border border-white/25">
                    NISN: {userData?.nisn || userData?.nipd}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* BANNER UJIAN CBT AKTIF (Hanya muncul saat jadwal ujian sedang berlangsung) */}
          {activeExam && (
            <section
              role="status"
              aria-live="polite"
              className="p-5 bg-red-50 border-2 border-red-300 rounded-2xl shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
            >
              <div className="flex items-start sm:items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-red-100 border border-red-200 flex items-center justify-center shrink-0">
                  <Laptop size={22} className="text-red-700" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-700 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-bold text-red-700 uppercase tracking-wider">
                      Ujian CBT Sedang Berlangsung
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-red-900 mt-1 leading-tight">
                    {activeExam.data_mapel?.nama_mapel || activeExam.nama_ujian}
                  </h3>
                  <p className="text-xs text-red-800 mt-0.5">
                    Pukul {activeExam.jam_mulai?.slice(0, 5)} - {activeExam.jam_selesai?.slice(0, 5)} WIB · Ruang:{' '}
                    {activeExam.data_ruang?.nama_ruang || 'Lab CBT'}
                  </p>
                </div>
              </div>

              <Link
                to={`/cbt/ujian/${activeExam.id}`}
                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl transition shrink-0 inline-flex items-center gap-1.5 self-end sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
              >
                <span>Masuk Ruang Ujian</span>
                <ChevronRight size={15} aria-hidden="true" />
              </Link>
            </section>
          )}

          {/* 3 KARTU METRIK UTAMA (Kontras AA/AAA Terverifikasi, Interaktif ke Halaman Detail) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Card 1: Kehadiran */}
            <Link
              to="/presensi-saya"
              className="group bg-white rounded-2xl p-5 border border-gray-200 shadow-sm hover:border-primary/40 hover:shadow-md transition flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-600">Kehadiran Kamu</p>
                  <p className="text-3xl font-extrabold text-primary mt-1.5 tabular-nums">{metrics.kehadiran}%</p>
                </div>
                <div className="w-11 h-11 rounded-xl bg-primaryContainer text-primary flex items-center justify-center shrink-0">
                  <CalendarDays size={20} aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-gray-100 text-xs">
                <span className="text-gray-600">Sepanjang masa akademik</span>
                <span className="font-bold text-primary inline-flex items-center gap-0.5 group-hover:underline">
                  Detail <ChevronRight size={14} aria-hidden="true" />
                </span>
              </div>
            </Link>

            {/* Card 2: Tagihan Aktif */}
            <Link
              to="/tagihan-saya"
              className="group bg-white rounded-2xl p-5 border border-gray-200 shadow-sm hover:border-primary/40 hover:shadow-md transition flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-600">Tagihan Aktif</p>
                  <p
                    className={`text-2xl sm:text-3xl font-extrabold mt-1.5 tabular-nums truncate ${
                      metrics.tagihan > 0 ? 'text-amber-800' : 'text-emerald-700'
                    }`}
                    title={formatRupiah(metrics.tagihan)}
                  >
                    {formatRupiah(metrics.tagihan)}
                  </p>
                </div>
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                    metrics.tagihan > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {metrics.tagihan > 0 ? (
                    <Wallet size={20} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={20} aria-hidden="true" />
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-gray-100 text-xs">
                <span className="text-gray-600">
                  {metrics.tagihan > 0 ? 'Segera lakukan pembayaran' : 'Administrasi keuangan lunas'}
                </span>
                <span className="font-bold text-primary inline-flex items-center gap-0.5 group-hover:underline shrink-0">
                  Rincian <ChevronRight size={14} aria-hidden="true" />
                </span>
              </div>
            </Link>

            {/* Card 3: Rata-rata Nilai */}
            <Link
              to="/nilai-siswa"
              className="group bg-white rounded-2xl p-5 border border-gray-200 shadow-sm hover:border-primary/40 hover:shadow-md transition flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-600">Rata-rata Nilai</p>
                  <p className="text-3xl font-extrabold text-[#1A1818] mt-1.5 tabular-nums">{metrics.rataRata}</p>
                </div>
                <div className="w-11 h-11 rounded-xl bg-secondaryContainer text-[#166534] flex items-center justify-center shrink-0">
                  <Award size={20} aria-hidden="true" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-gray-100 text-xs">
                <span className="text-gray-600">Dari semua mata pelajaran</span>
                <span className="font-bold text-primary inline-flex items-center gap-0.5 group-hover:underline">
                  Lihat Nilai <ChevronRight size={14} aria-hidden="true" />
                </span>
              </div>
            </Link>
          </div>

          {/* PINTASAN AKADEMIK CBT & KISI-KISI */}
          <div
            className={`grid grid-cols-1 gap-4 ${
              publishedKisiList.length > 0 ? 'lg:grid-cols-2' : ''
            }`}
          >
            {/* Quick Access Jadwal & Ujian CBT */}
            <div className="p-4 sm:p-5 bg-white rounded-2xl border border-gray-200 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-primaryContainer text-primary flex items-center justify-center shrink-0">
                  <Laptop size={20} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-[#1A1818]">Ujian Berbasis Komputer (CBT)</h4>
                  <p className="text-xs text-gray-600 mt-0.5">
                    Lihat jadwal ujian, ruang ujian, dan nomor meja kamu.
                  </p>
                </div>
              </div>
              <Link
                to="/cbt/jadwal-siswa"
                className="px-4 py-2 bg-primary hover:bg-primary/90 text-white text-xs font-bold rounded-xl transition inline-flex items-center gap-1.5 shrink-0 self-end sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <span>Buka Jadwal CBT</span>
                <ChevronRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {/* Kartu Pintasan Kisi-Kisi Ujian (Hanya muncul bila ada kisi-kisi terbit) */}
            {publishedKisiList.length > 0 && (
              <div className="p-4 sm:p-5 bg-white rounded-2xl border border-indigo-200 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-primary text-secondary flex items-center justify-center shrink-0">
                    <ClipboardList size={20} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-primary">Kisi-Kisi Ujian Tersedia</h4>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-secondary text-primary">
                        {publishedKisiList.length} Mapel Siap
                      </span>
                    </div>
                    <p className="text-xs text-gray-600 truncate mt-0.5">
                      {publishedKisiList.slice(0, 4).map((k) => k.namaMapel).join(', ')}
                      {publishedKisiList.length > 4 ? ` +${publishedKisiList.length - 4} lainnya` : ''}
                    </p>
                  </div>
                </div>
                <Link
                  to="/cbt/kisi-kisi-siswa"
                  className="px-4 py-2 bg-primaryContainer hover:bg-primary text-primary hover:text-white text-xs font-bold rounded-xl transition inline-flex items-center gap-1.5 shrink-0 self-end sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <span>Buka Kisi-Kisi</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>

          {/* JADWAL HARI INI & PENGUMUMAN SEKOLAH */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Jadwal Kelas Hari Ini */}
            <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-gray-200">
                <h3 className="font-bold text-[#1A1818] text-sm sm:text-base flex items-center gap-2">
                  <Clock size={18} className="text-primary shrink-0" aria-hidden="true" />
                  <span>Jadwal Kelas Hari {todayDayName}</span>
                </h3>
                <Link
                  to="/jadwal-pelajaran-siswa"
                  className="text-xs font-bold text-primary hover:underline inline-flex items-center gap-0.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded"
                >
                  <span>Lihat Semua</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              </div>

              <div className="flex-1">
                {metrics.jadwal.length === 0 ? (
                  <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center px-4 py-8 bg-surface rounded-xl">
                    <CalendarDays size={26} className="text-gray-400 mb-2" aria-hidden="true" />
                    <p className="text-xs font-bold text-gray-700">Tidak ada jadwal pelajaran hari ini</p>
                    <p className="text-xs text-gray-600 mt-1">
                      Buka halaman jadwal untuk melihat susunan pelajaran sepekan.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {metrics.jadwal.map((j, idx) => (
                      <li
                        key={idx}
                        className={`flex items-center gap-3 py-3 first:pt-1 last:pb-0 ${
                          j.is_istirahat ? 'bg-amber-50/70 -mx-2 px-2 rounded-xl my-1' : ''
                        }`}
                      >
                        <div
                          className={`py-1.5 px-2.5 rounded-lg text-xs font-bold text-center w-28 shrink-0 tabular-nums ${
                            j.is_istirahat
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-primaryContainer text-primary'
                          }`}
                        >
                          {j.waktu}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4
                            className={`text-xs sm:text-sm font-bold truncate ${
                              j.is_istirahat ? 'text-amber-900' : 'text-[#1A1818]'
                            }`}
                          >
                            {j.mapel}
                          </h4>
                          <p className="text-xs text-gray-600 truncate">{j.guru}</p>
                        </div>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md shrink-0 ${
                            j.is_istirahat
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-surfaceVariant text-gray-700'
                          }`}
                        >
                          Ke-{j.jam_ke}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {/* Pengumuman Sekolah */}
            <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-gray-200">
                <h3 className="font-bold text-[#1A1818] text-sm sm:text-base flex items-center gap-2">
                  <Megaphone size={18} className="text-primary shrink-0" aria-hidden="true" />
                  <span>Pengumuman Sekolah</span>
                </h3>
                <Link
                  to="/pengumuman-siswa"
                  className="text-xs font-bold text-primary hover:underline inline-flex items-center gap-0.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded"
                >
                  <span>Lihat Semua</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              </div>

              <div className="flex-1 max-h-[320px] overflow-y-auto pr-1 scrollbar-custom">
                {isLoadingPengumuman ? (
                  <div role="status" aria-live="polite" className="space-y-3 py-1">
                    <span className="sr-only">Memuat pengumuman sekolah...</span>
                    {[1, 2, 3].map((row) => (
                      <div key={row} className="space-y-2 py-2 border-b border-gray-100 last:border-b-0">
                        <div className="flex items-center justify-between gap-3">
                          <div className="h-4 w-2/3 bg-gray-200 rounded animate-pulse" />
                          <div className="h-5 w-20 bg-gray-200 rounded-full animate-pulse" />
                        </div>
                        <div className="h-3.5 w-full bg-gray-200 rounded animate-pulse" />
                      </div>
                    ))}
                  </div>
                ) : pengumuman.length === 0 ? (
                  <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center px-4 py-8 bg-surface rounded-xl">
                    <Megaphone size={26} className="text-gray-400 mb-2" aria-hidden="true" />
                    <p className="text-xs font-bold text-gray-700">Belum ada pengumuman untuk kamu</p>
                    <p className="text-xs text-gray-600 mt-1">
                      Informasi resmi dan pengumuman dari sekolah akan tampil di sini.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {pengumuman.map((item) => (
                      <li key={item.id} className="py-3 first:pt-1 last:pb-0">
                        <div className="flex justify-between items-start gap-2.5">
                          <h4 className="font-bold text-primary text-xs sm:text-sm leading-snug">
                            {item.judul}
                          </h4>
                          <span className="text-[11px] font-bold text-[#166534] bg-secondaryContainer px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0">
                            {formatDate(item.created_at)}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 mt-1.5 whitespace-pre-line leading-relaxed">
                          {item.isi}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
