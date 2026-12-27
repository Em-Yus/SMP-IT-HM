import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import {
  ArrowLeft,
  BookOpen,
  Printer,
  RefreshCw,
  Calendar,
  Users,
  CheckSquare,
  Square,
  Info,
} from 'lucide-react';
import Swal from 'sweetalert2';
import KopSurat from '../components/KopSurat';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { getOperationalDate } from '../utils/dateUtils';
import {
  DEFAULT_PENGATURAN_HARI_PRESENSI,
  fetchPengaturanHariPresensi,
  checkHariLibur,
} from '../utils/presensiHariHelper';

const BULAN_NAMA = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const TANGGAL_LIST = Array.from({ length: 31 }, (_, i) => i + 1);

function getActiveTahunPelajaran() {
  const now = getOperationalDate();
  const y = now.getFullYear();
  const startYear = now.getMonth() >= 6 ? y : y - 1;
  return `${startYear}/${startYear + 1}`;
}

function getTahunPelajaranOptions() {
  const now = getOperationalDate();
  const y = now.getFullYear();
  const base = now.getMonth() >= 6 ? y : y - 1;
  return [
    `${base - 1}/${base}`,
    `${base}/${base + 1}`,
    `${base + 1}/${base + 2}`,
  ];
}

function formatJkShort(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.startsWith('l')) return 'L';
  if (s.startsWith('p')) return 'P';
  return '-';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export default function CetakPresensiMengaji() {
  const stickyHeaderRef = useStickyPageHeader();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const now = useMemo(() => getOperationalDate(), []);
  const initialKelasParam = searchParams.get('kelas') || 'semua';

  // Data state
  const [dataKelas, setDataKelas] = useState([]);
  const [dataSiswa, setDataSiswa] = useState([]);
  const [lembaga, setLembaga] = useState(null);
  const [kepalaSekolah, setKepalaSekolah] = useState({ nama: '', nip: '' });
  const [pengaturanHari, setPengaturanHari] = useState(DEFAULT_PENGATURAN_HARI_PRESENSI);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Print filter & options state
  const [selectedKelas, setSelectedKelas] = useState(initialKelasParam);
  const [periodeMode, setPeriodeMode] = useState('bulan'); // 'bulan' | 'semester'
  const [tahunPelajaran, setTahunPelajaran] = useState(getActiveTahunPelajaran);
  const [semester, setSemester] = useState(now.getMonth() >= 6 ? 'Ganjil' : 'Genap');
  const [selectedBulan, setSelectedBulan] = useState(now.getMonth() + 1); // 1-12
  const [selectedTahun, setSelectedTahun] = useState(now.getFullYear());
  const [includeCover, setIncludeCover] = useState(true);

  const tahunPelajaranOptions = useMemo(() => getTahunPelajaranOptions(), []);

  const fetchAllData = useCallback(async (silent = false) => {
    if (silent) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const [kelasRes, siswaRes, lembagaRes, jabatanRes, hariRes] = await Promise.all([
        supabase
          .from('data_kelas_mengaji')
          .select('*, data_ruang(nama_ruang)')
          .order('nama_kelas', { ascending: true }),
        supabase
          .from('data_siswa')
          .select('id, nipd, nama, jenis_kelamin, kelas, kelas_mengaji')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa')
          .order('nama', { ascending: true }),
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase
          .from('jabatan_guru')
          .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, data_guru(nama, nip, tanggal_keluar)'),
        fetchPengaturanHariPresensi(supabase),
      ]);

      if (kelasRes.error) throw kelasRes.error;
      if (siswaRes.error) throw siswaRes.error;

      setDataKelas(kelasRes.data || []);
      setDataSiswa(siswaRes.data || []);
      setLembaga(lembagaRes.data || null);
      setPengaturanHari(hariRes.data || DEFAULT_PENGATURAN_HARI_PRESENSI);

      // Resolve Kepala Sekolah otomatis dari jabatan_guru & data_lembaga
      const activeJabatan = (jabatanRes.data || []).filter((j) => !j.data_guru?.tanggal_keluar);
      const kepsekRow = activeJabatan.find((j) => {
        const allJ = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return allJ.includes('kepala sekolah') || allJ.includes('kepsek');
      });
      setKepalaSekolah({
        nama:
          kepsekRow?.data_guru?.nama ||
          lembagaRes.data?.kepala_sekolah ||
          lembagaRes.data?.nama_kepsek ||
          '',
        nip: kepsekRow?.data_guru?.nip || lembagaRes.data?.nip_kepsek || '',
      });
    } catch (err) {
      console.error('Error loading cetak presensi mengaji:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal mengambil data kelompok mengaji.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAllData(false);
  }, [fetchAllData]);

  // Kelompokkan santri per kelas_mengaji
  const siswaByKelas = useMemo(() => {
    const map = new Map();
    dataSiswa.forEach((s) => {
      const key = String(s.kelas_mengaji || '').trim();
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(s);
    });
    return map;
  }, [dataSiswa]);

  // Daftar kelompok yang akan dicetak
  const targetGroups = useMemo(() => {
    if (selectedKelas === 'semua') return dataKelas;
    return dataKelas.filter((k) => k.nama_kelas === selectedKelas);
  }, [dataKelas, selectedKelas]);

  // Daftar bulan [{ month: 1..12, year: YYYY, label: 'Juli 2026' }]
  const targetMonths = useMemo(() => {
    if (periodeMode === 'bulan') {
      return [
        {
          month: Number(selectedBulan),
          year: Number(selectedTahun),
          label: `${BULAN_NAMA[Number(selectedBulan) - 1]} ${selectedTahun}`,
        },
      ];
    }
    const [startStr, endStr] = String(tahunPelajaran).split('/');
    const startYear = Number(startStr) || now.getFullYear();
    const endYear = Number(endStr) || startYear + 1;

    if (semester === 'Ganjil') {
      return [7, 8, 9, 10, 11, 12].map((m) => ({
        month: m,
        year: startYear,
        label: `${BULAN_NAMA[m - 1]} ${startYear}`,
      }));
    }
    return [1, 2, 3, 4, 5, 6].map((m) => ({
      month: m,
      year: endYear,
      label: `${BULAN_NAMA[m - 1]} ${endYear}`,
    }));
  }, [periodeMode, selectedBulan, selectedTahun, tahunPelajaran, semester, now]);

  const totalPagesCount = useMemo(() => {
    const perGroup = (includeCover ? 1 : 0) + targetMonths.length;
    return targetGroups.length * perGroup;
  }, [targetGroups.length, targetMonths.length, includeCover]);

  const handlePrint = () => {
    if (targetGroups.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Tidak Ada Kelompok',
        text: 'Belum ada kelompok mengaji yang dapat dicetak.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    window.print();
  };

  // Helper info kalender per bulan (hari libur & jumlah hari)
  const getMonthCalendarMeta = useCallback(
    (year, month) => {
      const daysInMonth = new Date(year, month, 0).getDate();
      const dayStates = {};
      const specialHolidays = [];

      for (let d = 1; d <= 31; d += 1) {
        if (d > daysInMonth) {
          dayStates[d] = { exists: false, isLibur: false, alasan: '' };
        } else {
          const iso = `${year}-${pad2(month)}-${pad2(d)}`;
          const check = checkHariLibur(iso, pengaturanHari);
          dayStates[d] = { exists: true, isLibur: check.isLibur, alasan: check.alasan };
          if (check.isLibur && check.tipe === 'tanggal_merah') {
            specialHolidays.push(`${d} ${BULAN_NAMA[month - 1]}: ${check.alasan}`);
          }
        }
      }
      return { daysInMonth, dayStates, specialHolidays };
    },
    [pengaturanHari]
  );

  const periodeLabelRingkas =
    periodeMode === 'bulan'
      ? `${BULAN_NAMA[Number(selectedBulan) - 1]} ${selectedTahun}`
      : `Semester ${semester} TP ${tahunPelajaran}`;

  return (
    <div className="pb-[42px] print:p-0 print:m-0">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <button
              type="button"
              onClick={() => navigate('/kelas-mengaji')}
              className="w-10 h-10 rounded-[10px] bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-primary flex items-center justify-center shrink-0 transition cursor-pointer"
              title="Kembali ke Kelas Mengaji"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <BookOpen size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Cetak Buku Presensi Mengaji
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Blangko buku presensi A4 Landscape pegangan guru ngaji (hari libur otomatis berwarna merah).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-[10px] shrink-0">
            <button
              type="button"
              onClick={() => fetchAllData(true)}
              disabled={isLoading || isRefreshing}
              className="bg-white border border-gray-200 text-gray-700 px-[16px] py-[10px] rounded-[10px] font-bold hover:bg-gray-50 hover:text-primary transition flex items-center gap-[6px] text-xs cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={isLoading || targetGroups.length === 0}
              className="bg-primary hover:bg-primary/90 text-white px-[16px] py-[10px] rounded-[10px] font-bold shadow-sm transition flex items-center gap-[6px] text-xs cursor-pointer disabled:opacity-50"
            >
              <Printer size={14} />
              <span>Cetak Buku ({totalPagesCount} Hal)</span>
            </button>
          </div>
        </div>
      </header>

      {/* Print CSS A4 Landscape */}
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 8mm 10mm;
          }
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .presensi-print-page {
            break-after: page;
            page-break-after: always;
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            max-width: none !important;
          }
          .presensi-print-page:last-child {
            break-after: auto;
            page-break-after: auto;
          }
        }
      `}</style>

      {/* Golden Ratio Split Workspace (38.2% Controls : 61.8% Preview) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.618fr] gap-[26px] items-start print:block">
        {/* KIRI (38.2%): Panel Pengaturan Cetak */}
        <aside className="space-y-[16px] lg:sticky lg:top-[104px] print:hidden">
          <div className="bg-white rounded-[16px] p-[26px] shadow-sm border border-gray-200 space-y-[16px]">
            <div className="flex items-center gap-[10px] pb-[10px] border-b border-gray-100">
              <div className="w-[34px] h-[34px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Calendar size={16} />
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-gray-900">Pengaturan Buku Presensi</h3>
                <p className="text-[12px] text-gray-500">Pilih kelompok &amp; periode cetak A4 Landscape</p>
              </div>
            </div>

            {/* Kelompok Mengaji */}
            <div>
              <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                Kelompok Mengaji
              </label>
              <select
                value={selectedKelas}
                onChange={(e) => setSelectedKelas(e.target.value)}
                className="w-full px-[12px] py-[10px] bg-gray-50 border border-gray-200 rounded-[10px] text-[13px] font-semibold text-gray-800 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
              >
                <option value="semua">Semua Kelompok ({dataKelas.length} Kelompok)</option>
                {dataKelas.map((k) => (
                  <option key={k.id || k.nama_kelas} value={k.nama_kelas}>
                    {k.nama_kelas} — {k.guru_pengajar || 'Belum ada pengajar'} (
                    {(siswaByKelas.get(k.nama_kelas) || []).length} Santri)
                  </option>
                ))}
              </select>
            </div>

            {/* Mode Periode */}
            <div>
              <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                Periode Cetak
              </label>
              <div className="grid grid-cols-2 gap-[10px]">
                <button
                  type="button"
                  onClick={() => setPeriodeMode('bulan')}
                  className={`px-[12px] py-[10px] rounded-[10px] text-[13px] font-semibold border transition cursor-pointer ${
                    periodeMode === 'bulan'
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  Per 1 Bulan
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodeMode('semester')}
                  className={`px-[12px] py-[10px] rounded-[10px] text-[13px] font-semibold border transition cursor-pointer ${
                    periodeMode === 'semester'
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  1 Semester (6 Bln)
                </button>
              </div>
            </div>

            {/* Tahun Pelajaran */}
            <div>
              <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                Tahun Pelajaran
              </label>
              <select
                value={tahunPelajaran}
                onChange={(e) => setTahunPelajaran(e.target.value)}
                className="w-full px-[12px] py-[10px] bg-gray-50 border border-gray-200 rounded-[10px] text-[13px] font-semibold text-gray-800 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
              >
                {tahunPelajaranOptions.map((tp) => (
                  <option key={tp} value={tp}>
                    TP {tp}
                  </option>
                ))}
              </select>
            </div>

            {periodeMode === 'bulan' ? (
              <div className="grid grid-cols-2 gap-[10px]">
                <div>
                  <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                    Bulan
                  </label>
                  <select
                    value={selectedBulan}
                    onChange={(e) => setSelectedBulan(Number(e.target.value))}
                    className="w-full px-[12px] py-[10px] bg-gray-50 border border-gray-200 rounded-[10px] text-[13px] font-semibold text-gray-800 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                  >
                    {BULAN_NAMA.map((nama, idx) => (
                      <option key={nama} value={idx + 1}>
                        {nama}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                    Tahun
                  </label>
                  <input
                    type="number"
                    value={selectedTahun}
                    onChange={(e) => setSelectedTahun(Number(e.target.value) || now.getFullYear())}
                    className="w-full px-[12px] py-[10px] bg-gray-50 border border-gray-200 rounded-[10px] text-[13px] font-semibold text-gray-800 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none tabular-nums"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-[13px] font-semibold text-gray-700 mb-[6px]">
                  Semester
                </label>
                <select
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="w-full px-[12px] py-[10px] bg-gray-50 border border-gray-200 rounded-[10px] text-[13px] font-semibold text-gray-800 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                >
                  <option value="Ganjil">Semester Ganjil (Juli – Desember)</option>
                  <option value="Genap">Semester Genap (Januari – Juni)</option>
                </select>
              </div>
            )}

            {/* Opsi Cover Buku */}
            <button
              type="button"
              onClick={() => setIncludeCover((v) => !v)}
              className="w-full flex items-center gap-[10px] p-[12px] rounded-[10px] border border-gray-200 bg-gray-50/70 hover:bg-gray-50 text-left transition cursor-pointer"
            >
              {includeCover ? (
                <CheckSquare size={18} className="text-primary shrink-0" />
              ) : (
                <Square size={18} className="text-gray-400 shrink-0" />
              )}
              <div>
                <span className="block text-[13px] font-semibold text-gray-800">
                  Sertakan Halaman Cover Buku
                </span>
                <span className="block text-[11px] text-gray-500">
                  Tambahkan sampul depan buku presensi pada setiap kelompok
                </span>
              </div>
            </button>
          </div>

          {/* Info Penandatangan & Hari Libur */}
          <div className="bg-white rounded-[16px] p-[16px] shadow-sm border border-gray-200 space-y-[10px] text-[13px]">
            <div className="flex items-start gap-[10px]">
              <Info size={16} className="text-primary shrink-0 mt-0.5" />
              <div className="text-gray-600 leading-[21px]">
                <p className="font-semibold text-gray-800">Penandaan Hari Libur Otomatis</p>
                <p className="text-[12px] mt-[2px]">
                  Kolom tanggal yang berstatus libur di <strong>Master Jam &amp; Hari Presensi</strong>{' '}
                  otomatis diwarnai <span className="inline-block px-1.5 py-0.5 rounded bg-red-200 text-red-900 font-semibold text-[11px]">Merah</span>.
                </p>
              </div>
            </div>
            <div className="pt-[10px] border-t border-gray-100 text-[12px] text-gray-600 space-y-[4px]">
              <div className="flex justify-between">
                <span>Kepala Sekolah:</span>
                <span className="font-semibold text-gray-800 text-right">
                  {kepalaSekolah.nama || '-'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Estimasi Cetak:</span>
                <span className="font-semibold text-primary tabular-nums">
                  {targetGroups.length} Kelompok • {totalPagesCount} Halaman A4 Landscape
                </span>
              </div>
            </div>
          </div>
        </aside>

        {/* KANAN (61.8%): Live Preview & Area Cetak */}
        <section className="space-y-[26px] min-w-0 print:space-y-0">
          {isLoading ? (
            <div className="bg-white rounded-[16px] p-[26px] border border-gray-200 animate-pulse space-y-[16px]">
              <div className="h-8 w-64 bg-gray-200 rounded-[10px]" />
              <div className="h-[420px] bg-gray-100 rounded-[10px]" />
            </div>
          ) : targetGroups.length === 0 ? (
            <div className="bg-white rounded-[16px] p-[42px] border border-gray-200 text-center text-gray-500">
              <Users size={36} className="mx-auto text-gray-300 mb-[10px]" />
              <p className="font-semibold text-gray-700">Belum ada kelompok mengaji</p>
              <p className="text-[13px] mt-[4px]">
                Silakan tambahkan kelompok mengaji terlebih dahulu di halaman Kelas Mengaji.
              </p>
            </div>
          ) : (
            targetGroups.map((group) => {
              const members = siswaByKelas.get(group.nama_kelas) || [];
              const countL = members.filter((m) => formatJkShort(m.jenis_kelamin) === 'L').length;
              const countP = members.filter((m) => formatJkShort(m.jenis_kelamin) === 'P').length;

              return (
                <div key={group.id || group.nama_kelas} className="space-y-[26px] print:space-y-0">
                  {/* OPSIONAL: HALAMAN COVER BUKU PRESENSI */}
                  {includeCover && (
                    <div className="presensi-print-page bg-white rounded-[16px] shadow-sm border border-gray-200 p-[26px] print:p-0">
                      <div className="border-[3px] border-double border-primary/80 rounded-[12px] p-[26px] sm:p-[42px] min-h-[480px] print:min-h-[185mm] flex flex-col justify-between text-center">
                        <div className="space-y-[10px]">
                          {lembaga?.logo_url && (
                            <img
                              src={lembaga.logo_url}
                              alt="Logo Lembaga"
                              className="w-20 h-20 object-contain mx-auto mb-[10px]"
                            />
                          )}
                          <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-gray-600">
                            {lembaga?.nama_yayasan || 'YAYASAN PENDIDIKAN ISLAM'}
                          </p>
                          <h1 className="text-[22px] sm:text-[26px] font-extrabold uppercase tracking-wide text-primary">
                            {lembaga?.nama_sekolah || 'SMP IT HIDAYATUL MUBTADI-IEN'}
                          </h1>
                          {lembaga?.alamat && (
                            <p className="text-[12px] text-gray-600 max-w-xl mx-auto">
                              {lembaga.alamat}
                            </p>
                          )}
                        </div>

                        <div className="my-[26px] py-[26px] border-y-2 border-primary/20 space-y-[10px]">
                          <p className="text-[12px] font-bold uppercase tracking-[0.25em] text-gray-500">
                            BUKU PEGANGAN GURU MENGAJI
                          </p>
                          <h2 className="text-[26px] sm:text-[32px] font-black uppercase tracking-tight text-gray-900">
                            BUKU PRESENSI KEGIATAN MENGAJI
                          </h2>
                          <div className="inline-block mt-[6px] px-[20px] py-[8px] rounded-full bg-primary text-white text-[16px] font-bold">
                            Kelompok: {group.nama_kelas}
                          </div>
                        </div>

                        <div className="max-w-lg mx-auto w-full text-left bg-gray-50 border border-gray-200 rounded-[12px] p-[16px] text-[13px] space-y-[6px]">
                          <div className="grid grid-cols-[140px_10px_1fr]">
                            <span className="font-semibold text-gray-600">Guru Pengajar</span>
                            <span>:</span>
                            <span className="font-bold text-gray-900">
                              {group.guru_pengajar || '-'}
                            </span>
                          </div>
                          <div className="grid grid-cols-[140px_10px_1fr]">
                            <span className="font-semibold text-gray-600">Ruang Mengaji</span>
                            <span>:</span>
                            <span className="font-bold text-gray-900">
                              {group.data_ruang?.nama_ruang || '-'}
                            </span>
                          </div>
                          <div className="grid grid-cols-[140px_10px_1fr]">
                            <span className="font-semibold text-gray-600">Jumlah Santri</span>
                            <span>:</span>
                            <span className="font-bold text-gray-900">
                              {members.length} Santri (L: {countL}, P: {countP})
                            </span>
                          </div>
                          <div className="grid grid-cols-[140px_10px_1fr]">
                            <span className="font-semibold text-gray-600">Periode</span>
                            <span>:</span>
                            <span className="font-bold text-gray-900">{periodeLabelRingkas}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* LEMBAR PRESENSI PER BULAN (A4 LANDSCAPE) */}
                  {targetMonths.map((mObj) => {
                    const { dayStates, specialHolidays } = getMonthCalendarMeta(
                      mObj.year,
                      mObj.month
                    );

                    return (
                      <div
                        key={`${group.nama_kelas}-${mObj.year}-${mObj.month}`}
                        className="presensi-print-page bg-white rounded-[16px] shadow-sm border border-gray-200 p-[20px] print:p-0 overflow-x-auto"
                      >
                        <div className="min-w-[920px] print:min-w-0 text-gray-900">
                          {/* Kop Surat Ringkas */}
                          <div className="mb-2">
                            <KopSurat compact />
                          </div>

                          {/* Judul Lembar */}
                          <div className="text-center mb-3">
                            <h3 className="text-[14px] font-extrabold uppercase tracking-wide text-black">
                              DAFTAR HADIR SANTRI KEGIATAN MENGAJI
                            </h3>
                            <p className="text-[11px] font-semibold text-gray-700">
                              TAHUN PELAJARAN {tahunPelajaran} • BULAN {mObj.label.toUpperCase()}
                            </p>
                          </div>

                          {/* Meta Info Kelompok */}
                          <div className="flex justify-between items-start text-[11px] mb-2 gap-4">
                            <div className="space-y-0.5">
                              <div>
                                <span className="inline-block w-28 font-semibold">Kelompok Ngaji</span>
                                <span>: </span>
                                <span className="font-bold">{group.nama_kelas}</span>
                              </div>
                              <div>
                                <span className="inline-block w-28 font-semibold">Guru Pengajar</span>
                                <span>: </span>
                                <span className="font-bold">{group.guru_pengajar || '-'}</span>
                              </div>
                            </div>
                            <div className="space-y-0.5 text-right">
                              <div>
                                <span className="font-semibold">Ruang: </span>
                                <span className="font-bold">
                                  {group.data_ruang?.nama_ruang || '-'}
                                </span>
                              </div>
                              <div>
                                <span className="font-semibold">Jumlah Santri: </span>
                                <span className="font-bold">
                                  {members.length} (L: {countL} / P: {countP})
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Tabel Grid Presensi 1-31 + H/S/I/A */}
                          <table className="w-full border-collapse border border-black text-[10px]">
                            <thead>
                              <tr className="bg-gray-100">
                                <th
                                  rowSpan={2}
                                  className="border border-black px-1 py-1 text-center w-[26px]"
                                >
                                  No
                                </th>
                                <th
                                  rowSpan={2}
                                  className="border border-black px-2 py-1 text-left min-w-[155px]"
                                >
                                  Nama Santri
                                </th>
                                <th
                                  rowSpan={2}
                                  className="border border-black px-1 py-1 text-center w-[26px]"
                                >
                                  L/P
                                </th>
                                <th
                                  rowSpan={2}
                                  className="border border-black px-1 py-1 text-center w-[46px]"
                                >
                                  Kelas
                                </th>
                                <th
                                  colSpan={31}
                                  className="border border-black px-1 py-0.5 text-center font-bold uppercase"
                                >
                                  Tanggal ({mObj.label})
                                </th>
                                <th
                                  colSpan={4}
                                  className="border border-black px-1 py-0.5 text-center font-bold uppercase"
                                >
                                  Jumlah
                                </th>
                              </tr>
                              <tr className="bg-gray-100">
                                {TANGGAL_LIST.map((d) => {
                                  const st = dayStates[d];
                                  const cellBg = !st.exists
                                    ? 'bg-gray-300 text-gray-500'
                                    : st.isLibur
                                      ? 'bg-red-500 text-white font-bold'
                                      : '';
                                  return (
                                    <th
                                      key={d}
                                      title={st.alasan || undefined}
                                      className={`border border-black px-0 py-0.5 text-center w-[19px] tabular-nums ${cellBg}`}
                                    >
                                      {d}
                                    </th>
                                  );
                                })}
                                <th className="border border-black px-0.5 py-0.5 text-center w-[22px] font-bold">
                                  H
                                </th>
                                <th className="border border-black px-0.5 py-0.5 text-center w-[22px] font-bold">
                                  S
                                </th>
                                <th className="border border-black px-0.5 py-0.5 text-center w-[22px] font-bold">
                                  I
                                </th>
                                <th className="border border-black px-0.5 py-0.5 text-center w-[22px] font-bold">
                                  A
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {members.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={39}
                                    className="border border-black px-3 py-6 text-center italic text-gray-500"
                                  >
                                    Belum ada santri aktif pada kelompok ini.
                                  </td>
                                </tr>
                              ) : (
                                members.map((santri, idx) => (
                                  <tr key={santri.id || idx}>
                                    <td className="border border-black px-1 py-1 text-center tabular-nums">
                                      {idx + 1}
                                    </td>
                                    <td className="border border-black px-1.5 py-1 font-medium whitespace-nowrap">
                                      {santri.nama}
                                    </td>
                                    <td className="border border-black px-1 py-1 text-center">
                                      {formatJkShort(santri.jenis_kelamin)}
                                    </td>
                                    <td className="border border-black px-1 py-1 text-center whitespace-nowrap">
                                      {santri.kelas || '-'}
                                    </td>
                                    {TANGGAL_LIST.map((d) => {
                                      const st = dayStates[d];
                                      const cellBg = !st.exists
                                        ? 'bg-gray-200'
                                        : st.isLibur
                                          ? 'bg-red-200'
                                          : '';
                                      return (
                                        <td
                                          key={d}
                                          className={`border border-black p-0 h-[19px] ${cellBg}`}
                                        />
                                      );
                                    })}
                                    <td className="border border-black p-0" />
                                    <td className="border border-black p-0" />
                                    <td className="border border-black p-0" />
                                    <td className="border border-black p-0" />
                                  </tr>
                                ))
                              )}
                            </tbody>
                            <tfoot>
                              <tr className="bg-gray-50 font-bold">
                                <td colSpan={4} className="border border-black px-2 py-1 text-left">
                                  Jumlah: L = {countL}, P = {countP}, Total = {members.length}
                                </td>
                                {TANGGAL_LIST.map((d) => {
                                  const st = dayStates[d];
                                  const cellBg = !st.exists
                                    ? 'bg-gray-200'
                                    : st.isLibur
                                      ? 'bg-red-200'
                                      : '';
                                  return <td key={d} className={`border border-black ${cellBg}`} />;
                                })}
                                <td className="border border-black" />
                                <td className="border border-black" />
                                <td className="border border-black" />
                                <td className="border border-black" />
                              </tr>
                            </tfoot>
                          </table>

                          {/* Keterangan */}
                          <div className="mt-1.5 flex flex-wrap justify-between items-start gap-2 text-[9px] text-gray-700">
                            <div>
                              <strong>Keterangan:</strong> H = Hadir, S = Sakit, I = Izin, A = Alpa,{' '}
                              <span className="inline-block px-1 bg-red-200 border border-red-400 text-red-900 font-semibold">
                                Kolom Merah
                              </span>{' '}
                              = Hari Libur (Master Presensi).
                            </div>
                            {specialHolidays.length > 0 && (
                              <div className="text-red-700 font-medium">
                                Libur Khusus: {specialHolidays.join(' • ')}
                              </div>
                            )}
                          </div>

                          {/* Tanda Tangan */}
                          <div className="mt-4 grid grid-cols-2 gap-8 text-[11px] px-4">
                            <div>
                              <p>Mengetahui,</p>
                              <p className="font-semibold">Kepala Sekolah</p>
                              <div className="h-14" />
                              <p className="font-bold underline">
                                {kepalaSekolah.nama || '........................................'}
                              </p>
                              {kepalaSekolah.nip && (
                                <p className="text-[10px]">NIP/NIY. {kepalaSekolah.nip}</p>
                              )}
                            </div>
                            <div className="text-right">
                              <p>
                                {lembaga?.kabupaten || lembaga?.kota || '........................'},{' '}
                                .................................. {mObj.year}
                              </p>
                              <p className="font-semibold">Guru Pengajar Mengaji</p>
                              <div className="h-14" />
                              <p className="font-bold underline">
                                {group.guru_pengajar || '........................................'}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
}
