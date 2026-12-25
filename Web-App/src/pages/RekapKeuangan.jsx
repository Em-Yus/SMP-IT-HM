import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import { resolveStudentBiayaMutu } from '../utils/biayaMutuHelper';
import * as XLSX from 'xlsx';
import {
  PieChart,
  ArrowUpRight,
  ArrowDownLeft,
  Wallet,
  Printer,
  RefreshCw,
  Search,
  Download,
  Users,
  CheckCircle2,
  AlertCircle,
  Scale,
  Calendar,
} from 'lucide-react';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

const ACADEMIC_MONTHS = [
  { num: 7, label: 'Juli' },
  { num: 8, label: 'Agustus' },
  { num: 9, label: 'September' },
  { num: 10, label: 'Oktober' },
  { num: 11, label: 'November' },
  { num: 12, label: 'Desember' },
  { num: 1, label: 'Januari' },
  { num: 2, label: 'Februari' },
  { num: 3, label: 'Maret' },
  { num: 4, label: 'April' },
  { num: 5, label: 'Mei' },
  { num: 6, label: 'Juni' },
];

function buildTahunPelajaranOptions(currentYear) {
  const startBase = 2023;
  const endBase = currentYear + 1;
  const list = [];
  for (let y = startBase; y <= endBase; y++) {
    list.push(`${y}/${y + 1}`);
  }
  return list;
}

function toLocalYmd(dateObj) {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(
    dateObj.getDate()
  ).padStart(2, '0')}`;
}

function formatIdDate(ymd, shortMonth = false) {
  if (!ymd) return '-';
  const parts = String(ymd).slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: shortMonth ? 'short' : 'long',
    year: 'numeric',
  });
}

export default function RekapKeuangan() {
  const stickyHeaderRef = useStickyPageHeader();
  const [allPemasukanSiswaYear, setAllPemasukanSiswaYear] = useState([]);
  const [allPemasukanLainYear, setAllPemasukanLainYear] = useState([]);
  const [allPengeluaranYear, setAllPengeluaranYear] = useState([]);

  // Data untuk Tab 3: Realisasi Tagihan & Tunggakan Siswa
  const [siswaAktifList, setSiswaAktifList] = useState([]);
  const [kelasList, setKelasList] = useState([]);
  const [biayaConfigs, setBiayaConfigs] = useState([]);
  const [saldoSiswaList, setSaldoSiswaList] = useState([]);

  // Identitas Lembaga & Penandatangan (Kepala Sekolah + Bendahara)
  const [dataLembaga, setDataLembaga] = useState(null);
  const [kepsekInfo, setKepsekInfo] = useState({ nama: '', nip: '-' });
  const [bendaharaInfo, setBendaharaInfo] = useState({ nama: '', nip: '-' });
  const [isLoading, setIsLoading] = useState(true);

  // Periode Tunggal yang Saling Mengunci (Anti-Kontradiksi)
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const defaultTahun =
    today.getMonth() >= 6 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const tahunOptions = useMemo(() => buildTahunPelajaranOptions(currentYear), [currentYear]);

  const [tahunPelajaranFilter, setTahunPelajaranFilter] = useState(defaultTahun);
  const [periodMode, setPeriodMode] = useState('bulanan'); // 'bulanan' | 'ganjil' | 'genap' | 'tahunan' | 'hari_ini' | 'kustom'
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [customStartDate, setCustomStartDate] = useState(
    toLocalYmd(new Date(today.getFullYear(), today.getMonth(), 1))
  );
  const [customEndDate, setCustomEndDate] = useState(
    toLocalYmd(new Date(today.getFullYear(), today.getMonth() + 1, 0))
  );

  // Filter Transaksi & Tab View
  const [filterType, setFilterType] = useState('semua'); // 'semua' | 'siswa' | 'lainnya' | 'pengeluaran'
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('arus_kas'); // 'arus_kas' | 'kategori' | 'tagihan'

  // Single source of truth untuk rentang tanggal, label periode, dan persentase target tagihan
  const resolvedPeriod = useMemo(() => {
    const parts = String(tahunPelajaranFilter || defaultTahun).split('/');
    const y1 = parseInt(parts[0], 10) || currentYear;
    const y2 = parseInt(parts[1], 10) || y1 + 1;

    if (periodMode === 'hari_ini') {
      const now = new Date();
      const todayStr = toLocalYmd(now);
      const isGanjilToday = now.getMonth() >= 6;
      return {
        startDate: todayStr,
        endDate: todayStr,
        label: `Hari Ini (${formatIdDate(todayStr)})`,
        rangeText: formatIdDate(todayStr, true),
        semesterTagihan: isGanjilToday ? 'Semester Ganjil' : 'Semester Genap',
        targetPersen: isGanjilToday ? 0.5 : 1.0,
        fileTag: `Harian_${todayStr}`,
      };
    }

    if (periodMode === 'bulanan') {
      const mObj = ACADEMIC_MONTHS.find((m) => m.num === Number(selectedMonth)) || ACADEMIC_MONTHS[0];
      const targetYear = mObj.num >= 7 ? y1 : y2;
      const lastDay = new Date(targetYear, mObj.num, 0).getDate();
      const startStr = `${targetYear}-${String(mObj.num).padStart(2, '0')}-01`;
      const endStr = `${targetYear}-${String(mObj.num).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      const isGanjil = mObj.num >= 7;
      return {
        startDate: startStr,
        endDate: endStr,
        label: `Bulan ${mObj.label} ${targetYear}`,
        rangeText: `${formatIdDate(startStr, true)} – ${formatIdDate(endStr, true)}`,
        semesterTagihan: isGanjil ? 'Semester Ganjil' : 'Semester Genap',
        targetPersen: isGanjil ? 0.5 : 1.0,
        fileTag: `${mObj.label}_${targetYear}`,
      };
    }

    if (periodMode === 'ganjil') {
      const startStr = `${y1}-07-01`;
      const endStr = `${y1}-12-31`;
      return {
        startDate: startStr,
        endDate: endStr,
        label: `Semester Ganjil (Juli – Desember ${y1})`,
        rangeText: `${formatIdDate(startStr, true)} – ${formatIdDate(endStr, true)}`,
        semesterTagihan: 'Semester Ganjil',
        targetPersen: 0.5,
        fileTag: `Semester_Ganjil`,
      };
    }

    if (periodMode === 'genap') {
      const startStr = `${y2}-01-01`;
      const endStr = `${y2}-06-30`;
      return {
        startDate: startStr,
        endDate: endStr,
        label: `Semester Genap (Januari – Juni ${y2})`,
        rangeText: `${formatIdDate(startStr, true)} – ${formatIdDate(endStr, true)}`,
        semesterTagihan: 'Semester Genap',
        targetPersen: 1.0,
        fileTag: `Semester_Genap`,
      };
    }

    if (periodMode === 'tahunan') {
      const startStr = `${y1}-07-01`;
      const endStr = `${y2}-06-30`;
      return {
        startDate: startStr,
        endDate: endStr,
        label: `1 Tahun Pelajaran (Juli ${y1} – Juni ${y2})`,
        rangeText: `${formatIdDate(startStr, true)} – ${formatIdDate(endStr, true)}`,
        semesterTagihan: '1 Tahun Pelajaran',
        targetPersen: 1.0,
        fileTag: `Tahunan`,
      };
    }

    // Mode 'kustom'
    const safeStart = customStartDate || `${y1}-07-01`;
    const safeEnd = customEndDate || `${y2}-06-30`;
    const endMonth = parseInt(safeEnd.split('-')[1], 10) || 12;
    const isGanjilRange = safeEnd.startsWith(String(y1)) && endMonth >= 7;
    return {
      startDate: safeStart,
      endDate: safeEnd,
      label: `${formatIdDate(safeStart)} s/d ${formatIdDate(safeEnd)}`,
      rangeText: `${formatIdDate(safeStart, true)} – ${formatIdDate(safeEnd, true)}`,
      semesterTagihan: isGanjilRange ? 'Semester Ganjil' : '1 Tahun Pelajaran',
      targetPersen: isGanjilRange ? 0.5 : 1.0,
      fileTag: `${safeStart}_sd_${safeEnd}`,
    };
  }, [tahunPelajaranFilter, periodMode, selectedMonth, customStartDate, customEndDate, defaultTahun, currentYear]);

  const { startDate, endDate } = resolvedPeriod;

  const monthOptionsForTp = useMemo(() => {
    const parts = String(tahunPelajaranFilter || defaultTahun).split('/');
    const y1 = parseInt(parts[0], 10) || currentYear;
    const y2 = parseInt(parts[1], 10) || y1 + 1;
    return ACADEMIC_MONTHS.map((m) => ({
      num: m.num,
      label: `${m.label} ${m.num >= 7 ? y1 : y2}`,
    }));
  }, [tahunPelajaranFilter, defaultTahun, currentYear]);

  const handleTahunChange = (nextTp) => {
    setTahunPelajaranFilter(nextTp);
    if (periodMode === 'hari_ini' && nextTp !== defaultTahun) {
      setPeriodMode('bulanan');
    }
    if (periodMode === 'kustom') {
      const parts = String(nextTp).split('/');
      const y1 = parseInt(parts[0], 10) || currentYear;
      const y2 = parseInt(parts[1], 10) || y1 + 1;
      setCustomStartDate(`${y1}-07-01`);
      setCustomEndDate(`${y2}-06-30`);
    }
  };

  const handlePeriodModeChange = (nextMode) => {
    setPeriodMode(nextMode);
    if (nextMode === 'hari_ini' && tahunPelajaranFilter !== defaultTahun) {
      setTahunPelajaranFilter(defaultTahun);
    }
    if (nextMode === 'kustom') {
      const parts = String(tahunPelajaranFilter || defaultTahun).split('/');
      const y1 = parseInt(parts[0], 10) || currentYear;
      const y2 = parseInt(parts[1], 10) || y1 + 1;
      const minDate = `${y1}-07-01`;
      const maxDate = `${y2}-06-30`;
      if (customStartDate < minDate || customStartDate > maxDate) {
        setCustomStartDate(minDate);
        setCustomEndDate(maxDate);
      }
    }
  };

  useEffect(() => {
    const fetchMetadata = async () => {
      try {
        const [lembagaRes, jabatanRes, kelasRes] = await Promise.all([
          supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
          supabase
            .from('jabatan_guru')
            .select(
              'guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, data_guru(nama, nip, tanggal_keluar)'
            ),
          supabase.from('data_kelas').select('id, nama_kelas, tingkat').order('nama_kelas', { ascending: true }),
        ]);

        const lembaga = lembagaRes.data || null;
        if (lembaga) setDataLembaga(lembaga);
        if (kelasRes.data) setKelasList(kelasRes.data);

        const activeJabatan = (jabatanRes.data || []).filter((j) => !j.data_guru?.tanggal_keluar);

        const kepsekRow = activeJabatan.find((j) => {
          const allJ = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return allJ.includes('kepala sekolah') || allJ.includes('kepsek');
        });
        setKepsekInfo({
          nama: lembaga?.kepala_sekolah || lembaga?.nama_kepsek || kepsekRow?.data_guru?.nama || '',
          nip: lembaga?.nip_kepsek || kepsekRow?.data_guru?.nip || '-',
        });

        const bendaharaSekolahRow =
          activeJabatan.find((j) => {
            const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r) => String(r).toLowerCase());
            return roles.some((r) => r.includes('bendahara sekolah'));
          }) ||
          activeJabatan.find((j) => {
            const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r) => String(r).toLowerCase());
            return roles.some((r) => r.includes('bendahara') && !r.includes('bos') && !r.includes('panitia'));
          }) ||
          activeJabatan.find((j) => {
            const allJ = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return allJ.includes('bendahara');
          });
        setBendaharaInfo({
          nama: bendaharaSekolahRow?.data_guru?.nama || '',
          nip: bendaharaSekolahRow?.data_guru?.nip || '-',
        });
      } catch (err) {
        console.error('Error fetch metadata RekapKeuangan:', err);
      }
    };
    fetchMetadata();
  }, []);

  const fetchAllFinanceData = async () => {
    setIsLoading(true);
    try {
      // Catatan penting arsitektur SMP IT HM:
      // - tb_pemasukan_siswa.tahun_pelajaran & tb_saldo_siswa.tahun_pelajaran menyimpan TAHUN ANGKATAN MASUK SISWA
      //   (Kelas IX = 2024/2025, Kelas VIII = 2025/2026, Kelas VII = 2026/2027), BUKAN tahun transaksi berjalan!
      // - Maka tb_pemasukan_siswa & tb_saldo_siswa diambil seluruhnya lalu:
      //   1) Untuk Buku Kas Umum & Saldo Awal -> difilter murni berdasarkan TANGGAL transaksi dalam TP terpilih.
      //   2) Untuk Tab Realisasi Tagihan -> dicocokkan dengan siswa.tahun_ajaran (angkatan), 100% identik TagihanSiswa.
      const [resSiswa, resLain, resKeluar, resDaftarSiswa, resBiaya, resSaldo] = await Promise.allSettled([
        supabase
          .from('tb_pemasukan_siswa')
          .select('id, siswa_id, tanggal, nominal, tahun_pelajaran, semester, data_siswa (nipd, nama, kelas, tahun_ajaran)'),
        supabase
          .from('tb_pemasukan_lainnya')
          .select('*')
          .eq('tahun_pelajaran', tahunPelajaranFilter),
        supabase
          .from('tb_pengeluaran')
          .select('*')
          .eq('tahun_pelajaran', tahunPelajaranFilter),
        supabase
          .from('data_siswa')
          .select('id, nama, nipd, kelas, status_siswa, status_keaktifan, tahun_ajaran, tanggal_masuk')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa')
          .order('kelas', { ascending: true })
          .order('nama', { ascending: true }),
        supabase
          .from('biaya_pengembangan_mutu')
          .select('data_anggaran, tipe_siswa, tahun_pelajaran, semester')
          .eq('semester', 'Tahunan'),
        supabase
          .from('tb_saldo_siswa')
          .select('siswa_id, saldo_sebelumnya, subsidi_pip, tahun_pelajaran, semester'),
      ]);

      setAllPemasukanSiswaYear(
        resSiswa.status === 'fulfilled' && !resSiswa.value.error ? resSiswa.value.data || [] : []
      );
      setAllPemasukanLainYear(
        resLain.status === 'fulfilled' && !resLain.value.error ? resLain.value.data || [] : []
      );
      setAllPengeluaranYear(
        resKeluar.status === 'fulfilled' && !resKeluar.value.error ? resKeluar.value.data || [] : []
      );
      const rawSiswa =
        resDaftarSiswa.status === 'fulfilled' && !resDaftarSiswa.value.error
          ? resDaftarSiswa.value.data || []
          : [];
      setSiswaAktifList(
        rawSiswa.filter((s) => String(s.status_siswa || '').trim().toLowerCase() !== 'cabang')
      );
      setBiayaConfigs(
        resBiaya.status === 'fulfilled' && !resBiaya.value.error ? resBiaya.value.data || [] : []
      );
      setSaldoSiswaList(
        resSaldo.status === 'fulfilled' && !resSaldo.value.error ? resSaldo.value.data || [] : []
      );
    } catch (err) {
      console.error('Error fetching rekap keuangan:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAllFinanceData();
  }, [tahunPelajaranFilter]);

  // Pemisahan transaksi: Sebelum Periode dalam TP terpilih (Saldo Awal) vs Dalam Periode (startDate..endDate)
  const {
    saldoAwal,
    dataPemasukanSiswa,
    dataPemasukanLainnya,
    dataPengeluaran,
  } = useMemo(() => {
    const tpParts = String(tahunPelajaranFilter || defaultTahun).split('/');
    const tpY1 = parseInt(tpParts[0], 10) || currentYear;
    const tpY2 = parseInt(tpParts[1], 10) || tpY1 + 1;
    const tpStartBound = `${tpY1}-07-01`;
    const tpEndBound = `${tpY2}-06-30`;

    const inRange = (tgl) => {
      if (!tgl) return false;
      const d = String(tgl).slice(0, 10);
      return (!startDate || d >= startDate) && (!endDate || d <= endDate);
    };
    const beforeStartInTp = (tgl) => {
      if (!tgl || !startDate) return false;
      const d = String(tgl).slice(0, 10);
      return d >= tpStartBound && d <= tpEndBound && d < startDate;
    };

    const masukSiswaSebelum = allPemasukanSiswaYear
      .filter((i) => beforeStartInTp(i.tanggal))
      .reduce((s, i) => s + (Number(i.nominal) || 0), 0);
    const masukLainSebelum = allPemasukanLainYear
      .filter((i) => beforeStartInTp(i.tanggal))
      .reduce((s, i) => s + (Number(i.nominal) || 0), 0);
    const keluarSebelum = allPengeluaranYear
      .filter((i) => beforeStartInTp(i.tanggal))
      .reduce((s, i) => s + (Number(i.nominal) || 0), 0);

    return {
      saldoAwal: masukSiswaSebelum + masukLainSebelum - keluarSebelum,
      dataPemasukanSiswa: allPemasukanSiswaYear.filter((i) => inRange(i.tanggal)),
      dataPemasukanLainnya: allPemasukanLainYear.filter((i) => inRange(i.tanggal)),
      dataPengeluaran: allPengeluaranYear.filter((i) => inRange(i.tanggal)),
    };
  }, [allPemasukanSiswaYear, allPemasukanLainYear, allPengeluaranYear, startDate, endDate, tahunPelajaranFilter, defaultTahun, currentYear]);

  // Totals Periode
  const totalSiswa = useMemo(
    () => dataPemasukanSiswa.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0),
    [dataPemasukanSiswa]
  );
  const totalLainnya = useMemo(
    () => dataPemasukanLainnya.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0),
    [dataPemasukanLainnya]
  );
  const totalPemasukan = totalSiswa + totalLainnya;
  const totalPengeluaran = useMemo(
    () => dataPengeluaran.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0),
    [dataPengeluaran]
  );
  const selisihPeriode = totalPemasukan - totalPengeluaran;
  const saldoKas = saldoAwal + selisihPeriode;

  // Breakdown per kategori pengeluaran
  const pengeluaranPerKategori = useMemo(() => {
    const map = {};
    dataPengeluaran.forEach((item) => {
      const k = item.kategori || 'Lainnya';
      map[k] = (map[k] || 0) + (Number(item.nominal) || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [dataPengeluaran]);

  // Breakdown per sumber pemasukan
  const pemasukanPerSumber = useMemo(() => {
    const map = {};
    if (totalSiswa > 0) {
      map['Pembayaran Tagihan Siswa'] = totalSiswa;
    }
    dataPemasukanLainnya.forEach((item) => {
      const k = item.sumber_dana || 'Lainnya';
      map[k] = (map[k] || 0) + (Number(item.nominal) || 0);
    });
    if (Object.keys(map).length === 0) {
      map['Pembayaran Tagihan Siswa'] = 0;
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [totalSiswa, dataPemasukanLainnya]);

  // Combined timeline of cash flow (Buku Kas Umum)
  const unifiedTransactions = useMemo(() => {
    const list = [];

    dataPemasukanSiswa.forEach((s) => {
      list.push({
        id: `siswa_${s.id}`,
        tanggal: s.tanggal,
        tipe: 'masuk',
        sumber: 'siswa',
        kategori: 'Setoran Siswa',
        pihak: s.data_siswa?.nama
          ? `${s.data_siswa.nama} (${s.data_siswa.kelas || '-'}${s.data_siswa.nipd ? ` • ${s.data_siswa.nipd}` : ''})`
          : 'Siswa',
        keterangan: 'Pembayaran Tagihan / Pengembangan Mutu Siswa',
        nominal: Number(s.nominal) || 0,
      });
    });

    dataPemasukanLainnya.forEach((l) => {
      list.push({
        id: `lain_${l.id}`,
        tanggal: l.tanggal,
        tipe: 'masuk',
        sumber: 'lainnya',
        kategori: l.sumber_dana || 'Pemasukan Lainnya',
        pihak: l.sumber_dana || 'BOS / Donatur / Yayasan',
        keterangan: l.keterangan || '-',
        nominal: Number(l.nominal) || 0,
      });
    });

    dataPengeluaran.forEach((k) => {
      list.push({
        id: `keluar_${k.id}`,
        tanggal: k.tanggal,
        tipe: 'keluar',
        sumber: 'pengeluaran',
        kategori: k.kategori || 'Pengeluaran',
        pihak: k.penerima || 'Vendor / Pihak Ketiga',
        keterangan: k.keterangan || '-',
        nominal: Number(k.nominal) || 0,
      });
    });

    list.sort((a, b) => new Date(b.tanggal).getTime() - new Date(a.tanggal).getTime());

    return list.filter((item) => {
      if (filterType === 'siswa' && item.sumber !== 'siswa') return false;
      if (filterType === 'lainnya' && item.sumber !== 'lainnya') return false;
      if (filterType === 'pengeluaran' && item.tipe !== 'keluar') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const ket = item.keterangan.toLowerCase();
        const pih = item.pihak.toLowerCase();
        const kat = item.kategori.toLowerCase();
        if (!ket.includes(q) && !pih.includes(q) && !kat.includes(q)) return false;
      }
      return true;
    });
  }, [dataPemasukanSiswa, dataPemasukanLainnya, dataPengeluaran, filterType, searchQuery]);

  const filteredNominalTotal = useMemo(
    () =>
      unifiedTransactions.reduce(
        (sum, tx) => sum + (tx.tipe === 'masuk' ? tx.nominal : -tx.nominal),
        0
      ),
    [unifiedTransactions]
  );

  // Tab 3: Rekap Realisasi Tagihan & Tunggakan Siswa per Kelas
  const tagihanSummary = useMemo(() => {
    const resolveTingkat = (namaKelas = '') => {
      const kObj = kelasList.find(
        (k) => String(k.nama_kelas || '').trim().toLowerCase() === String(namaKelas || '').trim().toLowerCase()
      );
      if (kObj?.tingkat) return Number(kObj.tingkat);
      const u = String(namaKelas || '').toUpperCase();
      if (u.includes('IX') || u.includes('9')) return 9;
      if (u.includes('VIII') || u.includes('8')) return 8;
      return 7;
    };

    const targetPersen = resolvedPeriod.targetPersen;

    // Indeks pemasukan & saldo per (siswa_id + tahun_pelajaran angkatan) — identik 100% dengan TagihanSiswa
    const masukPerSiswaCohort = {};
    allPemasukanSiswaYear.forEach((p) => {
      const key = `${Number(p.siswa_id)}_${p.tahun_pelajaran || ''}`;
      masukPerSiswaCohort[key] = (masukPerSiswaCohort[key] || 0) + (Number(p.nominal) || 0);
    });

    const saldoPerSiswaCohort = {};
    saldoSiswaList.forEach((sl) => {
      const key = `${Number(sl.siswa_id)}_${sl.tahun_pelajaran || ''}`;
      saldoPerSiswaCohort[key] =
        (saldoPerSiswaCohort[key] || 0) +
        (Number(sl.saldo_sebelumnya) || 0) +
        (Number(sl.subsidi_pip) || 0);
    });

    const classMap = {};
    let grandSiswa = 0;
    let grandTarget = 0;
    let grandTerbayar = 0;
    let grandTunggakan = 0;
    let grandLunas = 0;
    let grandBelumLunas = 0;
    let grandBelumBayar = 0;

    siswaAktifList.forEach((siswa) => {
      const kelasNama = siswa.kelas || 'Tanpa Kelas';
      const tingkat = resolveTingkat(kelasNama);
      const tahunSiswa = siswa.tahun_ajaran || defaultTahun;

      const { totalHarus1Tahun } = resolveStudentBiayaMutu({
        siswa,
        allConfigs: biayaConfigs,
        defaultTahun,
        tingkat,
        forcedTahun: tahunSiswa,
      });

      const targetWajib = Math.round(totalHarus1Tahun * targetPersen);
      const cohortKey = `${Number(siswa.id)}_${tahunSiswa}`;
      const totalTerbayar = (masukPerSiswaCohort[cohortKey] || 0) + (saldoPerSiswaCohort[cohortKey] || 0);
      const sisaTunggakan = Math.max(0, targetWajib - totalTerbayar);

      let status = 'belum_bayar';
      if (totalTerbayar <= 0) {
        status = 'belum_bayar';
      } else if (targetWajib > 0 && totalTerbayar >= targetWajib) {
        status = 'lunas';
      } else if (targetWajib === 0 && totalTerbayar > 0) {
        status = 'lunas';
      } else {
        status = 'belum_lunas';
      }

      if (!classMap[kelasNama]) {
        classMap[kelasNama] = {
          kelas: kelasNama,
          jumlahSiswa: 0,
          target: 0,
          terbayar: 0,
          tunggakan: 0,
          lunas: 0,
          belumLunas: 0,
          belumBayar: 0,
        };
      }

      const c = classMap[kelasNama];
      c.jumlahSiswa += 1;
      c.target += targetWajib;
      c.terbayar += totalTerbayar;
      c.tunggakan += sisaTunggakan;
      if (status === 'lunas') c.lunas += 1;
      else if (status === 'belum_lunas') c.belumLunas += 1;
      else c.belumBayar += 1;

      grandSiswa += 1;
      grandTarget += targetWajib;
      grandTerbayar += totalTerbayar;
      grandTunggakan += sisaTunggakan;
      if (status === 'lunas') grandLunas += 1;
      else if (status === 'belum_lunas') grandBelumLunas += 1;
      else grandBelumBayar += 1;
    });

    const perKelas = Object.values(classMap).sort((a, b) =>
      String(a.kelas).localeCompare(String(b.kelas), 'id', { numeric: true })
    );

    const persenRealisasi =
      grandTarget > 0 ? Math.min(100, Math.round((grandTerbayar / grandTarget) * 100)) : 0;

    return {
      perKelas,
      grandSiswa,
      grandTarget,
      grandTerbayar,
      grandTunggakan,
      grandLunas,
      grandBelumLunas,
      grandBelumBayar,
      persenRealisasi,
    };
  }, [siswaAktifList, kelasList, biayaConfigs, allPemasukanSiswaYear, saldoSiswaList, tahunPelajaranFilter, resolvedPeriod.targetPersen]);

  const handlePrint = () => {
    window.print();
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const sheetRingkasan = [
      ['LAPORAN REKAPITULASI KEUANGAN SEKOLAH'],
      [dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'],
      [`Tahun Pelajaran: ${tahunPelajaranFilter} | Periode: ${resolvedPeriod.label}`],
      [`Rentang Tanggal: ${startDate} s/d ${endDate}`],
      [],
      ['RINGKASAN BUKU KAS UMUM', 'NOMINAL (Rp)'],
      ['Saldo Awal (Sebelum Periode)', saldoAwal],
      ['Pemasukan Setoran Siswa', totalSiswa],
      ['Pemasukan Dana Lainnya (BOS/Donatur/Yayasan)', totalLainnya],
      ['Total Pemasukan Periode', totalPemasukan],
      ['Total Pengeluaran Periode', totalPengeluaran],
      ['Surplus / (Defisit) Periode', selisihPeriode],
      ['Saldo Akhir Kas Bersih', saldoKas],
      [],
      ['RINCIAN SUMBER PEMASUKAN', 'NOMINAL (Rp)'],
      ...pemasukanPerSumber.map(([sumber, nom]) => [sumber, nom]),
      [],
      ['RINCIAN POS PENGELUARAN', 'NOMINAL (Rp)'],
      ...(pengeluaranPerKategori.length > 0
        ? pengeluaranPerKategori.map(([kat, nom]) => [kat, nom])
        : [['Belum ada pengeluaran', 0]]),
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(sheetRingkasan);
    ws1['!cols'] = [{ wch: 45 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, ws1, 'Ringkasan Kas');

    const sheetBku = [
      ['No', 'Tanggal', 'Arus', 'Kategori / Pos', 'Pihak', 'Keterangan', 'Masuk (Rp)', 'Keluar (Rp)'],
      ...unifiedTransactions.map((tx, idx) => [
        idx + 1,
        tx.tanggal,
        tx.tipe === 'masuk' ? 'MASUK' : 'KELUAR',
        tx.kategori,
        tx.pihak,
        tx.keterangan,
        tx.tipe === 'masuk' ? tx.nominal : 0,
        tx.tipe === 'keluar' ? tx.nominal : 0,
      ]),
    ];
    const ws2 = XLSX.utils.aoa_to_sheet(sheetBku);
    ws2['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 10 },
      { wch: 24 },
      { wch: 34 },
      { wch: 36 },
      { wch: 16 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, ws2, 'Buku Kas Umum');

    const sheetTagihan = [
      [
        'No',
        'Kelas',
        'Jumlah Siswa',
        'Lunas',
        'Belum Lunas',
        'Belum Bayar',
        `Target Tagihan (${resolvedPeriod.semesterTagihan}) (Rp)`,
        'Total Terbayar (Rp)',
        'Sisa Tunggakan (Rp)',
        'Realisasi (%)',
      ],
      ...tagihanSummary.perKelas.map((c, idx) => [
        idx + 1,
        c.kelas,
        c.jumlahSiswa,
        c.lunas,
        c.belumLunas,
        c.belumBayar,
        c.target,
        c.terbayar,
        c.tunggakan,
        c.target > 0 ? Math.min(100, Math.round((c.terbayar / c.target) * 100)) : 0,
      ]),
      [
        '',
        'TOTAL KESELURUHAN',
        tagihanSummary.grandSiswa,
        tagihanSummary.grandLunas,
        tagihanSummary.grandBelumLunas,
        tagihanSummary.grandBelumBayar,
        tagihanSummary.grandTarget,
        tagihanSummary.grandTerbayar,
        tagihanSummary.grandTunggakan,
        tagihanSummary.persenRealisasi,
      ],
    ];
    const ws3 = XLSX.utils.aoa_to_sheet(sheetTagihan);
    ws3['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 14 },
      { wch: 10 },
      { wch: 13 },
      { wch: 13 },
      { wch: 24 },
      { wch: 20 },
      { wch: 20 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, ws3, 'Realisasi Tagihan');

    const safeTp = tahunPelajaranFilter.replace('/', '-');
    XLSX.writeFile(wb, `Laporan_Keuangan_SMPITHM_${safeTp}_${resolvedPeriod.fileTag}.xlsx`);
  };

  const reportTitle =
    filterType === 'siswa'
      ? 'LAPORAN REKAPITULASI SETORAN PEMBAYARAN SISWA'
      : filterType === 'pengeluaran'
      ? 'LAPORAN RINCIAN PENGELUARAN SEKOLAH'
      : filterType === 'lainnya'
      ? 'LAPORAN PEMASUKAN DANA LAINNYA'
      : 'LAPORAN REKAPITULASI KEUANGAN SEKOLAH';

  const kotaCetak = dataLembaga?.kabupaten || 'Subang';
  const schoolNameDisplay = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';
  const schoolAddressDisplay =
    dataLembaga?.alamat || 'Dusun Sukaseneng RT 025 RW 010 Desa Compreng Kec. Compreng Kab. Subang';

  return (
    <div className="space-y-[26px] print:bg-white print:p-0">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <PieChart size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Laporan &amp; Rekap Keuangan
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Pusat laporan Buku Kas Umum, setoran siswa, pengeluaran, dan realisasi tagihan untuk Kepala Sekolah &amp; Bendahara.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={fetchAllFinanceData}
              disabled={isLoading}
              className="bg-white border border-gray-200 text-gray-700 px-3.5 py-2 rounded-xl font-bold shadow-xs hover:bg-gray-50 transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              onClick={handleExportExcel}
              disabled={isLoading}
              className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-4 py-2.5 rounded-[10px] font-bold transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <Download size={14} /> Ekspor Excel
            </button>
            <button
              onClick={handlePrint}
              className="bg-primary hover:bg-primary/90 text-white px-4 py-2.5 rounded-[10px] font-bold shadow-sm transition flex items-center gap-1.5 text-xs"
            >
              <Printer size={14} /> Cetak Laporan Resmi
            </button>
          </div>
        </div>
      </header>

      {/* NON-PRINTABLE CONTENT */}
      <div className="print:hidden mb-6">

        {/* 4 Main KPI Cards (Saldo Awal, Pemasukan, Pengeluaran, Saldo Akhir) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                  Saldo Awal Periode
                </span>
                <span className="text-xl font-black text-slate-800 mt-1 block">
                  Rp {saldoAwal.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="w-10 h-10 bg-slate-100 text-slate-600 rounded-xl flex items-center justify-center">
                <Scale size={20} />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-gray-100 text-[11px] text-gray-500 font-medium">
              Akumulasi kas sebelum {formatIdDate(startDate, true)}
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-emerald-100 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block">
                  Pemasukan Periode
                </span>
                <span className="text-xl font-black text-emerald-600 mt-1 block">
                  Rp {totalPemasukan.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center">
                <ArrowDownLeft size={20} />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500 font-medium">
              <span>Siswa: Rp {totalSiswa.toLocaleString('id-ID')}</span>
              <span>Lain: Rp {totalLainnya.toLocaleString('id-ID')}</span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-rose-100 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider block">
                  Pengeluaran Periode
                </span>
                <span className="text-xl font-black text-rose-600 mt-1 block">
                  Rp {totalPengeluaran.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="w-10 h-10 bg-rose-50 text-rose-600 rounded-xl flex items-center justify-center">
                <ArrowUpRight size={20} />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500 font-medium">
              <span>{dataPengeluaran.length} transaksi keluar</span>
              <span className="text-rose-600 font-bold">Dana Keluar</span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-primary/25 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-bold text-primary uppercase tracking-wider block">
                  Saldo Akhir Kas
                </span>
                <span className={`text-xl font-black mt-1 block ${saldoKas >= 0 ? 'text-primary' : 'text-rose-600'}`}>
                  Rp {saldoKas.toLocaleString('id-ID')}
                </span>
              </div>
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  saldoKas >= 0 ? 'bg-blue-50 text-primary' : 'bg-rose-50 text-rose-600'
                }`}
              >
                <Wallet size={20} />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between text-[11px] font-semibold">
              <span className="text-gray-500">Status Kas:</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                  saldoKas >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                }`}
              >
                {saldoKas >= 0 ? 'SURPLUS (AMAN)' : 'DEFISIT'}
              </span>
            </div>
          </div>
        </div>

        {/* BARIS 1: FILTER PERIODE TERPADU (Hanya 2-3 Kontrol Dinamis, Anti-Kontradiksi) */}
        <div className="bg-white p-4 rounded-2xl shadow-xs border border-gray-200/80 mb-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              {/* Kontrol 1: Tahun Pelajaran */}
              <div>
                <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                  Tahun Pelajaran
                </label>
                <select
                  value={tahunPelajaranFilter}
                  onChange={(e) => handleTahunChange(e.target.value)}
                  className="text-xs font-bold text-gray-800 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer"
                >
                  {tahunOptions.map((tp) => (
                    <option key={tp} value={tp}>
                      TP {tp}
                    </option>
                  ))}
                </select>
              </div>

              {/* Kontrol 2: Jenis Periode */}
              <div>
                <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                  Jenis Periode
                </label>
                <select
                  value={periodMode}
                  onChange={(e) => handlePeriodModeChange(e.target.value)}
                  className="text-xs font-bold text-primary bg-blue-50/70 border border-blue-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer"
                >
                  <option value="bulanan">Bulanan</option>
                  <option value="ganjil">Semester Ganjil</option>
                  <option value="genap">Semester Genap</option>
                  <option value="tahunan">1 Tahun Pelajaran</option>
                  <option value="hari_ini">Hari Ini</option>
                  <option value="kustom">Tanggal Kustom</option>
                </select>
              </div>

              {/* Kontrol 3 (Dinamis): Muncul HANYA sesuai Jenis Periode */}
              {periodMode === 'bulanan' && (
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Pilih Bulan
                  </label>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="text-xs font-bold text-gray-800 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer"
                  >
                    {monthOptionsForTp.map((m) => (
                      <option key={m.num} value={m.num}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {periodMode === 'kustom' && (
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Rentang Tanggal
                  </label>
                  <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5">
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="bg-transparent text-xs font-semibold text-gray-700 outline-none cursor-pointer"
                    />
                    <span className="text-xs text-gray-400 font-bold">s/d</span>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="bg-transparent text-xs font-semibold text-gray-700 outline-none cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Badge Ringkasan Periode Aktif (Menjelaskan rentang tanggal & target tagihan secara transparan) */}
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
              <Calendar size={14} className="text-primary shrink-0" />
              <span>
                Periode aktif: <strong className="text-primary">{resolvedPeriod.label}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* BARIS 2: NAVIGASI TAB LAPORAN TERPISAH (Lega & Fokus) */}
        <div className="flex flex-wrap items-center gap-2 mb-5">
          <button
            onClick={() => setActiveTab('arus_kas')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
              activeTab === 'arus_kas'
                ? 'bg-primary text-white border-primary shadow-sm'
                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            1. Buku Kas Umum
          </button>
          <button
            onClick={() => setActiveTab('kategori')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
              activeTab === 'kategori'
                ? 'bg-primary text-white border-primary shadow-sm'
                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            2. Pos Anggaran
          </button>
          <button
            onClick={() => setActiveTab('tagihan')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
              activeTab === 'tagihan'
                ? 'bg-primary text-white border-primary shadow-sm'
                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            3. Realisasi Tagihan per Kelas
          </button>
        </div>

        {/* Tab 1: Buku Kas Umum */}
        {activeTab === 'arus_kas' && (
          <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden">
            <div className="p-4 border-b border-gray-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setFilterType('semua')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    filterType === 'semua' ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  Semua ({dataPemasukanSiswa.length + dataPemasukanLainnya.length + dataPengeluaran.length})
                </button>
                <button
                  onClick={() => setFilterType('siswa')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    filterType === 'siswa'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  Setoran Siswa ({dataPemasukanSiswa.length})
                </button>
                <button
                  onClick={() => setFilterType('lainnya')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    filterType === 'lainnya'
                      ? 'bg-teal-600 text-white'
                      : 'bg-teal-50 text-teal-700 hover:bg-teal-100'
                  }`}
                >
                  Pemasukan Lainnya ({dataPemasukanLainnya.length})
                </button>
                <button
                  onClick={() => setFilterType('pengeluaran')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    filterType === 'pengeluaran'
                      ? 'bg-rose-600 text-white'
                      : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                  }`}
                >
                  Pengeluaran ({dataPengeluaran.length})
                </button>
              </div>

              <div className="relative w-full md:w-64">
                <Search size={14} className="absolute left-3 top-2.5 text-gray-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama siswa / keterangan..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>

            <div className="overflow-clip">
              <table className="w-full border-separate border-spacing-0 text-xs">
                <thead className="sticky-page-thead bg-primary text-white">
                  <tr>
                    <th className="py-3 px-3 w-10 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">#</th>
                    <th className="py-3 px-3 w-28 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Tanggal</th>
                    <th className="py-3 px-3 w-28 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Arus</th>
                    <th className="py-3 px-3 w-36 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Kategori / Pos</th>
                    <th className="py-3 px-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Pihak / Keterangan</th>
                    <th className="py-3 px-3 text-right w-36 font-bold uppercase tracking-wider border-b border-indigo-900/40">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {isLoading ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <tr key={i}>
                        <td className="py-3 px-3 text-center"><div className="h-4 w-5 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                        <td className="py-3 px-3"><div className="h-4 w-20 bg-gray-200 rounded animate-pulse" /></td>
                        <td className="py-3 px-3 text-center"><div className="h-5 w-16 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                        <td className="py-3 px-3"><div className="h-4 w-28 bg-gray-200 rounded animate-pulse" /></td>
                        <td className="py-3 px-3"><div className="h-4 w-44 bg-gray-200 rounded animate-pulse" /></td>
                        <td className="py-3 px-3"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse ml-auto" /></td>
                      </tr>
                    ))
                  ) : unifiedTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-gray-400">
                        Tidak ada transaksi keuangan pada periode {resolvedPeriod.label}.
                      </td>
                    </tr>
                  ) : (
                    unifiedTransactions.map((tx, idx) => {
                      const isMasuk = tx.tipe === 'masuk';
                      return (
                        <tr key={tx.id || idx} className="hover:bg-gray-50/80 transition">
                          <td className="py-2.5 px-3 text-center font-bold text-gray-400">{idx + 1}</td>
                          <td className="py-2.5 px-3 text-gray-600 font-medium whitespace-nowrap">
                            {formatIdDate(tx.tanggal, true)}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase whitespace-nowrap ${
                                isMasuk
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200'
                              }`}
                            >
                              {isMasuk ? '+ Masuk' : '- Keluar'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-gray-700 whitespace-nowrap">
                            {tx.kategori}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-bold text-gray-800 block text-xs">{tx.pihak}</span>
                            <span className="text-gray-500 font-medium text-[11px]">{tx.keterangan}</span>
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-black whitespace-nowrap ${
                              isMasuk ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {isMasuk ? '+' : '-'} Rp {(tx.nominal || 0).toLocaleString('id-ID')}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-4 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs">
              <div className="text-gray-600 font-medium">
                {filterType === 'semua' ? (
                  <>
                    Saldo Awal: <span className="font-bold text-slate-800">Rp {saldoAwal.toLocaleString('id-ID')}</span> •
                    Masuk: <span className="font-bold text-emerald-700">Rp {totalPemasukan.toLocaleString('id-ID')}</span> •
                    Keluar: <span className="font-bold text-rose-700">Rp {totalPengeluaran.toLocaleString('id-ID')}</span>
                  </>
                ) : (
                  <>
                    Menampilkan <span className="font-bold text-gray-800">{unifiedTransactions.length}</span> transaksi sesuai filter
                  </>
                )}
              </div>
              <div className="font-bold text-gray-700">
                {filterType === 'semua' ? 'Saldo Akhir Kas: ' : 'Total Filter: '}
                <span
                  className={`text-sm font-black ${
                    (filterType === 'semua' ? saldoKas : filteredNominalTotal) >= 0
                      ? 'text-primary'
                      : 'text-rose-600'
                  }`}
                >
                  Rp{' '}
                  {(filterType === 'semua' ? saldoKas : Math.abs(filteredNominalTotal)).toLocaleString('id-ID')}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Ringkasan Pos Anggaran */}
        {activeTab === 'kategori' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl shadow-xs border border-gray-200 p-5">
              <h3 className="font-bold text-gray-800 text-sm border-b border-gray-100 pb-3 mb-4 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <ArrowDownLeft size={16} className="text-emerald-600" />
                  <span>Rincian Sumber Pemasukan</span>
                </span>
                <span className="text-emerald-600 font-black">Rp {totalPemasukan.toLocaleString('id-ID')}</span>
              </h3>

              <div className="space-y-3">
                {pemasukanPerSumber.map(([sumber, nominal]) => {
                  const pct = totalPemasukan > 0 ? Math.round((nominal / totalPemasukan) * 100) : 0;
                  return (
                    <div key={sumber} className="p-3 bg-gray-50/70 border border-gray-100 rounded-xl">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-bold text-gray-700">{sumber}</span>
                        <span className="font-black text-gray-900">
                          Rp {nominal.toLocaleString('id-ID')}{' '}
                          <span className="text-[10px] text-gray-400 font-semibold">({pct}%)</span>
                        </span>
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-emerald-500 h-1.5 rounded-full" style={{ width: `${pct}%` }}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow-xs border border-gray-200 p-5">
              <h3 className="font-bold text-gray-800 text-sm border-b border-gray-100 pb-3 mb-4 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <ArrowUpRight size={16} className="text-rose-600" />
                  <span>Rincian Pos Pengeluaran</span>
                </span>
                <span className="text-rose-600 font-black">Rp {totalPengeluaran.toLocaleString('id-ID')}</span>
              </h3>

              {pengeluaranPerKategori.length === 0 ? (
                <div className="py-8 text-center text-gray-400 text-xs">
                  Belum ada data pengeluaran pada periode {resolvedPeriod.label}.
                </div>
              ) : (
                <div className="space-y-3">
                  {pengeluaranPerKategori.map(([kategori, nominal]) => {
                    const pct = totalPengeluaran > 0 ? Math.round((nominal / totalPengeluaran) * 100) : 0;
                    return (
                      <div key={kategori} className="p-3 bg-gray-50/70 border border-gray-100 rounded-xl">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-bold text-gray-700">{kategori}</span>
                          <span className="font-black text-gray-900">
                            Rp {nominal.toLocaleString('id-ID')}{' '}
                            <span className="text-[10px] text-gray-400 font-semibold">({pct}%)</span>
                          </span>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-1.5 overflow-hidden">
                          <div className="bg-rose-500 h-1.5 rounded-full" style={{ width: `${pct}%` }}></div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Rekap Realisasi Tagihan & Tunggakan Siswa per Kelas */}
        {activeTab === 'tagihan' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-2xl border border-gray-200">
                <p className="text-[11px] font-bold text-gray-500 uppercase">
                  Target Tagihan ({resolvedPeriod.semesterTagihan})
                </p>
                <p className="text-lg font-black text-gray-900 mt-1">
                  Rp {tagihanSummary.grandTarget.toLocaleString('id-ID')}
                </p>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  {tagihanSummary.grandSiswa} siswa aktif • acuan {Math.round(resolvedPeriod.targetPersen * 100)}%
                </p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-emerald-200">
                <p className="text-[11px] font-bold text-emerald-700 uppercase">Total Terealisasi</p>
                <p className="text-lg font-black text-emerald-600 mt-1">
                  Rp {tagihanSummary.grandTerbayar.toLocaleString('id-ID')}
                </p>
                <p className="text-[11px] text-emerald-600 font-bold mt-0.5">
                  {tagihanSummary.persenRealisasi}% tercapai
                </p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-rose-200">
                <p className="text-[11px] font-bold text-rose-700 uppercase">Total Piutang / Tunggakan</p>
                <p className="text-lg font-black text-rose-600 mt-1">
                  Rp {tagihanSummary.grandTunggakan.toLocaleString('id-ID')}
                </p>
                <p className="text-[11px] text-rose-500 mt-0.5">
                  {tagihanSummary.grandBelumLunas + tagihanSummary.grandBelumBayar} siswa belum lunas
                </p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-blue-200">
                <p className="text-[11px] font-bold text-primary uppercase">Status Pembayaran Siswa</p>
                <div className="flex items-center gap-2 mt-2 text-[11px] font-bold flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Lunas: {tagihanSummary.grandLunas}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200">
                    Cicil: {tagihanSummary.grandBelumLunas}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                    Belum: {tagihanSummary.grandBelumBayar}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-bold text-gray-800 flex items-center gap-2">
                  <Users size={16} className="text-primary" />
                  <span>
                    Rekap Realisasi Tagihan per Kelas — {resolvedPeriod.semesterTagihan} (TP {tahunPelajaranFilter})
                  </span>
                </h3>
                <span className="text-[11px] font-semibold text-gray-500">
                  * Termasuk saldo sebelumnya &amp; subsidi PIP
                </span>
              </div>
              <div className="overflow-clip">
                <table className="w-full border-separate border-spacing-0 text-xs">
                  <thead className="sticky-page-thead bg-primary text-white">
                    <tr>
                      <th className="py-3 px-3 text-center w-10 font-bold uppercase tracking-wider border-b border-indigo-900/40">No</th>
                      <th className="py-3 px-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Kelas</th>
                      <th className="py-3 px-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Siswa</th>
                      <th className="py-3 px-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Lunas</th>
                      <th className="py-3 px-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Cicil</th>
                      <th className="py-3 px-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Belum</th>
                      <th className="py-3 px-3 text-right font-bold uppercase tracking-wider border-b border-indigo-900/40">Target Tagihan</th>
                      <th className="py-3 px-3 text-right font-bold uppercase tracking-wider border-b border-indigo-900/40">Terbayar</th>
                      <th className="py-3 px-3 text-right font-bold uppercase tracking-wider border-b border-indigo-900/40">Tunggakan</th>
                      <th className="py-3 px-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Capaian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {tagihanSummary.perKelas.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="text-center py-10 text-gray-400">
                          Belum ada data tagihan siswa aktif.
                        </td>
                      </tr>
                    ) : (
                      tagihanSummary.perKelas.map((row, idx) => {
                        const pct =
                          row.target > 0 ? Math.min(100, Math.round((row.terbayar / row.target) * 100)) : 0;
                        return (
                          <tr key={row.kelas} className="hover:bg-gray-50/80">
                            <td className="py-2.5 px-3 text-center font-bold text-gray-400">{idx + 1}</td>
                            <td className="py-2.5 px-3 font-bold text-primary">Kelas {row.kelas}</td>
                            <td className="py-2.5 px-3 text-center font-semibold">{row.jumlahSiswa}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-emerald-700">{row.lunas}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-amber-700">{row.belumLunas}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-rose-700">{row.belumBayar}</td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              Rp {row.target.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                              Rp {row.terbayar.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600">
                              Rp {row.tunggakan.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  pct >= 80
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : pct >= 50
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {pct >= 80 ? <CheckCircle2 size={10} /> : <AlertCircle size={10} />}
                                {pct}%
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {tagihanSummary.perKelas.length > 0 && (
                    <tfoot className="bg-primary text-white font-bold">
                      <tr>
                        <td colSpan={2} className="py-3 px-3 text-right uppercase">
                          TOTAL SEKOLAH
                        </td>
                        <td className="py-3 px-3 text-center">{tagihanSummary.grandSiswa}</td>
                        <td className="py-3 px-3 text-center">{tagihanSummary.grandLunas}</td>
                        <td className="py-3 px-3 text-center">{tagihanSummary.grandBelumLunas}</td>
                        <td className="py-3 px-3 text-center">{tagihanSummary.grandBelumBayar}</td>
                        <td className="py-3 px-3 text-right font-mono">
                          Rp {tagihanSummary.grandTarget.toLocaleString('id-ID')}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          Rp {tagihanSummary.grandTerbayar.toLocaleString('id-ID')}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          Rp {tagihanSummary.grandTunggakan.toLocaleString('id-ID')}
                        </td>
                        <td className="py-3 px-3 text-center">{tagihanSummary.persenRealisasi}%</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* PRINT VIEW (Official Financial Report untuk Kepala Sekolah & Bendahara) */}
      <div className="hidden print:block text-black p-4">
        <div className="flex items-center gap-4 border-b-2 border-black pb-3 mb-4">
          {dataLembaga?.logo_url ? (
            <img src={dataLembaga.logo_url} alt="Logo Sekolah" className="w-16 h-16 object-contain shrink-0" />
          ) : null}
          <div className="flex-1 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider">
              {dataLembaga?.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}
            </p>
            <h1 className="text-lg font-black uppercase tracking-wider">{schoolNameDisplay}</h1>
            <p className="text-[11px]">{schoolAddressDisplay}</p>
            {(dataLembaga?.telepon || dataLembaga?.email) && (
              <p className="text-[10px]">
                Telp: {dataLembaga?.telepon || '-'} {dataLembaga?.email ? `• Email: ${dataLembaga.email}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="text-center mb-5">
          <h2 className="text-sm font-black uppercase underline">{reportTitle}</h2>
          <p className="text-xs text-gray-800 mt-1">
            Periode: <strong>{resolvedPeriod.label}</strong> • Tahun Pelajaran: <strong>{tahunPelajaranFilter}</strong>
          </p>
        </div>

        <h3 className="text-xs font-bold uppercase mb-1.5">I. Ringkasan Buku Kas Umum</h3>
        <table className="w-full text-xs border border-collapse border-black mb-5">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-black p-1.5 text-center w-10">No</th>
              <th className="border border-black p-1.5 text-left">Uraian Arus Kas</th>
              <th className="border border-black p-1.5 text-right w-40">Jumlah (Rp)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black p-1.5 text-center font-bold">1</td>
              <td className="border border-black p-1.5">Saldo Awal (Sebelum {formatIdDate(startDate, true)})</td>
              <td className="border border-black p-1.5 text-right font-semibold">Rp {saldoAwal.toLocaleString('id-ID')}</td>
            </tr>
            <tr>
              <td className="border border-black p-1.5 text-center font-bold">2</td>
              <td className="border border-black p-1.5">Pemasukan Pembayaran / Setoran Siswa</td>
              <td className="border border-black p-1.5 text-right font-semibold">Rp {totalSiswa.toLocaleString('id-ID')}</td>
            </tr>
            <tr>
              <td className="border border-black p-1.5 text-center font-bold">3</td>
              <td className="border border-black p-1.5">Pemasukan Dana Lainnya (BOS / Donatur / Yayasan)</td>
              <td className="border border-black p-1.5 text-right font-semibold">Rp {totalLainnya.toLocaleString('id-ID')}</td>
            </tr>
            <tr className="bg-gray-50 font-bold">
              <td className="border border-black p-1.5" colSpan={2}>
                TOTAL PEMASUKAN PERIODE
              </td>
              <td className="border border-black p-1.5 text-right">Rp {totalPemasukan.toLocaleString('id-ID')}</td>
            </tr>
            <tr>
              <td className="border border-black p-1.5 text-center font-bold">4</td>
              <td className="border border-black p-1.5">Total Pengeluaran Kas Sekolah</td>
              <td className="border border-black p-1.5 text-right font-semibold">Rp {totalPengeluaran.toLocaleString('id-ID')}</td>
            </tr>
            <tr className="bg-gray-100 font-bold">
              <td className="border border-black p-1.5" colSpan={2}>
                SALDO AKHIR KAS BERSIH ({saldoKas >= 0 ? 'SURPLUS' : 'DEFISIT'})
              </td>
              <td className="border border-black p-1.5 text-right">Rp {saldoKas.toLocaleString('id-ID')}</td>
            </tr>
          </tbody>
        </table>

        {tagihanSummary.perKelas.length > 0 && (
          <>
            <h3 className="text-xs font-bold uppercase mb-1.5">
              II. Ringkasan Realisasi Tagihan &amp; Piutang Siswa ({resolvedPeriod.semesterTagihan})
            </h3>
            <table className="w-full text-[11px] border border-collapse border-black mb-5">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-black p-1 text-center w-8">No</th>
                  <th className="border border-black p-1 text-left">Kelas</th>
                  <th className="border border-black p-1 text-center w-12">Siswa</th>
                  <th className="border border-black p-1 text-center w-12">Lunas</th>
                  <th className="border border-black p-1 text-center w-14">Belum</th>
                  <th className="border border-black p-1 text-right">Target</th>
                  <th className="border border-black p-1 text-right">Terbayar</th>
                  <th className="border border-black p-1 text-right">Tunggakan</th>
                  <th className="border border-black p-1 text-center w-12">%</th>
                </tr>
              </thead>
              <tbody>
                {tagihanSummary.perKelas.map((r, idx) => {
                  const pct = r.target > 0 ? Math.min(100, Math.round((r.terbayar / r.target) * 100)) : 0;
                  return (
                    <tr key={r.kelas}>
                      <td className="border border-black p-1 text-center">{idx + 1}</td>
                      <td className="border border-black p-1 font-semibold">Kelas {r.kelas}</td>
                      <td className="border border-black p-1 text-center">{r.jumlahSiswa}</td>
                      <td className="border border-black p-1 text-center">{r.lunas}</td>
                      <td className="border border-black p-1 text-center">{r.belumLunas + r.belumBayar}</td>
                      <td className="border border-black p-1 text-right">Rp {r.target.toLocaleString('id-ID')}</td>
                      <td className="border border-black p-1 text-right">Rp {r.terbayar.toLocaleString('id-ID')}</td>
                      <td className="border border-black p-1 text-right">Rp {r.tunggakan.toLocaleString('id-ID')}</td>
                      <td className="border border-black p-1 text-center font-bold">{pct}%</td>
                    </tr>
                  );
                })}
                <tr className="bg-gray-100 font-bold">
                  <td className="border border-black p-1 text-right" colSpan={2}>
                    TOTAL
                  </td>
                  <td className="border border-black p-1 text-center">{tagihanSummary.grandSiswa}</td>
                  <td className="border border-black p-1 text-center">{tagihanSummary.grandLunas}</td>
                  <td className="border border-black p-1 text-center">
                    {tagihanSummary.grandBelumLunas + tagihanSummary.grandBelumBayar}
                  </td>
                  <td className="border border-black p-1 text-right">
                    Rp {tagihanSummary.grandTarget.toLocaleString('id-ID')}
                  </td>
                  <td className="border border-black p-1 text-right">
                    Rp {tagihanSummary.grandTerbayar.toLocaleString('id-ID')}
                  </td>
                  <td className="border border-black p-1 text-right">
                    Rp {tagihanSummary.grandTunggakan.toLocaleString('id-ID')}
                  </td>
                  <td className="border border-black p-1 text-center">{tagihanSummary.persenRealisasi}%</td>
                </tr>
              </tbody>
            </table>
          </>
        )}

        <h3 className="text-xs font-bold uppercase mb-1.5">
          III. Rincian Transaksi Buku Kas ({unifiedTransactions.length} Transaksi)
        </h3>
        <table className="w-full text-[11px] border border-collapse border-black mb-6">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-black p-1 text-center w-8">No</th>
              <th className="border border-black p-1 text-left w-24">Tanggal</th>
              <th className="border border-black p-1 text-center w-16">Arus</th>
              <th className="border border-black p-1 text-left w-28">Kategori</th>
              <th className="border border-black p-1 text-left">Pihak / Keterangan</th>
              <th className="border border-black p-1 text-right w-28">Nominal</th>
            </tr>
          </thead>
          <tbody>
            {unifiedTransactions.length === 0 ? (
              <tr>
                <td colSpan={6} className="border border-black p-3 text-center italic">
                  Tidak ada transaksi pada periode {resolvedPeriod.label}.
                </td>
              </tr>
            ) : (
              unifiedTransactions.map((tx, idx) => (
                <tr key={idx}>
                  <td className="border border-black p-1 text-center">{idx + 1}</td>
                  <td className="border border-black p-1 whitespace-nowrap">
                    {formatIdDate(tx.tanggal, true)}
                  </td>
                  <td className="border border-black p-1 text-center font-bold whitespace-nowrap">
                    {tx.tipe === 'masuk' ? 'MASUK' : 'KELUAR'}
                  </td>
                  <td className="border border-black p-1">{tx.kategori}</td>
                  <td className="border border-black p-1">
                    {tx.pihak ? `${tx.pihak} — ` : ''}
                    {tx.keterangan}
                  </td>
                  <td className="border border-black p-1 text-right font-semibold whitespace-nowrap">
                    Rp {(tx.nominal || 0).toLocaleString('id-ID')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <div className="flex justify-between items-start px-8 pt-6 text-xs break-inside-avoid">
          <div className="text-center w-56">
            <p>Mengetahui,</p>
            <p className="font-bold mb-16">Kepala Sekolah</p>
            <p className="font-bold underline">{kepsekInfo.nama || '( ................................... )'}</p>
            <p className="text-[11px]">NIP. {kepsekInfo.nip || '-'}</p>
          </div>
          <div className="text-center w-56">
            <p>
              {kotaCetak},{' '}
              {new Date().toLocaleDateString('id-ID', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </p>
            <p className="font-bold mb-16">Bendahara Sekolah</p>
            <p className="font-bold underline">{bendaharaInfo.nama || '( ................................... )'}</p>
            <p className="text-[11px]">NIP. {bendaharaInfo.nip || '-'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
