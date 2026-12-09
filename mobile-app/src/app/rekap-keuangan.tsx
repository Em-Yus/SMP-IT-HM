import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../services/supabaseClient';
import { resolveStudentBiayaMutu } from '../utils/biayaMutuHelper';
import { Picker } from '@react-native-picker/picker';
import * as XLSX from 'xlsx';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  ChevronLeft,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Search,
  Printer,
  Download,
  Users,
  Scale,
} from 'lucide-react-native';
import { router } from 'expo-router';
import DateTimePicker from '@react-native-community/datetimepicker';
import { usePullToRefresh } from '../hooks/usePullToRefresh';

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

type PeriodMode = 'bulanan' | 'ganjil' | 'genap' | 'tahunan' | 'hari_ini' | 'kustom';

function buildTahunPelajaranOptions(currentYear: number): string[] {
  const startBase = 2023;
  const endBase = currentYear + 1;
  const list: string[] = [];
  for (let y = startBase; y <= endBase; y++) {
    list.push(`${y}/${y + 1}`);
  }
  return list;
}

function toLocalYmd(dateObj: Date) {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(
    dateObj.getDate()
  ).padStart(2, '0')}`;
}

function formatIdDate(ymd: string, shortMonth = false) {
  if (!ymd) return '-';
  const parts = String(ymd).slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const monthsFull = [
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
  const mIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  const day = parseInt(parts[2], 10);
  return `${day} ${shortMonth ? monthsShort[mIdx] : monthsFull[mIdx]} ${parts[0]}`;
}

export default function RekapKeuanganScreen() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(() => fetchFinanceData());
  const insets = useSafeAreaInsets();
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const defaultTahun =
    today.getMonth() >= 6 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const tahunOptions = useMemo(() => buildTahunPelajaranOptions(currentYear), [currentYear]);

  // Filter Periode Tunggal (Anti-Kontradiksi, 100% Selaras Web-App)
  const [tahunPelajaranFilter, setTahunPelajaranFilter] = useState(defaultTahun);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('bulanan');
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [customStartDate, setCustomStartDate] = useState(
    toLocalYmd(new Date(today.getFullYear(), today.getMonth(), 1))
  );
  const [customEndDate, setCustomEndDate] = useState(
    toLocalYmd(new Date(today.getFullYear(), today.getMonth() + 1, 0))
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'semua' | 'siswa' | 'lainnya' | 'pengeluaran'>('semua');
  const [activeTab, setActiveTab] = useState<'arus_kas' | 'kategori' | 'tagihan'>('arus_kas');

  // Date Picker States (hanya untuk mode 'kustom')
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [activeDatePickerField, setActiveDatePickerField] = useState<'start' | 'end'>('start');

  // Data
  const [allPemasukanSiswaYear, setAllPemasukanSiswaYear] = useState<any[]>([]);
  const [allPemasukanLainYear, setAllPemasukanLainYear] = useState<any[]>([]);
  const [allPengeluaranYear, setAllPengeluaranYear] = useState<any[]>([]);

  const [siswaAktifList, setSiswaAktifList] = useState<any[]>([]);
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [biayaConfigs, setBiayaConfigs] = useState<any[]>([]);
  const [saldoSiswaList, setSaldoSiswaList] = useState<any[]>([]);

  const [dataLembaga, setDataLembaga] = useState<any>(null);
  const [kepsekInfo, setKepsekInfo] = useState({ nama: '', nip: '-' });
  const [bendaharaInfo, setBendaharaInfo] = useState({ nama: '', nip: '-' });
  const [isLoading, setIsLoading] = useState(false);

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
        semesterTagihan: isGanjil ? 'Semester Ganjil' : 'Semester Genap',
        targetPersen: isGanjil ? 0.5 : 1.0,
        fileTag: `${mObj.label}_${targetYear}`,
      };
    }

    if (periodMode === 'ganjil') {
      return {
        startDate: `${y1}-07-01`,
        endDate: `${y1}-12-31`,
        label: `Semester Ganjil (Juli – Desember ${y1})`,
        semesterTagihan: 'Semester Ganjil',
        targetPersen: 0.5,
        fileTag: `Semester_Ganjil`,
      };
    }

    if (periodMode === 'genap') {
      return {
        startDate: `${y2}-01-01`,
        endDate: `${y2}-06-30`,
        label: `Semester Genap (Januari – Juni ${y2})`,
        semesterTagihan: 'Semester Genap',
        targetPersen: 1.0,
        fileTag: `Semester_Genap`,
      };
    }

    if (periodMode === 'tahunan') {
      return {
        startDate: `${y1}-07-01`,
        endDate: `${y2}-06-30`,
        label: `1 Tahun Pelajaran (Juli ${y1} – Juni ${y2})`,
        semesterTagihan: '1 Tahun Pelajaran',
        targetPersen: 1.0,
        fileTag: `Tahunan`,
      };
    }

    const safeStart = customStartDate || `${y1}-07-01`;
    const safeEnd = customEndDate || `${y2}-06-30`;
    const endMonth = parseInt(safeEnd.split('-')[1], 10) || 12;
    const isGanjilRange = safeEnd.startsWith(String(y1)) && endMonth >= 7;
    return {
      startDate: safeStart,
      endDate: safeEnd,
      label: `${formatIdDate(safeStart, true)} s/d ${formatIdDate(safeEnd, true)}`,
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

  const parseDateString = (dateStr: string) => {
    if (!dateStr) return new Date();
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? new Date() : d;
  };

  const handleDateChange = (event: any, selectedDate?: Date) => {
    if (Platform.OS === 'android') {
      setShowDatePicker(false);
    }
    if (event.type === 'set' && selectedDate) {
      const dateStr = toLocalYmd(selectedDate);
      if (activeDatePickerField === 'start') {
        setCustomStartDate(dateStr);
      } else {
        setCustomEndDate(dateStr);
      }
      if (Platform.OS === 'ios') {
        setShowDatePicker(false);
      }
    } else if (event.type === 'dismissed') {
      setShowDatePicker(false);
    }
  };

  const handleTahunChange = (nextTp: string) => {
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

  const handlePeriodModeChange = (nextMode: PeriodMode) => {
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

        const activeJabatan = (jabatanRes.data || []).filter((j: any) => !j.data_guru?.tanggal_keluar);
        const kepsekRow: any = activeJabatan.find((j: any) => {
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

        const bendaharaRow: any =
          activeJabatan.find((j: any) => {
            const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r: any) => String(r).toLowerCase());
            return roles.some((r: string) => r.includes('bendahara') && !r.includes('panitia'));
          }) ||
          activeJabatan.find((j: any) => {
            const allJ = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return allJ.includes('bendahara');
          });
        setBendaharaInfo({
          nama: bendaharaRow?.data_guru?.nama || '',
          nip: bendaharaRow?.data_guru?.nip || '-',
        });
      } catch (e) {
        console.error('Error fetch metadata RekapKeuangan mobile:', e);
      }
    };
    fetchMetadata();
  }, []);

  const fetchFinanceData = async () => {
    setIsLoading(true);
    try {
      // tb_pemasukan_siswa & tb_saldo_siswa menyimpan tahun_pelajaran = tahun angkatan masuk siswa.
      // Jadi diambil seluruhnya lalu:
      // 1) Buku Kas Umum & Saldo Awal difilter berdasarkan tanggal transaksi pada TP terpilih.
      // 2) Tab Tagihan Kelas dicocokkan dengan siswa.tahun_ajaran (identik TagihanSiswa).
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
        rawSiswa.filter((s: any) => String(s.status_siswa || '').trim().toLowerCase() !== 'cabang')
      );
      setBiayaConfigs(
        resBiaya.status === 'fulfilled' && !resBiaya.value.error ? resBiaya.value.data || [] : []
      );
      setSaldoSiswaList(
        resSaldo.status === 'fulfilled' && !resSaldo.value.error ? resSaldo.value.data || [] : []
      );
    } catch (err) {
      console.error('Error fetching rekap keuangan mobile:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchFinanceData();
  }, [tahunPelajaranFilter]);

  const { saldoAwal, dataPemasukanSiswa, dataPemasukanLainnya, dataPengeluaran } = useMemo(() => {
    const tpParts = String(tahunPelajaranFilter || defaultTahun).split('/');
    const tpY1 = parseInt(tpParts[0], 10) || currentYear;
    const tpY2 = parseInt(tpParts[1], 10) || tpY1 + 1;
    const tpStartBound = `${tpY1}-07-01`;
    const tpEndBound = `${tpY2}-06-30`;

    const inRange = (tgl?: string) => {
      if (!tgl) return false;
      const d = String(tgl).slice(0, 10);
      return (!startDate || d >= startDate) && (!endDate || d <= endDate);
    };
    const beforeStartInTp = (tgl?: string) => {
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

  const formatRupiah = (val: number) => (val || 0).toLocaleString('id-ID');

  // Unified Transactions
  const unifiedTransactions = useMemo(() => {
    const list: any[] = [];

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
        keterangan: 'Pembayaran Tagihan / Mutu Siswa',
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
        const ket = (item.keterangan || '').toLowerCase();
        const pih = (item.pihak || '').toLowerCase();
        const kat = (item.kategori || '').toLowerCase();
        if (!ket.includes(q) && !pih.includes(q) && !kat.includes(q)) return false;
      }
      return true;
    });
  }, [dataPemasukanSiswa, dataPemasukanLainnya, dataPengeluaran, filterType, searchQuery]);

  const pemasukanPerSumber = useMemo(() => {
    const map: Record<string, number> = {};
    if (totalSiswa > 0) map['Pembayaran Tagihan Siswa'] = totalSiswa;
    dataPemasukanLainnya.forEach((item) => {
      const k = item.sumber_dana || 'Lainnya';
      map[k] = (map[k] || 0) + (Number(item.nominal) || 0);
    });
    if (Object.keys(map).length === 0) map['Pembayaran Tagihan Siswa'] = 0;
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [totalSiswa, dataPemasukanLainnya]);

  const pengeluaranPerKategori = useMemo(() => {
    const map: Record<string, number> = {};
    dataPengeluaran.forEach((item) => {
      const k = item.kategori || 'Lainnya';
      map[k] = (map[k] || 0) + (Number(item.nominal) || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [dataPengeluaran]);

  // Tab 3: Rekap Realisasi Tagihan & Tunggakan Siswa per Kelas
  const tagihanSummary = useMemo(() => {
    const resolveTingkat = (namaKelas = ''): number => {
      const kObj = kelasList.find(
        (k: any) => String(k.nama_kelas || '').trim().toLowerCase() === String(namaKelas || '').trim().toLowerCase()
      );
      if (kObj?.tingkat) return Number(kObj.tingkat);
      const u = String(namaKelas || '').toUpperCase();
      if (u.includes('IX') || u.includes('9')) return 9;
      if (u.includes('VIII') || u.includes('8')) return 8;
      return 7;
    };

    const targetPersen = resolvedPeriod.targetPersen;

    const masukPerSiswaCohort: Record<string, number> = {};
    allPemasukanSiswaYear.forEach((p: any) => {
      const key = `${Number(p.siswa_id)}_${p.tahun_pelajaran || ''}`;
      masukPerSiswaCohort[key] = (masukPerSiswaCohort[key] || 0) + (Number(p.nominal) || 0);
    });

    const saldoPerSiswaCohort: Record<string, number> = {};
    saldoSiswaList.forEach((sl: any) => {
      const key = `${Number(sl.siswa_id)}_${sl.tahun_pelajaran || ''}`;
      saldoPerSiswaCohort[key] =
        (saldoPerSiswaCohort[key] || 0) +
        (Number(sl.saldo_sebelumnya) || 0) +
        (Number(sl.subsidi_pip) || 0);
    });

    const classMap: Record<string, any> = {};
    let grandSiswa = 0;
    let grandTarget = 0;
    let grandTerbayar = 0;
    let grandTunggakan = 0;
    let grandLunas = 0;
    let grandBelumLunas = 0;
    let grandBelumBayar = 0;

    siswaAktifList.forEach((siswa: any) => {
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
      const totalTerbayar =
        (masukPerSiswaCohort[cohortKey] || 0) + (saldoPerSiswaCohort[cohortKey] || 0);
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

    const perKelas = Object.values(classMap).sort((a: any, b: any) =>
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

  const handlePrintReport = async () => {
    try {
      let Print: any = null;
      try {
        Print = require('expo-print');
      } catch {
        Print = null;
      }

      if (!Print || !Print.printAsync) {
        Alert.alert('Perhatian', 'Fitur cetak membutuhkan modul expo-print.');
        return;
      }

      const reportTitle =
        filterType === 'siswa'
          ? 'LAPORAN REKAPITULASI SETORAN PEMBAYARAN SISWA'
          : filterType === 'pengeluaran'
          ? 'LAPORAN RINCIAN PENGELUARAN SEKOLAH'
          : filterType === 'lainnya'
          ? 'LAPORAN PEMASUKAN DANA LAINNYA'
          : 'LAPORAN REKAPITULASI KEUANGAN SEKOLAH';

      const kotaCetak = dataLembaga?.kabupaten || 'Subang';
      const schoolName = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';
      const schoolAddress =
        dataLembaga?.alamat || 'Dusun Sukaseneng RT 025 RW 010 Desa Compreng Kec. Compreng Kab. Subang';

      const tagihanRowsHtml = tagihanSummary.perKelas
        .map((r: any, idx: number) => {
          const pct = r.target > 0 ? Math.min(100, Math.round((r.terbayar / r.target) * 100)) : 0;
          return `
            <tr>
              <td style="border:1px solid #000;padding:4px;text-align:center;">${idx + 1}</td>
              <td style="border:1px solid #000;padding:4px;font-weight:bold;">Kelas ${r.kelas}</td>
              <td style="border:1px solid #000;padding:4px;text-align:center;">${r.jumlahSiswa}</td>
              <td style="border:1px solid #000;padding:4px;text-align:center;">${r.lunas}</td>
              <td style="border:1px solid #000;padding:4px;text-align:center;">${r.belumLunas + r.belumBayar}</td>
              <td style="border:1px solid #000;padding:4px;text-align:right;">Rp ${formatRupiah(r.target)}</td>
              <td style="border:1px solid #000;padding:4px;text-align:right;">Rp ${formatRupiah(r.terbayar)}</td>
              <td style="border:1px solid #000;padding:4px;text-align:right;">Rp ${formatRupiah(r.tunggakan)}</td>
              <td style="border:1px solid #000;padding:4px;text-align:center;font-weight:bold;">${pct}%</td>
            </tr>
          `;
        })
        .join('');

      const rowsHTML = unifiedTransactions
        .map(
          (tx, idx) => `
          <tr>
            <td style="border:1px solid #000;padding:4px;text-align:center;">${idx + 1}</td>
            <td style="border:1px solid #000;padding:4px;white-space:nowrap;">${formatIdDate(tx.tanggal, true)}</td>
            <td style="border:1px solid #000;padding:4px;text-align:center;font-weight:bold;white-space:nowrap;color:${tx.tipe === 'masuk' ? '#047857' : '#be123c'};">${tx.tipe === 'masuk' ? 'MASUK' : 'KELUAR'}</td>
            <td style="border:1px solid #000;padding:4px;">${tx.kategori}</td>
            <td style="border:1px solid #000;padding:4px;">${tx.pihak ? `<b>${tx.pihak}</b> — ` : ''}${tx.keterangan || '-'}</td>
            <td style="border:1px solid #000;padding:4px;text-align:right;font-weight:bold;white-space:nowrap;color:${tx.tipe === 'masuk' ? '#047857' : '#be123c'};">${tx.tipe === 'masuk' ? '+' : '-'} Rp ${formatRupiah(tx.nominal)}</td>
          </tr>
        `
        )
        .join('');

      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>
            body { font-family: Helvetica, Arial, sans-serif; padding: 15px; color: #000; }
            h1 { font-size: 16px; margin: 2px 0; text-transform: uppercase; }
            p { font-size: 10.5px; margin: 2px 0; }
            table { width: 100%; border-collapse: collapse; font-size: 9.5px; margin-top: 6px; margin-bottom: 12px; }
            th { border: 1px solid #000; background: #f3f4f6; padding: 5px 4px; text-align: left; }
            .kop { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 12px; }
            .kop-text { flex: 1; text-align: center; }
            .summary-box td { padding: 5px 7px; border: 1px solid #000; }
            .sec-title { font-weight: bold; font-size: 10.5px; text-transform: uppercase; margin-top: 10px; }
          </style>
        </head>
        <body>
          <div class="kop">
            ${dataLembaga?.logo_url ? `<img src="${dataLembaga.logo_url}" style="width:54px;height:54px;object-fit:contain;" />` : ''}
            <div class="kop-text">
              <p style="font-weight:bold;text-transform:uppercase;">${dataLembaga?.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}</p>
              <h1>${schoolName}</h1>
              <p>${schoolAddress}</p>
              ${dataLembaga?.telepon ? `<p>Telp: ${dataLembaga.telepon}</p>` : ''}
            </div>
          </div>

          <div style="text-align:center;margin-bottom:10px;">
            <h2 style="font-size:12.5px;text-decoration:underline;margin:0;text-transform:uppercase;">${reportTitle}</h2>
            <p>Periode: <b>${resolvedPeriod.label}</b> • Tahun Pelajaran: <b>${tahunPelajaranFilter}</b></p>
          </div>

          <p class="sec-title">I. Ringkasan Buku Kas Umum</p>
          <table class="summary-box">
            <tr style="background:#f3f4f6;font-weight:bold;">
              <td style="width:26px;text-align:center;">No</td>
              <td>Uraian Arus Kas</td>
              <td style="text-align:right;width:125px;">Jumlah (Rp)</td>
            </tr>
            <tr>
              <td style="text-align:center;font-weight:bold;">1</td>
              <td>Saldo Awal (Sebelum ${formatIdDate(startDate, true)})</td>
              <td style="text-align:right;font-weight:bold;">Rp ${formatRupiah(saldoAwal)}</td>
            </tr>
            <tr>
              <td style="text-align:center;font-weight:bold;">2</td>
              <td>Pemasukan Setoran Siswa</td>
              <td style="text-align:right;font-weight:bold;color:#047857;">Rp ${formatRupiah(totalSiswa)}</td>
            </tr>
            <tr>
              <td style="text-align:center;font-weight:bold;">3</td>
              <td>Pemasukan Dana Lainnya (BOS / Donatur / Yayasan)</td>
              <td style="text-align:right;font-weight:bold;color:#047857;">Rp ${formatRupiah(totalLainnya)}</td>
            </tr>
            <tr style="background:#ecfdf5;font-weight:bold;">
              <td colspan="2">TOTAL PEMASUKAN PERIODE</td>
              <td style="text-align:right;color:#047857;">Rp ${formatRupiah(totalPemasukan)}</td>
            </tr>
            <tr>
              <td style="text-align:center;font-weight:bold;">4</td>
              <td>Total Pengeluaran Kas Sekolah</td>
              <td style="text-align:right;font-weight:bold;color:#be123c;">Rp ${formatRupiah(totalPengeluaran)}</td>
            </tr>
            <tr style="background:#f3f4f6;font-weight:bold;">
              <td colspan="2">SALDO AKHIR KAS BERSIH (${saldoKas >= 0 ? 'SURPLUS' : 'DEFISIT'})</td>
              <td style="text-align:right;color:${saldoKas >= 0 ? '#1E257F' : '#be123c'};">Rp ${formatRupiah(saldoKas)}</td>
            </tr>
          </table>

          ${
            tagihanSummary.perKelas.length > 0
              ? `
            <p class="sec-title">II. Ringkasan Realisasi Tagihan &amp; Piutang Siswa (${resolvedPeriod.semesterTagihan})</p>
            <table>
              <thead>
                <tr>
                  <th style="width:20px;text-align:center;">No</th>
                  <th>Kelas</th>
                  <th style="text-align:center;">Siswa</th>
                  <th style="text-align:center;">Lunas</th>
                  <th style="text-align:center;">Belum</th>
                  <th style="text-align:right;">Target</th>
                  <th style="text-align:right;">Terbayar</th>
                  <th style="text-align:right;">Tunggakan</th>
                  <th style="text-align:center;">%</th>
                </tr>
              </thead>
              <tbody>
                ${tagihanRowsHtml}
                <tr style="background:#f3f4f6;font-weight:bold;">
                  <td colspan="2" style="border:1px solid #000;padding:4px;text-align:right;">TOTAL</td>
                  <td style="border:1px solid #000;padding:4px;text-align:center;">${tagihanSummary.grandSiswa}</td>
                  <td style="border:1px solid #000;padding:4px;text-align:center;">${tagihanSummary.grandLunas}</td>
                  <td style="border:1px solid #000;padding:4px;text-align:center;">${tagihanSummary.grandBelumLunas + tagihanSummary.grandBelumBayar}</td>
                  <td style="border:1px solid #000;padding:4px;text-align:right;">Rp ${formatRupiah(tagihanSummary.grandTarget)}</td>
                  <td style="border:1px solid #000;padding:4px;text-align:right;">Rp ${formatRupiah(tagihanSummary.grandTerbayar)}</td>
                  <td style="border:1px solid #000;padding:4px;text-align:right;">Rp ${formatRupiah(tagihanSummary.grandTunggakan)}</td>
                  <td style="border:1px solid #000;padding:4px;text-align:center;">${tagihanSummary.persenRealisasi}%</td>
                </tr>
              </tbody>
            </table>
          `
              : ''
          }

          <p class="sec-title">III. Rincian Transaksi Buku Kas (${unifiedTransactions.length} Transaksi)</p>
          <table>
            <thead>
              <tr>
                <th style="width:20px;text-align:center;">No</th>
                <th style="width:62px;">Tanggal</th>
                <th style="width:48px;text-align:center;">Arus</th>
                <th style="width:80px;">Kategori</th>
                <th>Pihak / Keterangan</th>
                <th style="width:82px;text-align:right;">Nominal</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHTML || '<tr><td colspan="6" style="border:1px solid #000;text-align:center;padding:10px;">Tidak ada transaksi</td></tr>'}
            </tbody>
          </table>

          <div style="margin-top:24px;display:flex;justify-content:space-between;font-size:10px;">
            <div style="text-align:center;width:44%;">
              <p>Mengetahui,</p>
              <p style="font-weight:bold;margin-bottom:46px;">Kepala Sekolah</p>
              <p style="font-weight:bold;text-decoration:underline;">${kepsekInfo.nama || '( ................................... )'}</p>
              <p>NIP. ${kepsekInfo.nip || '-'}</p>
            </div>
            <div style="text-align:center;width:44%;">
              <p>${kotaCetak}, ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
              <p style="font-weight:bold;margin-bottom:46px;">Bendahara Sekolah</p>
              <p style="font-weight:bold;text-decoration:underline;">${bendaharaInfo.nama || '( ................................... )'}</p>
              <p>NIP. ${bendaharaInfo.nip || '-'}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      await Print.printAsync({ html });
    } catch (err: any) {
      console.error('Print report error:', err);
      Alert.alert('Gagal', 'Terjadi kesalahan saat mencetak laporan: ' + err.message);
    }
  };

  const handleExportExcel = async () => {
    try {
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
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetRingkasan), 'Ringkasan Kas');

      const sheetBku = [
        ['No', 'Tanggal', 'Arus', 'Kategori', 'Pihak', 'Keterangan', 'Masuk (Rp)', 'Keluar (Rp)'],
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
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetBku), 'Buku Kas Umum');

      const sheetTagihan = [
        [
          'No',
          'Kelas',
          'Siswa',
          'Lunas',
          'Belum Lunas',
          'Belum Bayar',
          `Target (${resolvedPeriod.semesterTagihan}) (Rp)`,
          'Terbayar (Rp)',
          'Tunggakan (Rp)',
          '%',
        ],
        ...tagihanSummary.perKelas.map((c: any, idx: number) => [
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
          'TOTAL',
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
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetTagihan), 'Realisasi Tagihan');

      const wbout = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const safeTp = tahunPelajaranFilter.replace('/', '-');
      const fileUri = `${FileSystem.cacheDirectory}Laporan_Keuangan_SMPITHM_${safeTp}_${resolvedPeriod.fileTag}.xlsx`;
      await FileSystem.writeAsStringAsync(fileUri, wbout, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: 'Bagikan / Simpan Laporan Keuangan (Excel)',
        });
      } else {
        Alert.alert('Berhasil', 'File Excel tersimpan di: ' + fileUri);
      }
    } catch (err: any) {
      Alert.alert('Gagal Ekspor', err?.message || 'Gagal mengekspor Excel.');
    }
  };

  return (
    <View style={styles.container}>
      {/* HEADER FIXED */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft size={24} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Laporan Keuangan</Text>
            <Text style={styles.headerSubtitle}>Buku Kas Umum &amp; Realisasi Tagihan</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity onPress={handleExportExcel} style={styles.excelHeaderBtn} activeOpacity={0.8}>
              <Download size={15} color="#fff" />
              <Text style={styles.excelHeaderBtnText}>Excel</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handlePrintReport} style={styles.printBtn} activeOpacity={0.8}>
              <Printer size={15} color="#1E257F" />
              <Text style={styles.printBtnText}>Cetak</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} colors={['#1E257F']} tintColor="#1E257F" />}
        style={styles.content}
        contentContainerStyle={{ paddingBottom: Math.max(40, insets.bottom + 24) }}
        showsVerticalScrollIndicator={false}
      >
        {/* KPI CARDS */}
        <View style={styles.kpiRow}>
          <View style={[styles.kpiCard, { borderColor: '#d1fae5' }]}>
            <View style={styles.kpiHeader}>
              <Text style={[styles.kpiLabel, { color: '#047857' }]}>Pemasukan</Text>
              <View style={[styles.kpiIcon, { backgroundColor: '#ecfdf5' }]}>
                <ArrowDownLeft size={16} color="#10b981" />
              </View>
            </View>
            <Text style={[styles.kpiValue, { color: '#059669' }]}>Rp {formatRupiah(totalPemasukan)}</Text>
            <Text style={styles.kpiSub}>Siswa: Rp {formatRupiah(totalSiswa)}</Text>
          </View>

          <View style={[styles.kpiCard, { borderColor: '#ffe4e6' }]}>
            <View style={styles.kpiHeader}>
              <Text style={[styles.kpiLabel, { color: '#be123c' }]}>Pengeluaran</Text>
              <View style={[styles.kpiIcon, { backgroundColor: '#fff1f2' }]}>
                <ArrowUpRight size={16} color="#e11d48" />
              </View>
            </View>
            <Text style={[styles.kpiValue, { color: '#e11d48' }]}>Rp {formatRupiah(totalPengeluaran)}</Text>
            <Text style={styles.kpiSub}>{dataPengeluaran.length} transaksi keluar</Text>
          </View>
        </View>

        {/* Saldo Awal & Saldo Akhir Kas Banner */}
        <View style={[styles.saldoCard, saldoKas < 0 && { backgroundColor: '#be123c' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View>
              <Text style={styles.saldoLabel}>Saldo Akhir Kas Bersih</Text>
              <Text style={styles.saldoValue}>Rp {formatRupiah(saldoKas)}</Text>
            </View>
            <View style={styles.saldoBadge}>
              <Text style={styles.saldoBadgeText}>{saldoKas >= 0 ? 'SURPLUS' : 'DEFISIT'}</Text>
            </View>
          </View>
          <View style={styles.saldoAwalRow}>
            <Scale size={13} color="#c7d2fe" />
            <Text style={styles.saldoAwalText}>
              Saldo Awal sebelum {formatIdDate(startDate, true)}: Rp {formatRupiah(saldoAwal)}
            </Text>
          </View>
        </View>

        {/* FILTER PERIODE TERPADU (Hanya 2-3 Kontrol Dinamis, Anti-Kontradiksi) */}
        <View style={styles.filterCard}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Tahun Pelajaran</Text>
              <View style={styles.pickerWrapperSM}>
                <Picker selectedValue={tahunPelajaranFilter} onValueChange={handleTahunChange}>
                  {tahunOptions.map((tp) => (
                    <Picker.Item key={tp} label={`TP ${tp}`} value={tp} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Jenis Periode</Text>
              <View style={[styles.pickerWrapperSM, { borderColor: '#bfdbfe', backgroundColor: '#eff6ff' }]}>
                <Picker
                  selectedValue={periodMode}
                  onValueChange={(v) => handlePeriodModeChange(v as PeriodMode)}
                >
                  <Picker.Item label="Bulanan" value="bulanan" />
                  <Picker.Item label="Semester Ganjil" value="ganjil" />
                  <Picker.Item label="Semester Genap" value="genap" />
                  <Picker.Item label="1 Tahun Pelajaran" value="tahunan" />
                  <Picker.Item label="Hari Ini" value="hari_ini" />
                  <Picker.Item label="Tanggal Kustom" value="kustom" />
                </Picker>
              </View>
            </View>
          </View>

          {periodMode === 'bulanan' && (
            <View style={{ marginTop: 10 }}>
              <Text style={styles.label}>Pilih Bulan</Text>
              <View style={styles.pickerWrapperSM}>
                <Picker
                  selectedValue={selectedMonth}
                  onValueChange={(v) => setSelectedMonth(Number(v))}
                >
                  {monthOptionsForTp.map((m) => (
                    <Picker.Item key={m.num} label={m.label} value={m.num} />
                  ))}
                </Picker>
              </View>
            </View>
          )}

          {periodMode === 'kustom' && (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Dari Tanggal</Text>
                <TouchableOpacity
                  style={styles.datePickerBtn}
                  activeOpacity={0.7}
                  onPress={() => {
                    setActiveDatePickerField('start');
                    setShowDatePicker(true);
                  }}
                >
                  <Calendar size={15} color="#1E257F" style={{ marginRight: 6 }} />
                  <Text style={styles.datePickerBtnText}>{formatIdDate(customStartDate, true)}</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Sampai Tanggal</Text>
                <TouchableOpacity
                  style={styles.datePickerBtn}
                  activeOpacity={0.7}
                  onPress={() => {
                    setActiveDatePickerField('end');
                    setShowDatePicker(true);
                  }}
                >
                  <Calendar size={15} color="#1E257F" style={{ marginRight: 6 }} />
                  <Text style={styles.datePickerBtnText}>{formatIdDate(customEndDate, true)}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Info Periode Aktif */}
          <View style={styles.activePeriodPill}>
            <Calendar size={13} color="#1E257F" />
            <Text style={styles.activePeriodPillText}>
              Periode aktif: <Text style={{ fontWeight: '800', color: '#1E257F' }}>{resolvedPeriod.label}</Text>
            </Text>
          </View>
        </View>

        {/* 3 TABS VIEW */}
        <View style={styles.subTabContainer}>
          <TouchableOpacity
            style={[styles.subTabBtn, activeTab === 'arus_kas' && styles.subTabActive]}
            onPress={() => setActiveTab('arus_kas')}
          >
            <Text style={[styles.subTabText, activeTab === 'arus_kas' && styles.subTabTextActive]}>
              Buku Kas
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.subTabBtn, activeTab === 'kategori' && styles.subTabActive]}
            onPress={() => setActiveTab('kategori')}
          >
            <Text style={[styles.subTabText, activeTab === 'kategori' && styles.subTabTextActive]}>
              Pos Anggaran
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.subTabBtn, activeTab === 'tagihan' && styles.subTabActive]}
            onPress={() => setActiveTab('tagihan')}
          >
            <Text style={[styles.subTabText, activeTab === 'tagihan' && styles.subTabTextActive]}>
              Tagihan Kelas
            </Text>
          </TouchableOpacity>
        </View>

        {/* TAB 1: BUKU KAS UMUM */}
        {activeTab === 'arus_kas' && (
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
              <View style={styles.pillRow}>
                <TouchableOpacity
                  style={[styles.pill, filterType === 'semua' && styles.pillActive]}
                  onPress={() => setFilterType('semua')}
                >
                  <Text style={[styles.pillText, filterType === 'semua' && styles.pillTextActive]}>
                    Semua ({dataPemasukanSiswa.length + dataPemasukanLainnya.length + dataPengeluaran.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pill, filterType === 'siswa' && styles.pillActiveGreen]}
                  onPress={() => setFilterType('siswa')}
                >
                  <Text style={[styles.pillText, filterType === 'siswa' && styles.pillTextActiveGreen]}>
                    Setoran Siswa ({dataPemasukanSiswa.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pill, filterType === 'lainnya' && styles.pillActiveTeal]}
                  onPress={() => setFilterType('lainnya')}
                >
                  <Text style={[styles.pillText, filterType === 'lainnya' && styles.pillTextActiveGreen]}>
                    Pemasukan Lain ({dataPemasukanLainnya.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pill, filterType === 'pengeluaran' && styles.pillActiveRed]}
                  onPress={() => setFilterType('pengeluaran')}
                >
                  <Text style={[styles.pillText, filterType === 'pengeluaran' && styles.pillTextActiveRed]}>
                    Pengeluaran ({dataPengeluaran.length})
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>

            <View style={styles.searchBox}>
              <Search size={15} color="#94a3b8" />
              <TextInput
                style={styles.searchInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Cari nama siswa / keterangan..."
                placeholderTextColor="#94a3b8"
              />
            </View>

            {isLoading ? (
              <ActivityIndicator size="large" color="#1E257F" style={{ marginTop: 24 }} />
            ) : unifiedTransactions.length === 0 ? (
              <Text style={styles.emptyText}>Tidak ada transaksi pada periode {resolvedPeriod.label}.</Text>
            ) : (
              unifiedTransactions.map((tx) => {
                const isMasuk = tx.tipe === 'masuk';
                return (
                  <View key={tx.id} style={styles.txItem}>
                    <View style={[styles.txIcon, isMasuk ? styles.txIconGreen : styles.txIconRed]}>
                      {isMasuk ? (
                        <ArrowDownLeft size={18} color="#059669" />
                      ) : (
                        <ArrowUpRight size={18} color="#e11d48" />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.txTitle}>{tx.kategori}</Text>
                      <Text style={styles.txParty}>{tx.pihak}</Text>
                      <Text style={styles.txSub}>
                        {formatIdDate(tx.tanggal, true)} • {tx.keterangan}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.txAmount, isMasuk ? styles.txAmountGreen : styles.txAmountRed]}>
                        {isMasuk ? '+' : '-'} Rp {formatRupiah(tx.nominal)}
                      </Text>
                      <View style={[styles.txBadge, isMasuk ? styles.txBadgeGreen : styles.txBadgeRed]}>
                        <Text style={[styles.txBadgeText, isMasuk ? { color: '#059669' } : { color: '#e11d48' }]}>
                          {isMasuk ? '+ Masuk' : '- Keluar'}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* TAB 2: RINCIAN POS ANGGARAN */}
        {activeTab === 'kategori' && (
          <View style={{ gap: 12 }}>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Rincian Sumber Pemasukan (Rp {formatRupiah(totalPemasukan)})</Text>
              {pemasukanPerSumber.map(([sumber, nom]) => {
                const pct = totalPemasukan > 0 ? Math.round((nom / totalPemasukan) * 100) : 0;
                return (
                  <View key={sumber} style={styles.catItem}>
                    <View style={styles.catHeader}>
                      <Text style={styles.catTitle}>{sumber}</Text>
                      <Text style={styles.catValue}>
                        Rp {formatRupiah(nom)} ({pct}%)
                      </Text>
                    </View>
                    <View style={styles.progressBar}>
                      <View style={[styles.progressFillGreen, { width: `${pct}%` }]} />
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Rincian Pos Pengeluaran (Rp {formatRupiah(totalPengeluaran)})</Text>
              {pengeluaranPerKategori.length === 0 ? (
                <Text style={styles.emptyText}>Belum ada data pengeluaran pada periode ini.</Text>
              ) : (
                pengeluaranPerKategori.map(([kat, nom]) => {
                  const pct = totalPengeluaran > 0 ? Math.round((nom / totalPengeluaran) * 100) : 0;
                  return (
                    <View key={kat} style={styles.catItem}>
                      <View style={styles.catHeader}>
                        <Text style={styles.catTitle}>{kat}</Text>
                        <Text style={styles.catValue}>
                          Rp {formatRupiah(nom)} ({pct}%)
                        </Text>
                      </View>
                      <View style={styles.progressBar}>
                        <View style={[styles.progressFill, { width: `${pct}%` }]} />
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </View>
        )}

        {/* TAB 3: REALISASI TAGIHAN & TUNGGAKAN PER KELAS */}
        {activeTab === 'tagihan' && (
          <View style={{ gap: 10 }}>
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                <Users size={16} color="#1E257F" />
                <Text style={[styles.sectionTitle, { marginBottom: 0, borderBottomWidth: 0, paddingBottom: 0, flex: 1 }]}>
                  Tagihan {resolvedPeriod.semesterTagihan} (TP {tahunPelajaranFilter})
                </Text>
              </View>
              <View style={styles.tagihanSummaryGrid}>
                <View style={styles.tagihanBox}>
                  <Text style={styles.tagihanBoxLabel}>
                    Target ({tagihanSummary.grandSiswa} Siswa • {Math.round(resolvedPeriod.targetPersen * 100)}%)
                  </Text>
                  <Text style={styles.tagihanBoxVal}>Rp {formatRupiah(tagihanSummary.grandTarget)}</Text>
                </View>
                <View style={[styles.tagihanBox, { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' }]}>
                  <Text style={[styles.tagihanBoxLabel, { color: '#047857' }]}>
                    Terealisasi ({tagihanSummary.persenRealisasi}%)
                  </Text>
                  <Text style={[styles.tagihanBoxVal, { color: '#059669' }]}>
                    Rp {formatRupiah(tagihanSummary.grandTerbayar)}
                  </Text>
                </View>
                <View style={[styles.tagihanBox, { backgroundColor: '#fff1f2', borderColor: '#fecdd3' }]}>
                  <Text style={[styles.tagihanBoxLabel, { color: '#be123c' }]}>Piutang / Tunggakan</Text>
                  <Text style={[styles.tagihanBoxVal, { color: '#e11d48' }]}>
                    Rp {formatRupiah(tagihanSummary.grandTunggakan)}
                  </Text>
                </View>
                <View style={[styles.tagihanBox, { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }]}>
                  <Text style={[styles.tagihanBoxLabel, { color: '#1E257F' }]}>Lunas / Cicil / Belum</Text>
                  <Text style={[styles.tagihanBoxVal, { color: '#1E257F' }]}>
                    {tagihanSummary.grandLunas} / {tagihanSummary.grandBelumLunas} / {tagihanSummary.grandBelumBayar}
                  </Text>
                </View>
              </View>
            </View>

            {tagihanSummary.perKelas.length === 0 ? (
              <Text style={styles.emptyText}>Belum ada data tagihan siswa aktif.</Text>
            ) : (
              tagihanSummary.perKelas.map((row: any) => {
                const pct = row.target > 0 ? Math.min(100, Math.round((row.terbayar / row.target) * 100)) : 0;
                return (
                  <View key={row.kelas} style={styles.kelasTagihanCard}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.kelasTagihanTitle}>
                        Kelas {row.kelas} ({row.jumlahSiswa} siswa)
                      </Text>
                      <View
                        style={[
                          styles.pctBadge,
                          pct >= 80
                            ? { backgroundColor: '#dcfce7' }
                            : pct >= 50
                            ? { backgroundColor: '#fef3c7' }
                            : { backgroundColor: '#ffe4e6' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.pctBadgeText,
                            pct >= 80
                              ? { color: '#166534' }
                              : pct >= 50
                              ? { color: '#92400e' }
                              : { color: '#9f1239' },
                          ]}
                        >
                          {pct}%
                        </Text>
                      </View>
                    </View>
                    <View style={styles.kelasTagihanMeta}>
                      <Text style={styles.kelasTagihanMetaText}>
                        Target: Rp {formatRupiah(row.target)}
                      </Text>
                      <Text style={[styles.kelasTagihanMetaText, { color: '#059669', fontWeight: '700' }]}>
                        Terbayar: Rp {formatRupiah(row.terbayar)}
                      </Text>
                      <Text style={[styles.kelasTagihanMetaText, { color: '#e11d48', fontWeight: '700' }]}>
                        Tunggakan: Rp {formatRupiah(row.tunggakan)}
                      </Text>
                    </View>
                    <Text style={styles.kelasTagihanStatus}>
                      Lunas: {row.lunas} • Cicil: {row.belumLunas} • Belum Bayar: {row.belumBayar}
                    </Text>
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {showDatePicker && (
        <DateTimePicker
          value={
            activeDatePickerField === 'start'
              ? parseDateString(customStartDate)
              : parseDateString(customEndDate)
          }
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handleDateChange}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: { backgroundColor: '#1E257F', paddingBottom: 16, paddingHorizontal: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  backBtn: { marginRight: 10 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#fff' },
  headerSubtitle: { color: '#e0e7ff', fontSize: 11.5, marginTop: 1 },

  content: { flex: 1, padding: 14 },

  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  kpiCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    elevation: 1,
  },
  kpiHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  kpiLabel: { fontSize: 11, fontWeight: 'bold', textTransform: 'uppercase' },
  kpiIcon: { width: 28, height: 28, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  kpiValue: { fontSize: 14.5, fontWeight: '800', marginBottom: 2 },
  kpiSub: { fontSize: 10, color: '#64748b' },

  saldoCard: {
    backgroundColor: '#1E257F',
    borderRadius: 16,
    padding: 15,
    marginBottom: 14,
    elevation: 3,
  },
  saldoLabel: { color: '#e0e7ff', fontSize: 11, fontWeight: 'bold', textTransform: 'uppercase' },
  saldoValue: { color: '#fff', fontSize: 21, fontWeight: '800', marginTop: 2 },
  saldoBadge: { backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  saldoBadgeText: { color: '#fff', fontSize: 11, fontWeight: 'bold' },
  saldoAwalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.16)',
  },
  saldoAwalText: { color: '#e0e7ff', fontSize: 11, fontWeight: '600' },

  filterCard: { backgroundColor: '#fff', borderRadius: 14, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  label: { fontSize: 11, fontWeight: 'bold', color: '#475569', marginBottom: 4 },
  pickerWrapperSM: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, overflow: 'hidden', height: 42, justifyContent: 'center' },
  datePickerBtn: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingHorizontal: 10, height: 42, flexDirection: 'row', alignItems: 'center' },
  datePickerBtnText: { fontSize: 12, color: '#1e293b', fontWeight: '600' },
  activePeriodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  activePeriodPillText: { fontSize: 11, color: '#475569', flex: 1 },

  subTabContainer: { flexDirection: 'row', backgroundColor: '#e2e8f0', padding: 4, borderRadius: 12, marginBottom: 12 },
  subTabBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  subTabActive: { backgroundColor: '#fff' },
  subTabText: { fontSize: 11.5, fontWeight: 'bold', color: '#64748b' },
  subTabTextActive: { color: '#1E257F' },

  pillRow: { flexDirection: 'row', gap: 6 },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' },
  pillActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  pillActiveGreen: { backgroundColor: '#059669', borderColor: '#059669' },
  pillActiveTeal: { backgroundColor: '#0d9488', borderColor: '#0d9488' },
  pillActiveRed: { backgroundColor: '#e11d48', borderColor: '#e11d48' },
  pillText: { fontSize: 11, fontWeight: 'bold', color: '#64748b' },
  pillTextActive: { color: '#fff' },
  pillTextActiveGreen: { color: '#fff' },
  pillTextActiveRed: { color: '#fff' },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 10,
    height: 40,
  },
  searchInput: { flex: 1, fontSize: 12, color: '#1e293b' },

  txItem: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  txIcon: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  txIconGreen: { backgroundColor: '#ecfdf5' },
  txIconRed: { backgroundColor: '#fff1f2' },
  txTitle: { fontSize: 12.5, fontWeight: 'bold', color: '#1e293b' },
  txParty: { fontSize: 11, fontWeight: '600', color: '#475569', marginTop: 1 },
  txSub: { fontSize: 10, color: '#94a3b8', marginTop: 2 },
  txAmount: { fontSize: 12, fontWeight: 'bold', marginBottom: 4 },
  txAmountGreen: { color: '#059669' },
  txAmountRed: { color: '#e11d48' },
  txBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  txBadgeGreen: { backgroundColor: '#ecfdf5' },
  txBadgeRed: { backgroundColor: '#fff1f2' },
  txBadgeText: { fontSize: 9.5, fontWeight: 'bold' },

  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  sectionTitle: { fontSize: 13.5, fontWeight: 'bold', color: '#1e293b', marginBottom: 12, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', paddingBottom: 8 },
  catItem: { marginBottom: 12 },
  catHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  catTitle: { fontSize: 12, fontWeight: 'bold', color: '#334155', flex: 1, paddingRight: 8 },
  catValue: { fontSize: 11, fontWeight: '600', color: '#64748b' },
  progressBar: { height: 6, backgroundColor: '#f1f5f9', borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: '#e11d48', borderRadius: 3 },
  progressFillGreen: { height: 6, backgroundColor: '#10b981', borderRadius: 3 },

  tagihanSummaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagihanBox: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 10,
  },
  tagihanBoxLabel: { fontSize: 10, fontWeight: '700', color: '#64748b' },
  tagihanBoxVal: { fontSize: 13, fontWeight: '800', color: '#0f172a', marginTop: 3 },

  kelasTagihanCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 6,
  },
  kelasTagihanTitle: { fontSize: 13.5, fontWeight: '800', color: '#1E257F' },
  pctBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  pctBadgeText: { fontSize: 11, fontWeight: '800' },
  kelasTagihanMeta: { gap: 2 },
  kelasTagihanMetaText: { fontSize: 11.5, color: '#475569' },
  kelasTagihanStatus: { fontSize: 10.5, color: '#64748b', borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 6 },

  emptyText: { textAlign: 'center', color: '#94a3b8', fontStyle: 'italic', marginTop: 24, fontSize: 12.5 },
  printBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    elevation: 2,
  },
  printBtnText: { color: '#1E257F', fontSize: 11.5, fontWeight: '800' },
  excelHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    elevation: 2,
  },
  excelHeaderBtnText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
});
