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
  KeyboardAvoidingView,
  Platform,
  Modal,
  RefreshControl,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../services/supabaseClient';
import { Picker } from '@react-native-picker/picker';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as XLSX from 'xlsx';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  ArrowUpRight,
  ChevronLeft,
  Save,
  Plus,
  Trash2,
  Edit3,
  Calendar,
  Search,
  Printer,
  Download,
  X,
  Sparkles,
  AlertCircle,
} from 'lucide-react-native';
import { router } from 'expo-router';
import CustomDatePicker from '../components/CustomDatePicker';

const KATEGORI_OPTIONS = [
  'Operasional & Utilitas',
  'Gaji & Honorarium',
  'Sarana & Prasarana',
  'Kegiatan Kesiswaan',
  'Konsumsi & Jamuan',
  'ATK & Cetak',
  'Perlengkapan Lab / TI',
  'Pemeliharaan & Kebersihan',
];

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

type PeriodMode = 'tahunan' | 'ganjil' | 'genap' | 'bulanan' | 'hari_ini' | 'kustom';

function buildTahunPelajaranOptions(currentYear: number): string[] {
  const list: string[] = [];
  for (let y = 2023; y <= currentYear + 1; y++) {
    list.push(`${y}/${y + 1}`);
  }
  return list;
}

function toLocalYmd(dateObj: Date) {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(
    dateObj.getDate()
  ).padStart(2, '0')}`;
}

function getAcademicPeriodFromYmd(ymd: string) {
  const parts = String(ymd || '').slice(0, 10).split('-');
  const now = new Date();
  const y = parts.length === 3 ? parseInt(parts[0], 10) || now.getFullYear() : now.getFullYear();
  const m = parts.length === 3 ? parseInt(parts[1], 10) || now.getMonth() + 1 : now.getMonth() + 1;
  const isGanjil = m >= 7;
  return {
    tahunPelajaran: isGanjil ? `${y}/${y + 1}` : `${y - 1}/${y}`,
    semester: isGanjil ? 'Ganjil' : 'Genap',
  };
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

function isMissingTableError(error: any) {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    msg.includes('could not find the table') ||
    (msg.includes('tb_pengeluaran') && (msg.includes('not found') || msg.includes('does not exist')))
  );
}

export default function PengeluaranScreen() {
  const insets = useSafeAreaInsets();
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const defaultTahun =
    today.getMonth() >= 6 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const tahunOptions = useMemo(() => buildTahunPelajaranOptions(currentYear), [currentYear]);

  // Filter Periode Terpadu (Default 1 Tahun Pelajaran)
  const [tahunPelajaranFilter, setTahunPelajaranFilter] = useState(defaultTahun);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('tahunan');
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [customStartDate, setCustomStartDate] = useState(
    toLocalYmd(new Date(today.getFullYear(), today.getMonth(), 1))
  );
  const [customEndDate, setCustomEndDate] = useState(
    toLocalYmd(new Date(today.getFullYear(), today.getMonth() + 1, 0))
  );
  const [filterKategori, setFilterKategori] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Date Picker untuk mode kustom
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [activeDatePickerField, setActiveDatePickerField] = useState<'start' | 'end'>('start');

  // Data & Metadata
  const [allPengeluaranYear, setAllPengeluaranYear] = useState<any[]>([]);
  const [dataLembaga, setDataLembaga] = useState<any>(null);
  const [kepsekInfo, setKepsekInfo] = useState({ nama: '', nip: '-' });
  const [bendaharaInfo, setBendaharaInfo] = useState({ nama: '', nip: '-' });
  const [canCrud, setCanCrud] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tableNotExists, setTableNotExists] = useState(false);

  // Modal Form Tambah / Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [inputTanggal, setInputTanggal] = useState(toLocalYmd(today));
  const [inputKategori, setInputKategori] = useState('Operasional & Utilitas');
  const [inputKategoriLainnya, setInputKategoriLainnya] = useState('');
  const [inputPenerima, setInputPenerima] = useState('');
  const [inputKeterangan, setInputKeterangan] = useState('');
  const [inputNominal, setInputNominal] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const inputDerivedPeriod = useMemo(() => getAcademicPeriodFromYmd(inputTanggal), [inputTanggal]);

  const resolvedPeriod = useMemo(() => {
    const parts = String(tahunPelajaranFilter || defaultTahun).split('/');
    const y1 = parseInt(parts[0], 10) || currentYear;
    const y2 = parseInt(parts[1], 10) || y1 + 1;

    if (periodMode === 'hari_ini') {
      const todayStr = toLocalYmd(new Date());
      return {
        startDate: todayStr,
        endDate: todayStr,
        label: `Hari Ini (${formatIdDate(todayStr, true)})`,
        fileTag: `Harian_${todayStr}`,
      };
    }

    if (periodMode === 'bulanan') {
      const mObj = ACADEMIC_MONTHS.find((m) => m.num === Number(selectedMonth)) || ACADEMIC_MONTHS[0];
      const targetYear = mObj.num >= 7 ? y1 : y2;
      const lastDay = new Date(targetYear, mObj.num, 0).getDate();
      return {
        startDate: `${targetYear}-${String(mObj.num).padStart(2, '0')}-01`,
        endDate: `${targetYear}-${String(mObj.num).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
        label: `Bulan ${mObj.label} ${targetYear}`,
        fileTag: `${mObj.label}_${targetYear}`,
      };
    }

    if (periodMode === 'ganjil') {
      return {
        startDate: `${y1}-07-01`,
        endDate: `${y1}-12-31`,
        label: `Semester Ganjil (Jul – Des ${y1})`,
        fileTag: `Semester_Ganjil`,
      };
    }

    if (periodMode === 'genap') {
      return {
        startDate: `${y2}-01-01`,
        endDate: `${y2}-06-30`,
        label: `Semester Genap (Jan – Jun ${y2})`,
        fileTag: `Semester_Genap`,
      };
    }

    if (periodMode === 'tahunan') {
      return {
        startDate: `${y1}-07-01`,
        endDate: `${y2}-06-30`,
        label: `1 Tahun Pelajaran (Jul ${y1} – Jun ${y2})`,
        fileTag: `Tahunan`,
      };
    }

    const safeStart = customStartDate || `${y1}-07-01`;
    const safeEnd = customEndDate || `${y2}-06-30`;
    return {
      startDate: safeStart,
      endDate: safeEnd,
      label: `${formatIdDate(safeStart, true)} s/d ${formatIdDate(safeEnd, true)}`,
      fileTag: `${safeStart}_sd_${safeEnd}`,
    };
  }, [tahunPelajaranFilter, periodMode, selectedMonth, customStartDate, customEndDate, defaultTahun, currentYear]);

  const monthOptionsForTp = useMemo(() => {
    const parts = String(tahunPelajaranFilter || defaultTahun).split('/');
    const y1 = parseInt(parts[0], 10) || currentYear;
    const y2 = parseInt(parts[1], 10) || y1 + 1;
    return ACADEMIC_MONTHS.map((m) => ({
      num: m.num,
      label: `${m.label} ${m.num >= 7 ? y1 : y2}`,
    }));
  }, [tahunPelajaranFilter, defaultTahun, currentYear]);

  useEffect(() => {
    const initMetadata = async () => {
      try {
        const storedUser = await AsyncStorage.getItem('user_guru');
        const storedRoles = await AsyncStorage.getItem('user_roles');
        const userObj = storedUser ? JSON.parse(storedUser) : null;
        const rolesArr: string[] = storedRoles ? JSON.parse(storedRoles) : [];
        const roleStrings = [...rolesArr, userObj?.role, userObj?.jabatan, userObj?.jabatan_utama]
          .filter(Boolean)
          .map((r) => String(r).toLowerCase());

        const [lembagaRes, jabatanRes] = await Promise.all([
          supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
          supabase
            .from('jabatan_guru')
            .select(
              'guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, data_guru(nama, nip, tanggal_keluar)'
            ),
        ]);

        const lembaga = lembagaRes.data || null;
        if (lembaga) setDataLembaga(lembaga);

        const activeJab = (jabatanRes.data || []).filter((j: any) => !j.data_guru?.tanggal_keluar);

        if (userObj?.id) {
          const myJab: any = activeJab.find((j: any) => Number(j.guru_id) === Number(userObj.id));
          if (myJab) {
            [myJab.jabatan_utama, myJab.jabatan_lain_1, myJab.jabatan_lain_2, myJab.jabatan_lain_3]
              .filter(Boolean)
              .forEach((r) => roleStrings.push(String(r).toLowerCase()));
          }
        }
        const isKepsek = roleStrings.some((r) => r.includes('kepala sekolah') || r.includes('kepsek'));
        const isEditor = roleStrings.some(
          (r) =>
            r.includes('operator') ||
            r.includes('bendahara') ||
            r.includes('admin') ||
            r.includes('tata usaha') ||
            r === 'tu'
        );
        if (isKepsek && !isEditor) {
          setCanCrud(false);
        }

        const kepRow: any = activeJab.find((j: any) =>
          [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .match(/kepala sekolah|kepsek/)
        );
        setKepsekInfo({
          nama: lembaga?.kepala_sekolah || lembaga?.nama_kepsek || kepRow?.data_guru?.nama || '',
          nip: lembaga?.nip_kepsek || kepRow?.data_guru?.nip || '-',
        });

        const bendRow: any =
          activeJab.find((j: any) =>
            [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r: any) => String(r).toLowerCase())
              .some((r: string) => r.includes('bendahara') && !r.includes('panitia'))
          ) ||
          activeJab.find((j: any) =>
            [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .join(' ')
              .toLowerCase()
              .includes('bendahara')
          );
        setBendaharaInfo({
          nama: bendRow?.data_guru?.nama || '',
          nip: bendRow?.data_guru?.nip || '-',
        });
      } catch (e) {
        console.error('Error init Pengeluaran mobile:', e);
      }
    };
    initMetadata();
  }, []);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('tb_pengeluaran')
        .select('*')
        .eq('tahun_pelajaran', tahunPelajaranFilter)
        .order('tanggal', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) {
        if (isMissingTableError(error)) {
          setTableNotExists(true);
          setAllPengeluaranYear([]);
          return;
        }
        throw error;
      }

      setTableNotExists(false);
      setAllPengeluaranYear(data || []);
    } catch {
      Alert.alert('Error', 'Gagal memuat data pengeluaran sekolah.');
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [tahunPelajaranFilter]);

  const handleTahunChange = (nextTp: string) => {
    setTahunPelajaranFilter(nextTp);
    if (periodMode === 'hari_ini' && nextTp !== defaultTahun) {
      setPeriodMode('tahunan');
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

  const parseDateString = (dateStr: string) => {
    if (!dateStr) return new Date();
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? new Date() : d;
  };

  const handleCustomDateChange = (event: any, selectedDate?: Date) => {
    if (Platform.OS === 'android') setShowDatePicker(false);
    if (event.type === 'set' && selectedDate) {
      const s = toLocalYmd(selectedDate);
      if (activeDatePickerField === 'start') setCustomStartDate(s);
      else setCustomEndDate(s);
      if (Platform.OS === 'ios') setShowDatePicker(false);
    } else if (event.type === 'dismissed') {
      setShowDatePicker(false);
    }
  };

  const availableKategoriOptions = useMemo(() => {
    const set = new Set<string>(KATEGORI_OPTIONS);
    allPengeluaranYear.forEach((item) => {
      if (item.kategori) set.add(item.kategori);
    });
    return Array.from(set);
  }, [allPengeluaranYear]);

  const filteredPengeluaran = useMemo(() => {
    return allPengeluaranYear.filter((item) => {
      const tgl = String(item.tanggal || '').slice(0, 10);
      if (resolvedPeriod.startDate && tgl < resolvedPeriod.startDate) return false;
      if (resolvedPeriod.endDate && tgl > resolvedPeriod.endDate) return false;
      if (filterKategori !== 'Semua' && item.kategori !== filterKategori) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const kat = (item.kategori || '').toLowerCase();
        const pen = (item.penerima || '').toLowerCase();
        const ket = (item.keterangan || '').toLowerCase();
        if (!kat.includes(q) && !pen.includes(q) && !ket.includes(q)) return false;
      }
      return true;
    });
  }, [allPengeluaranYear, resolvedPeriod, filterKategori, searchQuery]);

  const formatRupiah = (num: number) => (num || 0).toLocaleString('id-ID');

  const totalNominal = useMemo(
    () => filteredPengeluaran.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0),
    [filteredPengeluaran]
  );

  const kategoriBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    filteredPengeluaran.forEach((item) => {
      const k = item.kategori || 'Lainnya';
      map[k] = (map[k] || 0) + (Number(item.nominal) || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [filteredPengeluaran]);

  const handleOpenAddModal = () => {
    setEditingId(null);
    setInputTanggal(toLocalYmd(new Date()));
    setInputKategori('Operasional & Utilitas');
    setInputKategoriLainnya('');
    setInputPenerima('');
    setInputKeterangan('');
    setInputNominal('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: any) => {
    setEditingId(item.id);
    setInputTanggal(String(item.tanggal || toLocalYmd(new Date())).slice(0, 10));
    if (KATEGORI_OPTIONS.includes(item.kategori)) {
      setInputKategori(item.kategori);
      setInputKategoriLainnya('');
    } else {
      setInputKategori('Lainnya');
      setInputKategoriLainnya(item.kategori || '');
    }
    setInputPenerima(item.penerima || '');
    setInputKeterangan(item.keterangan || '');
    setInputNominal(item.nominal ? formatRupiah(Number(item.nominal)) : '');
    setIsModalOpen(true);
  };

  const handleSubmit = async () => {
    const nominalValue = parseInt(String(inputNominal).replace(/[^0-9]/g, ''), 10);
    if (!nominalValue || nominalValue <= 0) {
      return Alert.alert('Validasi', 'Nominal pengeluaran harus lebih dari Rp 0.');
    }

    const finalKategori = inputKategori === 'Lainnya' ? inputKategoriLainnya.trim() : inputKategori;
    if (!finalKategori) {
      return Alert.alert('Validasi', 'Kategori pengeluaran wajib diisi.');
    }

    const derived = getAcademicPeriodFromYmd(inputTanggal);
    const payload = {
      tanggal: inputTanggal,
      kategori: finalKategori,
      penerima: inputPenerima.trim() || null,
      keterangan: inputKeterangan.trim() || null,
      nominal: nominalValue,
      tahun_pelajaran: derived.tahunPelajaran,
      semester: derived.semester,
    };

    setIsSubmitting(true);
    try {
      if (editingId) {
        const { error } = await supabase.from('tb_pengeluaran').update(payload).eq('id', editingId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('tb_pengeluaran').insert([payload]);
        if (error) {
          if (isMissingTableError(error)) {
            setTableNotExists(true);
            Alert.alert(
              'Tabel Belum Dibuat',
              'Tabel tb_pengeluaran belum dibuat di Supabase. Silakan jalankan file Backend/setup_tb_pengeluaran.sql di Supabase SQL Editor.'
            );
            return;
          }
          throw error;
        }
      }

      setIsModalOpen(false);
      Alert.alert(
        'Berhasil',
        `${editingId ? 'Data pengeluaran diperbarui' : 'Pengeluaran berhasil dicatat'} (Semester ${derived.semester} TP ${derived.tahunPelajaran}).`
      );

      if (derived.tahunPelajaran !== tahunPelajaranFilter) {
        setTahunPelajaranFilter(derived.tahunPelajaran);
      } else {
        await fetchData();
      }
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal menyimpan data pengeluaran.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = (item: any) => {
    Alert.alert(
      'Hapus Pengeluaran?',
      `Hapus transaksi ${item.kategori} sebesar Rp ${formatRupiah(Number(item.nominal))}?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            setIsLoading(true);
            try {
              const { error } = await supabase.from('tb_pengeluaran').delete().eq('id', item.id);
              if (error) throw error;
              await fetchData();
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Gagal menghapus data.');
            } finally {
              setIsLoading(false);
            }
          },
        },
      ]
    );
  };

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

      const schoolName = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';
      const schoolAddress =
        dataLembaga?.alamat || 'Dusun Sukaseneng RT 025 RW 010 Desa Compreng Kec. Compreng Kab. Subang';
      const kotaCetak = dataLembaga?.kabupaten || 'Subang';

      const rowsHtml = filteredPengeluaran
        .map(
          (item, idx) => `
          <tr>
            <td style="border:1px solid #000;padding:4px;text-align:center;">${idx + 1}</td>
            <td style="border:1px solid #000;padding:4px;white-space:nowrap;">${formatIdDate(item.tanggal, true)}</td>
            <td style="border:1px solid #000;padding:4px;font-weight:bold;">${item.kategori}</td>
            <td style="border:1px solid #000;padding:4px;">${item.penerima ? `<b>${item.penerima}</b> — ` : ''}${item.keterangan || '-'}</td>
            <td style="border:1px solid #000;padding:4px;text-align:right;font-weight:bold;white-space:nowrap;">Rp ${formatRupiah(Number(item.nominal))}</td>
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
            .kop { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 12px; }
            .kop-text { flex: 1; text-align: center; }
            .kop-text h1 { font-size: 15px; margin: 2px 0; text-transform: uppercase; }
            .kop-text p { font-size: 10px; margin: 1px 0; }
            table { width: 100%; border-collapse: collapse; font-size: 10px; margin-top: 8px; }
            th { border: 1px solid #000; background: #f3f4f6; padding: 5px 4px; text-align: left; }
          </style>
        </head>
        <body>
          <div class="kop">
            ${dataLembaga?.logo_url ? `<img src="${dataLembaga.logo_url}" style="width:52px;height:52px;object-fit:contain;" />` : ''}
            <div class="kop-text">
              <p style="font-weight:bold;text-transform:uppercase;">${dataLembaga?.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}</p>
              <h1>${schoolName}</h1>
              <p>${schoolAddress}</p>
            </div>
          </div>
          <div style="text-align:center;margin-bottom:10px;">
            <h2 style="font-size:12.5px;text-decoration:underline;margin:0;">LAPORAN PENGELUARAN KAS SEKOLAH</h2>
            <p style="font-size:10px;margin:3px 0;">Periode: <b>${resolvedPeriod.label}</b> • TP: <b>${tahunPelajaranFilter}</b></p>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:24px;text-align:center;">No</th>
                <th style="width:72px;">Tanggal</th>
                <th style="width:110px;">Kategori Pos</th>
                <th>Penerima &amp; Uraian</th>
                <th style="width:95px;text-align:right;">Nominal (Rp)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || '<tr><td colspan="5" style="border:1px solid #000;padding:10px;text-align:center;">Tidak ada data</td></tr>'}
              <tr style="background:#f3f4f6;font-weight:bold;">
                <td colspan="4" style="border:1px solid #000;padding:5px;text-align:right;">TOTAL PENGELUARAN</td>
                <td style="border:1px solid #000;padding:5px;text-align:right;">Rp ${formatRupiah(totalNominal)}</td>
              </tr>
            </tbody>
          </table>
          <div style="margin-top:26px;display:flex;justify-content:space-between;font-size:10px;">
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
      Alert.alert('Gagal Cetak', err?.message || 'Gagal mencetak laporan.');
    }
  };

  const handleExportExcel = async () => {
    if (filteredPengeluaran.length === 0) {
      Alert.alert('Data Kosong', 'Tidak ada data pengeluaran untuk diekspor.');
      return;
    }
    try {
      const wb = XLSX.utils.book_new();
      const schoolName = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';

      const sheetRingkasan = [
        ['LAPORAN PENGELUARAN KAS SEKOLAH'],
        [schoolName],
        [`Periode: ${resolvedPeriod.label} | TP: ${tahunPelajaranFilter}`],
        [],
        ['KATEGORI POS', 'NOMINAL (Rp)', 'PERSENTASE (%)'],
        ...kategoriBreakdown.map(([kat, nom]) => [
          kat,
          nom,
          totalNominal > 0 ? Math.round((nom / totalNominal) * 100) : 0,
        ]),
        ['TOTAL', totalNominal, 100],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetRingkasan), 'Ringkasan Kategori');

      const sheetRincian = [
        ['No', 'Tanggal', 'Kategori Pos', 'Penerima', 'Keterangan', 'Tahun Pelajaran', 'Nominal (Rp)'],
        ...filteredPengeluaran.map((item, idx) => [
          idx + 1,
          item.tanggal,
          item.kategori,
          item.penerima || '-',
          item.keterangan || '-',
          item.tahun_pelajaran || tahunPelajaranFilter,
          Number(item.nominal) || 0,
        ]),
        ['', '', '', '', '', 'TOTAL', totalNominal],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetRincian), 'Rincian Pengeluaran');

      const wbout = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const safeTp = tahunPelajaranFilter.replace('/', '-');
      const fileUri = `${FileSystem.cacheDirectory}Pengeluaran_${safeTp}_${resolvedPeriod.fileTag}.xlsx`;
      await FileSystem.writeAsStringAsync(fileUri, wbout, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: 'Ekspor Pengeluaran Sekolah (Excel)',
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
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Pengeluaran Sekolah</Text>
            <Text style={styles.headerSubtitle}>Operasional, Honor, Sarana &amp; Kegiatan</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity onPress={handleExportExcel} style={styles.excelHeaderBtn}>
              <Download size={15} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity onPress={handlePrintReport} style={styles.printHeaderBtn}>
              <Printer size={15} color="#1E257F" />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingBottom: Math.max(96, insets.bottom + 80) }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchData();
            }}
            colors={['#1E257F']}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {tableNotExists && (
          <View style={styles.warningCard}>
            <AlertCircle size={18} color="#b45309" style={{ marginTop: 1 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.warningTitle}>Tabel tb_pengeluaran Belum Dibuat</Text>
              <Text style={styles.warningText}>
                Jalankan file Backend/setup_tb_pengeluaran.sql di Supabase SQL Editor untuk mengaktifkan pencatatan pengeluaran.
              </Text>
            </View>
          </View>
        )}

        {/* SUMMARY BANNER */}
        <View style={styles.summaryCard}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={styles.summaryLabel}>Total Pengeluaran</Text>
              <Text style={styles.summaryValue}>Rp {formatRupiah(totalNominal)}</Text>
            </View>
            <View style={styles.summaryBadge}>
              <Text style={styles.summaryBadgeText}>{filteredPengeluaran.length} Transaksi</Text>
            </View>
          </View>
          <Text style={styles.summaryPeriod}>
            {resolvedPeriod.label} • TP {tahunPelajaranFilter}
          </Text>
        </View>

        {/* FILTER PERIODE TERPADU */}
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
                  <Picker.Item label="1 Tahun Pelajaran" value="tahunan" />
                  <Picker.Item label="Semester Ganjil" value="ganjil" />
                  <Picker.Item label="Semester Genap" value="genap" />
                  <Picker.Item label="Bulanan" value="bulanan" />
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
                <Picker selectedValue={selectedMonth} onValueChange={(v) => setSelectedMonth(Number(v))}>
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
                  onPress={() => {
                    setActiveDatePickerField('start');
                    setShowDatePicker(true);
                  }}
                >
                  <Calendar size={14} color="#1E257F" style={{ marginRight: 6 }} />
                  <Text style={styles.datePickerBtnText}>{formatIdDate(customStartDate, true)}</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Sampai Tanggal</Text>
                <TouchableOpacity
                  style={styles.datePickerBtn}
                  onPress={() => {
                    setActiveDatePickerField('end');
                    setShowDatePicker(true);
                  }}
                >
                  <Calendar size={14} color="#1E257F" style={{ marginRight: 6 }} />
                  <Text style={styles.datePickerBtnText}>{formatIdDate(customEndDate, true)}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          <View style={{ marginTop: 10 }}>
            <Text style={styles.label}>Kategori Pos</Text>
            <View style={styles.pickerWrapperSM}>
              <Picker selectedValue={filterKategori} onValueChange={setFilterKategori}>
                <Picker.Item label="Semua Kategori Pos" value="Semua" />
                {availableKategoriOptions.map((k) => (
                  <Picker.Item key={k} label={k} value={k} />
                ))}
              </Picker>
            </View>
          </View>

          <View style={styles.searchBox}>
            <Search size={15} color="#94a3b8" />
            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Cari kategori / penerima / keterangan..."
              placeholderTextColor="#94a3b8"
            />
          </View>
        </View>

        {/* DAFTAR RIWAYAT PENGELUARAN */}
        {isLoading ? (
          <ActivityIndicator size="large" color="#1E257F" style={{ marginTop: 24 }} />
        ) : filteredPengeluaran.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Belum ada data pengeluaran</Text>
            <Text style={styles.emptyText}>Tidak ditemukan transaksi pada periode {resolvedPeriod.label}.</Text>
          </View>
        ) : (
          filteredPengeluaran.map((item) => (
            <View key={item.id} style={styles.listItem}>
              <View style={styles.listIcon}>
                <ArrowUpRight size={18} color="#e11d48" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.listTitle}>{item.kategori}</Text>
                {item.penerima ? <Text style={styles.listRecipient}>Kepada: {item.penerima}</Text> : null}
                <Text style={styles.listSub}>
                  {formatIdDate(item.tanggal, true)} • {item.keterangan || 'Tanpa keterangan'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Text style={styles.listAmount}>- Rp {formatRupiah(Number(item.nominal))}</Text>
                {canCrud && (
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity onPress={() => handleOpenEditModal(item)} style={styles.btnEditMini}>
                      <Edit3 size={14} color="#1E257F" />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDelete(item)} style={styles.btnTrashMini}>
                      <Trash2 size={14} color="#dc2626" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* FAB TAMBAH PENGELUARAN */}
      {canCrud && (
        <TouchableOpacity
          style={[styles.fabAdd, { bottom: Math.max(20, insets.bottom + 12) }]}
          onPress={handleOpenAddModal}
          activeOpacity={0.85}
        >
          <Plus size={18} color="#fff" />
          <Text style={styles.fabAddText}>Catat Pengeluaran</Text>
        </TouchableOpacity>
      )}

      {/* MODAL TAMBAH / EDIT PENGELUARAN */}
      <Modal visible={isModalOpen} transparent animationType="slide" onRequestClose={() => setIsModalOpen(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingId ? 'Edit Pengeluaran Sekolah' : 'Catat Pengeluaran Sekolah'}
              </Text>
              <TouchableOpacity onPress={() => setIsModalOpen(false)} style={styles.modalCloseBtn}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
              <CustomDatePicker label="Tanggal Pengeluaran" value={inputTanggal} onChange={setInputTanggal} />

              <View style={styles.periodHintPill}>
                <Sparkles size={13} color="#1E257F" />
                <Text style={styles.periodHintText}>
                  Otomatis tercatat di:{' '}
                  <Text style={{ fontWeight: '800' }}>
                    Semester {inputDerivedPeriod.semester} • TP {inputDerivedPeriod.tahunPelajaran}
                  </Text>
                </Text>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Kategori Pos</Text>
                <View style={styles.pickerWrapper}>
                  <Picker selectedValue={inputKategori} onValueChange={setInputKategori}>
                    {KATEGORI_OPTIONS.map((opt) => (
                      <Picker.Item key={opt} label={opt} value={opt} />
                    ))}
                    <Picker.Item label="Lainnya (Ketik Manual)..." value="Lainnya" />
                  </Picker>
                </View>
              </View>

              {inputKategori === 'Lainnya' && (
                <View style={styles.formGroup}>
                  <TextInput
                    style={styles.inputBox}
                    placeholder="Ketik nama kategori pengeluaran..."
                    value={inputKategoriLainnya}
                    onChangeText={setInputKategoriLainnya}
                  />
                </View>
              )}

              <View style={styles.formGroup}>
                <Text style={styles.label}>Penerima / Toko / Vendor (Opsional)</Text>
                <TextInput
                  style={styles.inputBox}
                  placeholder="Contoh: Toko ATK Berkah, PLN, Pak Ahmad..."
                  value={inputPenerima}
                  onChangeText={setInputPenerima}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Nominal (Rp)</Text>
                <TextInput
                  style={styles.inputBoxMoney}
                  keyboardType="numeric"
                  placeholder="0"
                  value={inputNominal}
                  onChangeText={(t) => {
                    const val = t.replace(/[^0-9]/g, '');
                    setInputNominal(val ? formatRupiah(parseInt(val, 10)) : '');
                  }}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Keterangan / Uraian (Opsional)</Text>
                <TextInput
                  style={styles.textArea}
                  multiline
                  numberOfLines={3}
                  placeholder="Rincian barang, jasa, atau keperluan..."
                  value={inputKeterangan}
                  onChangeText={setInputKeterangan}
                  textAlignVertical="top"
                />
              </View>
            </ScrollView>

            <View style={[styles.modalFooter, { paddingBottom: Math.max(16, insets.bottom) }]}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsModalOpen(false)}
                disabled={isSubmitting}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnSave} onPress={handleSubmit} disabled={isSubmitting}>
                {isSubmitting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Save size={16} color="#fff" />
                    <Text style={styles.btnSaveText}>
                      {editingId ? 'Simpan Perubahan' : 'Simpan Pengeluaran'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {showDatePicker && (
        <DateTimePicker
          value={
            activeDatePickerField === 'start'
              ? parseDateString(customStartDate)
              : parseDateString(customEndDate)
          }
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handleCustomDateChange}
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
  excelHeaderBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#059669',
    justifyContent: 'center',
    alignItems: 'center',
  },
  printHeaderBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },

  content: { flex: 1, padding: 14 },

  warningCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  warningTitle: { fontSize: 12.5, fontWeight: '800', color: '#92400e', marginBottom: 2 },
  warningText: { fontSize: 11.5, color: '#78350f', lineHeight: 16 },

  summaryCard: {
    backgroundColor: '#be123c',
    borderRadius: 16,
    padding: 15,
    marginBottom: 12,
    elevation: 3,
  },
  summaryLabel: { color: '#ffe4e6', fontSize: 11, fontWeight: 'bold', textTransform: 'uppercase' },
  summaryValue: { color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 2 },
  summaryBadge: { backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  summaryBadgeText: { color: '#fff', fontSize: 11, fontWeight: 'bold' },
  summaryPeriod: {
    color: '#ffe4e6',
    fontSize: 11,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
    fontWeight: '600',
  },

  filterCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  label: { fontSize: 11, fontWeight: 'bold', color: '#475569', marginBottom: 4 },
  pickerWrapperSM: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    overflow: 'hidden',
    height: 42,
    justifyContent: 'center',
  },
  datePickerBtn: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
  },
  datePickerBtnText: { fontSize: 12, color: '#1e293b', fontWeight: '600' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 10,
    marginTop: 10,
    height: 40,
  },
  searchInput: { flex: 1, fontSize: 12, color: '#1e293b' },

  emptyBox: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: '#475569' },
  emptyText: { fontSize: 11.5, color: '#94a3b8', marginTop: 4, textAlign: 'center' },

  listItem: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  listIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#fff1f2',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  listTitle: { fontSize: 13.5, fontWeight: '800', color: '#1e293b' },
  listRecipient: { fontSize: 11.5, fontWeight: '700', color: '#be123c', marginTop: 1 },
  listSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  listAmount: { fontSize: 13, fontWeight: '800', color: '#e11d48' },
  btnEditMini: { padding: 6, borderRadius: 8, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe' },
  btnTrashMini: { padding: 6, borderRadius: 8, backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca' },

  fabAdd: {
    position: 'absolute',
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1E257F',
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 30,
    elevation: 6,
  },
  fabAddText: { color: '#fff', fontSize: 13, fontWeight: '800' },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#1E257F' },
  modalCloseBtn: { padding: 4 },
  modalBody: { padding: 18 },
  periodHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 14,
  },
  periodHintText: { fontSize: 11, color: '#1E257F', flex: 1 },
  formGroup: { marginBottom: 14 },
  pickerWrapper: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    overflow: 'hidden',
  },
  inputBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 12,
    fontSize: 13.5,
    color: '#1e293b',
  },
  inputBoxMoney: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 10,
    padding: 12,
    fontSize: 20,
    fontWeight: '800',
    color: '#e11d48',
    textAlign: 'right',
  },
  textArea: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 12,
    fontSize: 13,
    color: '#1e293b',
    minHeight: 74,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  modalCancelBtn: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCancelBtnText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  btnSave: {
    flex: 1,
    backgroundColor: '#1E257F',
    borderRadius: 10,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  btnSaveText: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
});
