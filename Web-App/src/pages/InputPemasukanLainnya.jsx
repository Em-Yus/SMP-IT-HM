import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import {
  Receipt,
  Search,
  RefreshCw,
  Printer,
  Calendar,
  Trash2,
  Plus,
  Save,
  Edit3,
  Download,
  X,
  ArrowDownLeft,
  Layers,
  Award,
  Sparkles,
} from 'lucide-react';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

const SUMBER_DANA_OPTIONS = [
  'BOS Reguler',
  'BOSDA',
  'Bantuan Yayasan',
  'Donatur / Infaq',
  'Koperasi Sekolah',
  'Bantuan Pemerintah',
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

function buildTahunPelajaranOptions(currentYear) {
  const list = [];
  for (let y = 2023; y <= currentYear + 1; y++) {
    list.push(`${y}/${y + 1}`);
  }
  return list;
}

function toLocalYmd(dateObj) {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(
    dateObj.getDate()
  ).padStart(2, '0')}`;
}

function getAcademicPeriodFromYmd(ymd) {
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

export default function InputPemasukanLainnya() {
  const stickyHeaderRef = useStickyPageHeader();
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const defaultTahun =
    today.getMonth() >= 6 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const tahunOptions = useMemo(() => buildTahunPelajaranOptions(currentYear), [currentYear]);

  // Main Data & Metadata
  const [allPemasukanYear, setAllPemasukanYear] = useState([]);
  const [dataLembaga, setDataLembaga] = useState(null);
  const [kepsekInfo, setKepsekInfo] = useState({ nama: '', nip: '-' });
  const [bendaharaInfo, setBendaharaInfo] = useState({ nama: '', nip: '-' });
  const [canCrud, setCanCrud] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  // Filter Periode Terpadu (Default: 1 Tahun Pelajaran agar dana BOS/Donatur langsung terlihat)
  const [tahunPelajaranFilter, setTahunPelajaranFilter] = useState(defaultTahun);
  const [periodMode, setPeriodMode] = useState('tahunan'); // 'tahunan' | 'ganjil' | 'genap' | 'bulanan' | 'hari_ini' | 'kustom'
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [customStartDate, setCustomStartDate] = useState(
    toLocalYmd(new Date(today.getFullYear(), today.getMonth(), 1))
  );
  const [customEndDate, setCustomEndDate] = useState(
    toLocalYmd(new Date(today.getFullYear(), today.getMonth() + 1, 0))
  );
  const [filterSumber, setFilterSumber] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal Tambah / Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [inputTanggal, setInputTanggal] = useState(toLocalYmd(today));
  const [inputSumberDana, setInputSumberDana] = useState('BOS Reguler');
  const [inputSumberLainnya, setInputSumberLainnya] = useState('');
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
        label: `Hari Ini (${formatIdDate(todayStr)})`,
        fileTag: `Harian_${todayStr}`,
      };
    }

    if (periodMode === 'bulanan') {
      const mObj = ACADEMIC_MONTHS.find((m) => m.num === Number(selectedMonth)) || ACADEMIC_MONTHS[0];
      const targetYear = mObj.num >= 7 ? y1 : y2;
      const lastDay = new Date(targetYear, mObj.num, 0).getDate();
      const startStr = `${targetYear}-${String(mObj.num).padStart(2, '0')}-01`;
      const endStr = `${targetYear}-${String(mObj.num).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      return {
        startDate: startStr,
        endDate: endStr,
        label: `Bulan ${mObj.label} ${targetYear}`,
        fileTag: `${mObj.label}_${targetYear}`,
      };
    }

    if (periodMode === 'ganjil') {
      return {
        startDate: `${y1}-07-01`,
        endDate: `${y1}-12-31`,
        label: `Semester Ganjil (Juli – Desember ${y1})`,
        fileTag: `Semester_Ganjil`,
      };
    }

    if (periodMode === 'genap') {
      return {
        startDate: `${y2}-01-01`,
        endDate: `${y2}-06-30`,
        label: `Semester Genap (Januari – Juni ${y2})`,
        fileTag: `Semester_Genap`,
      };
    }

    if (periodMode === 'tahunan') {
      return {
        startDate: `${y1}-07-01`,
        endDate: `${y2}-06-30`,
        label: `1 Tahun Pelajaran (Juli ${y1} – Juni ${y2})`,
        fileTag: `Tahunan`,
      };
    }

    const safeStart = customStartDate || `${y1}-07-01`;
    const safeEnd = customEndDate || `${y2}-06-30`;
    return {
      startDate: safeStart,
      endDate: safeEnd,
      label: `${formatIdDate(safeStart)} s/d ${formatIdDate(safeEnd)}`,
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
    const fetchMetadata = async () => {
      try {
        // Cek role: Kepala Sekolah murni (non-Bendahara/Operator/Admin) bersifat read-only + cetak/ekspor
        const storedUser = localStorage.getItem('user_guru') || localStorage.getItem('user');
        const storedRoles = localStorage.getItem('user_roles');
        const userObj = storedUser ? JSON.parse(storedUser) : null;
        const rolesArr = storedRoles ? JSON.parse(storedRoles) : [];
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

        const activeJab = (jabatanRes.data || []).filter((j) => !j.data_guru?.tanggal_keluar);

        if (userObj?.id) {
          const myJab = activeJab.find((j) => Number(j.guru_id) === Number(userObj.id));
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

        const kepRow = activeJab.find((j) =>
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

        const bendRow =
          activeJab.find((j) =>
            [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r) => String(r).toLowerCase())
              .some((r) => r.includes('bendahara sekolah'))
          ) ||
          activeJab.find((j) =>
            [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r) => String(r).toLowerCase())
              .some((r) => r.includes('bendahara') && !r.includes('bos') && !r.includes('panitia'))
          ) ||
          activeJab.find((j) =>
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
      } catch (err) {
        console.error('Error fetch metadata InputPemasukanLainnya:', err);
      }
    };
    fetchMetadata();
  }, []);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      // Query seluruh pemasukan pada TP terpilih (tidak mengunci kolom semester agar data lama 'Tahunan' & baru 'Ganjil/Genap' semua tampil)
      const { data, error } = await supabase
        .from('tb_pemasukan_lainnya')
        .select('*')
        .eq('tahun_pelajaran', tahunPelajaranFilter)
        .order('tanggal', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) throw error;
      setAllPemasukanYear(data || []);
    } catch (err) {
      console.error(err);
      Swal.fire('Error', 'Gagal memuat data pemasukan lainnya.', 'error');
      setAllPemasukanYear([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [tahunPelajaranFilter]);

  const handleTahunChange = (nextTp) => {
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

  // Daftar sumber unik yang pernah tercatat di TP ini (untuk dropdown filter sumber dana)
  const availableSumberOptions = useMemo(() => {
    const set = new Set(SUMBER_DANA_OPTIONS);
    allPemasukanYear.forEach((item) => {
      if (item.sumber_dana) set.add(item.sumber_dana);
    });
    return Array.from(set);
  }, [allPemasukanYear]);

  // Filter berdasarkan rentang tanggal periode aktif, sumber dana, dan pencarian
  const filteredPemasukan = useMemo(() => {
    return allPemasukanYear.filter((item) => {
      const tgl = String(item.tanggal || '').slice(0, 10);
      if (resolvedPeriod.startDate && tgl < resolvedPeriod.startDate) return false;
      if (resolvedPeriod.endDate && tgl > resolvedPeriod.endDate) return false;
      if (filterSumber !== 'Semua' && item.sumber_dana !== filterSumber) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const s = (item.sumber_dana || '').toLowerCase();
        const k = (item.keterangan || '').toLowerCase();
        if (!s.includes(q) && !k.includes(q)) return false;
      }
      return true;
    });
  }, [allPemasukanYear, resolvedPeriod, filterSumber, searchQuery]);

  const totalNominal = useMemo(
    () => filteredPemasukan.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0),
    [filteredPemasukan]
  );

  const sumberBreakdown = useMemo(() => {
    const map = {};
    filteredPemasukan.forEach((item) => {
      const k = item.sumber_dana || 'Lainnya';
      map[k] = (map[k] || 0) + (Number(item.nominal) || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [filteredPemasukan]);

  const topSumber = sumberBreakdown[0] || null;

  const handleOpenAddModal = () => {
    setEditingId(null);
    setInputTanggal(toLocalYmd(new Date()));
    setInputSumberDana('BOS Reguler');
    setInputSumberLainnya('');
    setInputKeterangan('');
    setInputNominal('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item) => {
    setEditingId(item.id);
    setInputTanggal(String(item.tanggal || toLocalYmd(new Date())).slice(0, 10));
    if (SUMBER_DANA_OPTIONS.includes(item.sumber_dana)) {
      setInputSumberDana(item.sumber_dana);
      setInputSumberLainnya('');
    } else {
      setInputSumberDana('Lainnya');
      setInputSumberLainnya(item.sumber_dana || '');
    }
    setInputKeterangan(item.keterangan || '');
    setInputNominal(item.nominal ? Number(item.nominal).toLocaleString('id-ID') : '');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nominalValue = parseInt(String(inputNominal).replace(/[^0-9]/g, ''), 10);
    if (!nominalValue || nominalValue <= 0) {
      Swal.fire('Validasi', 'Nominal pemasukan harus lebih dari Rp 0.', 'warning');
      return;
    }

    const finalSumberDana =
      inputSumberDana === 'Lainnya' ? inputSumberLainnya.trim() : inputSumberDana;
    if (!finalSumberDana) {
      Swal.fire('Validasi', 'Sumber dana wajib diisi.', 'warning');
      return;
    }

    const derived = getAcademicPeriodFromYmd(inputTanggal);
    const payload = {
      tanggal: inputTanggal,
      sumber_dana: finalSumberDana,
      keterangan: inputKeterangan.trim(),
      nominal: nominalValue,
      tahun_pelajaran: derived.tahunPelajaran,
      semester: derived.semester,
    };

    setIsSubmitting(true);
    try {
      if (editingId) {
        const { error } = await supabase
          .from('tb_pemasukan_lainnya')
          .update(payload)
          .eq('id', editingId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('tb_pemasukan_lainnya').insert([payload]);
        if (error) throw error;
      }

      setIsModalOpen(false);
      Swal.fire({
        icon: 'success',
        title: editingId ? 'Data Diperbarui' : 'Pemasukan Tercatat',
        text: `Tersimpan pada ${derived.semester} TP ${derived.tahunPelajaran}.`,
        timer: 1500,
        showConfirmButton: false,
      });

      if (derived.tahunPelajaran !== tahunPelajaranFilter) {
        setTahunPelajaranFilter(derived.tahunPelajaran);
      } else {
        await fetchData();
      }
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal', err?.message || 'Gagal menyimpan data pemasukan.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (item) => {
    const confirm = await Swal.fire({
      title: 'Hapus Pemasukan?',
      text: `Hapus transaksi ${item.sumber_dana} sebesar Rp ${(Number(item.nominal) || 0).toLocaleString('id-ID')}?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#dc2626',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus!',
      cancelButtonText: 'Batal',
    });

    if (!confirm.isConfirmed) return;
    try {
      const { error } = await supabase.from('tb_pemasukan_lainnya').delete().eq('id', item.id);
      if (error) throw error;
      await fetchData();
      Swal.fire({
        icon: 'success',
        title: 'Terhapus',
        text: 'Data pemasukan berhasil dihapus.',
        timer: 1300,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error(err);
      Swal.fire('Error', err?.message || 'Gagal menghapus data.', 'error');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleExportExcel = () => {
    if (filteredPemasukan.length === 0) {
      Swal.fire('Data Kosong', 'Tidak ada data pemasukan untuk diekspor.', 'info');
      return;
    }

    const wb = XLSX.utils.book_new();
    const schoolName = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';

    const sheetRingkasan = [
      ['LAPORAN PEMASUKAN DANA LAINNYA'],
      [schoolName],
      [`Periode: ${resolvedPeriod.label} | Tahun Pelajaran: ${tahunPelajaranFilter}`],
      [],
      ['SUMBER DANA', 'TOTAL NOMINAL (Rp)', 'PERSENTASE (%)'],
      ...sumberBreakdown.map(([sumber, nom]) => [
        sumber,
        nom,
        totalNominal > 0 ? Math.round((nom / totalNominal) * 100) : 0,
      ]),
      ['TOTAL KESELURUHAN', totalNominal, 100],
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(sheetRingkasan);
    ws1['!cols'] = [{ wch: 32 }, { wch: 22 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws1, 'Ringkasan Sumber');

    const sheetRincian = [
      ['No', 'Tanggal Masuk', 'Sumber Dana', 'Keterangan', 'Tahun Pelajaran', 'Nominal (Rp)'],
      ...filteredPemasukan.map((item, idx) => [
        idx + 1,
        item.tanggal,
        item.sumber_dana,
        item.keterangan || '-',
        item.tahun_pelajaran || tahunPelajaranFilter,
        Number(item.nominal) || 0,
      ]),
      ['', '', '', '', 'TOTAL', totalNominal],
    ];
    const ws2 = XLSX.utils.aoa_to_sheet(sheetRincian);
    ws2['!cols'] = [{ wch: 6 }, { wch: 15 }, { wch: 24 }, { wch: 40 }, { wch: 16 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Rincian Pemasukan');

    const safeTp = tahunPelajaranFilter.replace('/', '-');
    XLSX.writeFile(wb, `Pemasukan_Lainnya_SMPITHM_${safeTp}_${resolvedPeriod.fileTag}.xlsx`);
  };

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
              <Receipt size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Pemasukan Dana Lainnya
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Kelola dana masuk di luar tagihan siswa (BOS Reguler, BOSDA, Yayasan, Donatur, dll).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={fetchData}
              disabled={isLoading}
              className="bg-white border border-gray-200 text-gray-700 px-3.5 py-2 rounded-xl font-bold shadow-xs hover:bg-gray-50 transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              onClick={handleExportExcel}
              disabled={isLoading || filteredPemasukan.length === 0}
              className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-4 py-2.5 rounded-[10px] font-bold transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <Download size={14} /> Ekspor Excel
            </button>
            <button
              onClick={handlePrint}
              disabled={isLoading}
              className="bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 px-4 py-2.5 rounded-[10px] font-bold transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <Printer size={14} /> Cetak Laporan
            </button>
            {canCrud && (
              <button
                onClick={handleOpenAddModal}
                className="bg-primary hover:bg-primary/90 text-white px-4 py-2.5 rounded-[10px] font-bold shadow-sm transition flex items-center gap-1.5 text-xs"
              >
                <Plus size={15} /> Catat Pemasukan
              </button>
            )}
          </div>
        </div>
      </header>

      {/* NON-PRINTABLE CONTENT */}
      <div className="print:hidden space-y-5">

        {/* 3 KPI Summary Cards (Seragam Putih Bersih) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block">
                  Total Pemasukan Lainnya
                </span>
                <span className="text-xl font-extrabold text-emerald-700 tabular-nums mt-1 block">
                  Rp {totalNominal.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="w-10 h-10 bg-primary/10 text-primary rounded-xl flex items-center justify-center shrink-0">
                <ArrowDownLeft size={20} />
              </div>
            </div>
            <p className="mt-2.5 pt-2 border-t border-gray-100 text-[11px] text-gray-500 font-medium">
              Periode: {resolvedPeriod.label}
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block">
                  Jumlah Transaksi
                </span>
                <span className="text-xl font-extrabold text-primary tabular-nums mt-1 block">
                  {filteredPemasukan.length} Transaksi
                </span>
              </div>
              <div className="w-10 h-10 bg-primary/10 text-primary rounded-xl flex items-center justify-center shrink-0">
                <Layers size={20} />
              </div>
            </div>
            <p className="mt-2.5 pt-2 border-t border-gray-100 text-[11px] text-gray-500 font-medium">
              {sumberBreakdown.length} sumber dana berbeda tercatat
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 pr-2">
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block">
                  Sumber Dana Terbesar
                </span>
                <span className="text-lg font-extrabold text-gray-900 mt-1 block truncate">
                  {topSumber ? topSumber[0] : '-'}
                </span>
              </div>
              <div className="w-10 h-10 bg-primary/10 text-primary rounded-xl flex items-center justify-center shrink-0">
                <Award size={20} />
              </div>
            </div>
            <p className="mt-2.5 pt-2 border-t border-gray-100 text-[11px] text-gray-500 font-medium">
              {topSumber
                ? `Rp ${topSumber[1].toLocaleString('id-ID')} (${
                    totalNominal > 0 ? Math.round((topSumber[1] / totalNominal) * 100) : 0
                  }%)`
                : 'Belum ada transaksi pada periode ini'}
            </p>
          </div>
        </div>

        {/* Filter Periode Terpadu (Selaras Rekap Keuangan) */}
        <div className="bg-white p-4 rounded-2xl shadow-xs border border-gray-200/80 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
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

              <div>
                <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                  Jenis Periode
                </label>
                <select
                  value={periodMode}
                  onChange={(e) => handlePeriodModeChange(e.target.value)}
                  className="text-xs font-bold text-primary bg-blue-50/70 border border-blue-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer"
                >
                  <option value="tahunan">1 Tahun Pelajaran</option>
                  <option value="ganjil">Semester Ganjil</option>
                  <option value="genap">Semester Genap</option>
                  <option value="bulanan">Bulanan</option>
                  <option value="hari_ini">Hari Ini</option>
                  <option value="kustom">Tanggal Kustom</option>
                </select>
              </div>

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

              <div>
                <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                  Sumber Dana
                </label>
                <select
                  value={filterSumber}
                  onChange={(e) => setFilterSumber(e.target.value)}
                  className="text-xs font-semibold text-gray-800 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer"
                >
                  <option value="Semua">Semua Sumber</option>
                  {availableSumberOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="relative w-full lg:w-64">
              <Search size={14} className="absolute left-3 top-2.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari sumber / keterangan..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
            <Calendar size={14} className="text-primary shrink-0" />
            <span>
              Periode aktif: <strong className="text-primary">{resolvedPeriod.label}</strong> • TP{' '}
              <strong>{tahunPelajaranFilter}</strong>
            </span>
          </div>
        </div>

        {/* Tabel Riwayat Pemasukan (Pola 1 Sticky Header) */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky-page-thead bg-primary text-white">
              <tr>
                <th className="px-3 py-3 text-center w-12 font-bold uppercase tracking-wider border-b border-indigo-900/40">No</th>
                <th className="px-3 py-3 text-left w-32 font-bold uppercase tracking-wider border-b border-indigo-900/40">Tanggal</th>
                <th className="px-3 py-3 text-left w-44 font-bold uppercase tracking-wider border-b border-indigo-900/40">Sumber Dana</th>
                <th className="px-3 py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Keterangan / Uraian</th>
                <th className="px-3 py-3 text-right w-40 font-bold uppercase tracking-wider border-b border-indigo-900/40">Nominal</th>
                {canCrud && <th className="px-3 py-3 text-center w-36 font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-3 py-3 text-center"><div className="h-4 w-5 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                    <td className="px-3 py-3"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse" /></td>
                    <td className="px-3 py-3"><div className="h-5 w-28 bg-gray-200 rounded-full animate-pulse" /></td>
                    <td className="px-3 py-3"><div className="h-4 w-48 bg-gray-200 rounded animate-pulse" /></td>
                    <td className="px-3 py-3"><div className="h-4 w-28 bg-gray-200 rounded animate-pulse ml-auto" /></td>
                    {canCrud && <td className="px-3 py-3 text-center"><div className="h-7 w-28 bg-gray-200 rounded-lg animate-pulse mx-auto" /></td>}
                  </tr>
                ))
              ) : filteredPemasukan.length === 0 ? (
                <tr>
                  <td colSpan={canCrud ? 6 : 5} className="px-6 py-12 text-center text-gray-500">
                    <p className="font-bold text-gray-700 text-sm">Belum ada data pemasukan lainnya</p>
                    <p className="text-xs mt-1">
                      Tidak ditemukan transaksi pada periode {resolvedPeriod.label}.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredPemasukan.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-3 py-3 text-center font-medium text-gray-500">{idx + 1}</td>
                    <td className="px-3 py-3 font-medium text-gray-700 whitespace-nowrap">
                      {formatIdDate(item.tanggal, true)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
                        {item.sumber_dana}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-gray-700">
                      {item.keterangan || <span className="text-gray-400 italic">-</span>}
                    </td>
                    <td className="px-3 py-3 text-right font-extrabold text-emerald-700 whitespace-nowrap tabular-nums text-sm">
                      + Rp {(Number(item.nominal) || 0).toLocaleString('id-ID')}
                    </td>
                    {canCrud && (
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleOpenEditModal(item)}
                            className="text-amber-800 hover:text-white hover:bg-amber-600 font-bold bg-amber-50 px-2.5 py-1.5 rounded-lg transition inline-flex items-center gap-1 text-xs border border-amber-200 hover:border-transparent"
                            title="Edit Transaksi"
                          >
                            <Edit3 size={13} /> Edit
                          </button>
                          <button
                            onClick={() => handleDelete(item)}
                            className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-2.5 py-1.5 rounded-lg transition inline-flex items-center gap-1 text-xs border border-red-200 hover:border-transparent"
                            title="Hapus Transaksi"
                          >
                            <Trash2 size={13} /> Hapus
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
            {filteredPemasukan.length > 0 && (
              <tfoot className="bg-primary text-white font-bold">
                <tr>
                  <td colSpan={4} className="px-4 py-3 text-right uppercase tracking-wider">
                        TOTAL PEMASUKAN LAINNYA ({filteredPemasukan.length} TRANSAKSI)
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm whitespace-nowrap">
                        Rp {totalNominal.toLocaleString('id-ID')}
                      </td>
                      {canCrud && <td />}
                    </tr>
                  </tfoot>
                )}
              </table>
        </div>
      </div>

      {/* MODAL TAMBAH / EDIT PEMASUKAN LAINNYA */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-4 bg-primary text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                {editingId ? <Edit3 size={18} /> : <Plus size={18} />}
                <h3 className="text-sm font-bold">
                  {editingId ? 'Edit Pemasukan Dana Lainnya' : 'Catat Pemasukan Dana Lainnya'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Tanggal Masuk *</label>
                <input
                  type="date"
                  value={inputTanggal}
                  onChange={(e) => setInputTanggal(e.target.value)}
                  className="w-full bg-gray-50 focus:bg-white border border-gray-200 text-gray-900 text-xs rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary font-semibold"
                  required
                />
                <div className="mt-1.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-50/80 border border-blue-100 text-[11px] text-primary">
                  <Sparkles size={12} className="shrink-0" />
                  <span>
                    Otomatis tercatat di:{' '}
                    <strong>
                      Semester {inputDerivedPeriod.semester} • TP {inputDerivedPeriod.tahunPelajaran}
                    </strong>
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Sumber Dana *</label>
                <select
                  value={inputSumberDana}
                  onChange={(e) => setInputSumberDana(e.target.value)}
                  className="w-full bg-gray-50 focus:bg-white border border-gray-200 text-gray-900 text-xs rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary font-semibold"
                >
                  {SUMBER_DANA_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  <option value="Lainnya">Lainnya (Ketik Manual)...</option>
                </select>

                {inputSumberDana === 'Lainnya' && (
                  <input
                    type="text"
                    value={inputSumberLainnya}
                    onChange={(e) => setInputSumberLainnya(e.target.value)}
                    placeholder="Ketik nama sumber dana..."
                    className="mt-2 w-full bg-white border border-gray-300 text-gray-900 text-xs rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                    required
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Nominal (Rp) *</label>
                <input
                  type="text"
                  value={inputNominal}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9]/g, '');
                    setInputNominal(val ? parseInt(val, 10).toLocaleString('id-ID') : '');
                  }}
                  placeholder="Contoh: 20.979.000"
                  className="w-full bg-white border border-gray-300 text-emerald-700 text-base rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary font-black text-right font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Keterangan / Uraian</label>
                <textarea
                  value={inputKeterangan}
                  onChange={(e) => setInputKeterangan(e.target.value)}
                  placeholder="Contoh: Dana BOS Reguler Tahap 2 Tahun 2026..."
                  rows={3}
                  className="w-full bg-gray-50 focus:bg-white border border-gray-200 text-gray-900 text-xs rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-sm transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? <RefreshCw className="animate-spin" size={14} /> : <Save size={14} />}
                  <span>{editingId ? 'Simpan Perubahan' : 'Simpan Pemasukan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRINT VIEW (Resmi untuk Kepala Sekolah & Bendahara) */}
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
            {dataLembaga?.telepon && <p className="text-[10px]">Telp: {dataLembaga.telepon}</p>}
          </div>
        </div>

        <div className="text-center mb-5">
          <h2 className="text-sm font-black uppercase underline">LAPORAN PEMASUKAN DANA LAINNYA</h2>
          <p className="text-xs text-gray-800 mt-1">
            Periode: <strong>{resolvedPeriod.label}</strong> • Tahun Pelajaran: <strong>{tahunPelajaranFilter}</strong>
          </p>
          {filterSumber !== 'Semua' && (
            <p className="text-xs text-gray-800">
              Sumber Dana: <strong>{filterSumber}</strong>
            </p>
          )}
        </div>

        <table className="w-full text-xs border border-collapse border-black mb-6">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-black p-1.5 text-center w-10">No</th>
              <th className="border border-black p-1.5 text-left w-28">Tanggal</th>
              <th className="border border-black p-1.5 text-left w-40">Sumber Dana</th>
              <th className="border border-black p-1.5 text-left">Keterangan</th>
              <th className="border border-black p-1.5 text-right w-32">Nominal (Rp)</th>
            </tr>
          </thead>
          <tbody>
            {filteredPemasukan.length === 0 ? (
              <tr>
                <td colSpan={5} className="border border-black p-4 text-center italic">
                  Tidak ada data pemasukan pada periode ini.
                </td>
              </tr>
            ) : (
              filteredPemasukan.map((item, idx) => (
                <tr key={item.id}>
                  <td className="border border-black p-1.5 text-center">{idx + 1}</td>
                  <td className="border border-black p-1.5 whitespace-nowrap">
                    {formatIdDate(item.tanggal, true)}
                  </td>
                  <td className="border border-black p-1.5 font-semibold">{item.sumber_dana}</td>
                  <td className="border border-black p-1.5">{item.keterangan || '-'}</td>
                  <td className="border border-black p-1.5 text-right font-semibold whitespace-nowrap">
                    Rp {(Number(item.nominal) || 0).toLocaleString('id-ID')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="bg-gray-100 font-bold">
              <td colSpan={4} className="border border-black p-2 text-right uppercase">
                TOTAL PEMASUKAN LAINNYA
              </td>
              <td className="border border-black p-2 text-right whitespace-nowrap">
                Rp {totalNominal.toLocaleString('id-ID')}
              </td>
            </tr>
          </tfoot>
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
