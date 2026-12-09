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
import { Picker } from '@react-native-picker/picker';
import { supabase } from '../../services/supabaseClient';
import { resolveStudentBiayaMutu, computeSemesterTagihan } from '../utils/biayaMutuHelper';
import { grantDispensasiKepsek, revokeDispensasiKepsek } from '../utils/cbtKeuanganHelper';
import { CameraView, useCameraPermissions } from 'expo-camera';
import CryptoJS from 'crypto-js';
import * as XLSX from 'xlsx';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  Wallet,
  ChevronLeft,
  QrCode,
  Search,
  User,
  X,
  CheckCircle,
  Plus,
  Trash2,
  ShieldCheck,
  ShieldOff,
  Eye,
  Save,
  Printer,
  Download,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CustomDatePicker from '../components/CustomDatePicker';

const SECRET_KEY = process.env.EXPO_PUBLIC_KARTU_SISWA_SECRET || 'KARTU_SISWA_SECRET';

const MONTHS_GANJIL = [
  { num: 7, short: 'Jul', label: 'Juli' },
  { num: 8, short: 'Agt', label: 'Agustus' },
  { num: 9, short: 'Sep', label: 'September' },
  { num: 10, short: 'Okt', label: 'Oktober' },
  { num: 11, short: 'Nov', label: 'November' },
  { num: 12, short: 'Des', label: 'Desember' },
];

const MONTHS_GENAP = [
  { num: 1, short: 'Jan', label: 'Januari' },
  { num: 2, short: 'Feb', label: 'Februari' },
  { num: 3, short: 'Mar', label: 'Maret' },
  { num: 4, short: 'Apr', label: 'April' },
  { num: 5, short: 'Mei', label: 'Mei' },
  { num: 6, short: 'Jun', label: 'Juni' },
];

const formatCompactRupiah = (val: number) => {
  if (!val || val <= 0) return '-';
  if (val >= 1000000) {
    const jt = val / 1000000;
    return `${jt % 1 === 0 ? jt.toFixed(0) : jt.toFixed(1)}jt`;
  }
  if (val >= 1000) {
    return `${Math.round(val / 1000)}rb`;
  }
  return String(val);
};

export default function TagihanSiswa() {
  const insets = useSafeAreaInsets();
  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const defaultTahun =
    currentMonth >= 7 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const defaultSemester: 'Ganjil' | 'Genap' = currentMonth >= 7 ? 'Ganjil' : 'Genap';

  // Role Detection (Kepala Sekolah untuk Dispensasi; Operator & Bendahara untuk CRUD)
  const [isKepalaSekolah, setIsKepalaSekolah] = useState(false);
  const [canCrudTagihan, setCanCrudTagihan] = useState(false);
  const [namaUserLogin, setNamaUserLogin] = useState('Kepala Sekolah');

  // Filters
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [selectedKelas, setSelectedKelas] = useState('VII-A');
  const [selectedSemester, setSelectedSemester] = useState<'Ganjil' | 'Genap'>(defaultSemester);
  const [sortBy, setSortBy] = useState<'nama' | 'nipd'>('nama');
  const [searchQuery, setSearchQuery] = useState('');

  // Matrix Data (Ditampilkan dalam bentuk Card seperti Input Nilai)
  const [matrixRows, setMatrixRows] = useState<any[]>([]);
  const [loadingMatrix, setLoadingMatrix] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processingDispensasiId, setProcessingDispensasiId] = useState<number | null>(null);
  const [dataLembaga, setDataLembaga] = useState<any>(null);
  const [kepsekSign, setKepsekSign] = useState({ nama: '', nip: '-' });
  const [bendaharaSign, setBendaharaSign] = useState({ nama: '', nip: '-' });

  // Inline Bulk CRUD State (Tanpa Pop-up, tanggal otomatis akhir bulan masing-masing)
  const [bulkEdits, setBulkEdits] = useState<Record<string, string>>({});
  const [savingBulk, setSavingBulk] = useState(false);

  // Camera QR Modal
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  // Modal Pop-up Rincian Tagihan Siswa
  const [isRincianModalOpen, setIsRincianModalOpen] = useState(false);
  const [tahunPelajaran, setTahunPelajaran] = useState(defaultTahun);
  const [semesterLedger] = useState('Tahunan');
  const [selectedSiswa, setSelectedSiswa] = useState<any>(null);
  const [biayaItems, setBiayaItems] = useState<any[]>([]);
  const [pemasukanList, setPemasukanList] = useState<any[]>([]);
  const [isLoadingLedger, setIsLoadingLedger] = useState(false);
  const [activeTab, setActiveTab] = useState<'rincian' | 'bayar' | 'riwayat'>('rincian');

  // Form Saldo & Pemasukan
  const [saldo, setSaldo] = useState(0);
  const [subsidi, setSubsidi] = useState(0);
  const [isSavingSaldo, setIsSavingSaldo] = useState(false);
  const [inputTanggal, setInputTanggal] = useState(new Date().toISOString().split('T')[0]);
  const [inputNominal, setInputNominal] = useState('');

  const activeMonths = selectedSemester === 'Ganjil' ? MONTHS_GANJIL : MONTHS_GENAP;

  useEffect(() => {
    const initRoleAndKelas = async () => {
      try {
        const storedUserGuru = await AsyncStorage.getItem('user_guru');
        const storedUserFallback = storedUserGuru ? null : await AsyncStorage.getItem('user');
        const storedRoles = await AsyncStorage.getItem('user_roles');
        const userObj = storedUserGuru
          ? JSON.parse(storedUserGuru)
          : storedUserFallback
          ? JSON.parse(storedUserFallback)
          : null;
        const rolesArr: string[] = storedRoles ? JSON.parse(storedRoles) : [];

        if (userObj?.nama || userObj?.name) {
          setNamaUserLogin(userObj.nama || userObj.name);
        }

        const roleStrings = [
          ...rolesArr,
          userObj?.role,
          userObj?.jabatan,
          userObj?.jabatan_utama,
        ]
          .filter(Boolean)
          .map((r) => String(r).toLowerCase());

        let isKepsek = roleStrings.some((l) => l.includes('kepala sekolah') || l.includes('kepsek'));
        let canCrud = roleStrings.some(
          (l) => l.includes('operator') || l.includes('bendahara') || l.includes('admin')
        );

        if ((!isKepsek || !canCrud) && userObj?.id) {
          const { data: jgData } = await supabase
            .from('jabatan_guru')
            .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
            .eq('guru_id', userObj.id)
            .maybeSingle();

          if (jgData) {
            const allJ = [
              jgData.jabatan_utama,
              jgData.jabatan_lain_1,
              jgData.jabatan_lain_2,
              jgData.jabatan_lain_3,
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            if (allJ.includes('kepala sekolah') || allJ.includes('kepsek')) {
              isKepsek = true;
            }
            if (allJ.includes('operator') || allJ.includes('bendahara') || allJ.includes('admin')) {
              canCrud = true;
            }
          }
        }
        setIsKepalaSekolah(isKepsek);
        setCanCrudTagihan(canCrud);

        const [kRes, lembagaRes, allJabRes] = await Promise.all([
          supabase.from('data_kelas').select('id, nama_kelas, tingkat').order('nama_kelas', { ascending: true }),
          supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
          supabase
            .from('jabatan_guru')
            .select(
              'guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, data_guru(nama, nip, tanggal_keluar)'
            ),
        ]);
        const kData = kRes.data;
        if (kData) {
          setKelasList(kData);
          const defaultKelasObj = kData.find((k: any) => {
            const norm = String(k.nama_kelas || '').trim().toUpperCase();
            return norm === 'VII-A' || norm === 'VII A' || norm === '7A' || norm === '7-A';
          });
          if (defaultKelasObj?.nama_kelas) {
            setSelectedKelas(defaultKelasObj.nama_kelas);
          }
        }
        const lembaga = lembagaRes.data || null;
        if (lembaga) setDataLembaga(lembaga);
        const activeJab = (allJabRes.data || []).filter((j: any) => !j.data_guru?.tanggal_keluar);
        const kepRow: any = activeJab.find((j: any) =>
          [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .match(/kepala sekolah|kepsek/)
        );
        setKepsekSign({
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
        setBendaharaSign({
          nama: bendRow?.data_guru?.nama || '',
          nip: bendRow?.data_guru?.nip || '-',
        });
      } catch (e) {
        console.error('Error init TagihanSiswa mobile:', e);
      }
    };
    initRoleAndKelas();
  }, []);

  useEffect(() => {
    fetchMatrixData();
  }, [selectedKelas, selectedSemester, kelasList]);

  const resolveTingkatFromKelas = (namaKelas = ''): number => {
    const kObj = kelasList.find(
      (k) => String(k.nama_kelas || '').trim().toLowerCase() === String(namaKelas || '').trim().toLowerCase()
    );
    if (kObj?.tingkat) return Number(kObj.tingkat);
    const upper = String(namaKelas || '').toUpperCase();
    if (upper.includes('IX') || upper.includes('9')) return 9;
    if (upper.includes('VIII') || upper.includes('8')) return 8;
    if (upper.includes('VII') || upper.includes('7')) return 7;
    return 7;
  };

  const fetchMatrixData = async () => {
    setLoadingMatrix(true);
    try {
      let siswaQuery = supabase
        .from('data_siswa')
        .select('id, nama, nipd, nisn, kelas, status_siswa, status_keaktifan, tahun_ajaran, tanggal_masuk')
        .eq('status_keaktifan', 'Aktif')
        .neq('kelas', 'Calon Siswa')
        .order('kelas', { ascending: true })
        .order('nama', { ascending: true });

      if (selectedKelas !== 'Semua') {
        siswaQuery = siswaQuery.eq('kelas', selectedKelas);
      }

      const [siswaRes, configRes, pemasukanRes, saldoRes, dispensasiRes] = await Promise.all([
        siswaQuery,
        supabase
          .from('biaya_pengembangan_mutu')
          .select('data_anggaran, tipe_siswa, tahun_pelajaran, semester')
          .eq('semester', 'Tahunan'),
        supabase.from('tb_pemasukan_siswa').select('id, siswa_id, tanggal, nominal, tahun_pelajaran, semester'),
        supabase.from('tb_saldo_siswa').select('siswa_id, saldo_sebelumnya, subsidi_pip, tahun_pelajaran, semester'),
        supabase.from('data_surat').select('id, nipd, meta_data').eq('jenis_surat', 'DISPENSASI_UJIAN'),
      ]);

      if (siswaRes.error) throw siswaRes.error;

      const activeSiswa = (siswaRes.data || []).filter(
        (s: any) => String(s.status_siswa || '').trim().toLowerCase() !== 'cabang'
      );

      const allConfigs = configRes.data || [];
      const allPemasukan = pemasukanRes.data || [];
      const allSaldo = saldoRes.data || [];
      const allDispensasi = dispensasiRes.data || [];

      const dispensasiSet = new Set<string>();
      allDispensasi.forEach((d: any) => {
        const isApproved = d.meta_data?.status === 'DISETUJUI' || !d.meta_data?.status;
        if (isApproved) {
          if (d.nipd) dispensasiSet.add(String(d.nipd));
          if (d.meta_data?.siswa_id) dispensasiSet.add(String(d.meta_data.siswa_id));
        }
      });

      const computed = activeSiswa.map((siswa: any) => {
        const tahunSiswa = siswa.tahun_ajaran || defaultTahun;
        const tingkat = resolveTingkatFromKelas(siswa.kelas);

        const { totalHarus1Tahun } = resolveStudentBiayaMutu({
          siswa,
          allConfigs,
          defaultTahun,
          tingkat,
          forcedTahun: tahunSiswa,
        });

        const studentPemasukan = allPemasukan.filter(
          (p: any) => Number(p.siswa_id) === Number(siswa.id) && p.tahun_pelajaran === tahunSiswa
        );

        const monthlyTotals: Record<number, number> = {};
        activeMonths.forEach((m) => {
          monthlyTotals[m.num] = 0;
        });

        let bayarGanjilDb = 0;
        let bayarGenapDb = 0;
        studentPemasukan.forEach((p: any) => {
          const nom = Number(p.nominal) || 0;
          if (p.tanggal) {
            const mNum = new Date(p.tanggal).getMonth() + 1;
            if (mNum >= 7) bayarGanjilDb += nom;
            else bayarGenapDb += nom;
            if (monthlyTotals[mNum] !== undefined) {
              monthlyTotals[mNum] += nom;
            }
          } else {
            bayarGanjilDb += nom;
          }
        });

        const saldoObj = allSaldo.find(
          (sl: any) => Number(sl.siswa_id) === Number(siswa.id) && sl.tahun_pelajaran === tahunSiswa
        );
        const saldoAwalDb =
          (Number(saldoObj?.saldo_sebelumnya) || 0) + (Number(saldoObj?.subsidi_pip) || 0);

        const semCalc = computeSemesterTagihan({
          totalHarus1Tahun,
          bayarGanjil: bayarGanjilDb,
          bayarGenap: bayarGenapDb,
          saldoAwal: saldoAwalDb,
          selectedSemester,
        });

        const totalSudahBayar = bayarGanjilDb + bayarGenapDb + saldoAwalDb;
        const hasDispensasiKepsek =
          dispensasiSet.has(String(siswa.nipd || '')) || dispensasiSet.has(String(siswa.id));

        return {
          siswa,
          monthlyTotals,
          bayarGanjilDb,
          bayarGenapDb,
          saldoAwalDb,
          jumlahSemester: semCalc.jumlahSemester,
          totalSudahBayar,
          totalHarus1Tahun,
          targetWajib: semCalc.targetSemester,
          targetSemester: semCalc.targetSemester,
          selisihSemester: semCalc.selisihSemester,
          sisaTunggakan: semCalc.sisaTunggakan,
          kelebihanBayar: semCalc.kelebihanBayar,
          kelebihanDariGanjil: semCalc.kelebihanDariGanjil,
          tunggakanDariGanjil: semCalc.tunggakanDariGanjil,
          statusBayar: semCalc.statusBayar,
          hasDispensasiKepsek,
        };
      });

      setMatrixRows(computed);
      setBulkEdits({});
    } catch (err: any) {
      Alert.alert('Gagal Memuat', err?.message || 'Gagal memuat data tagihan siswa.');
    } finally {
      setLoadingMatrix(false);
      setRefreshing(false);
    }
  };

  // =========================================================================
  // INLINE BULK CRUD HELPERS (TANPA POP-UP, OTOMATIS TANGGAL AKHIR BULAN)
  // =========================================================================
  const resolveDateForMonth = (monthNum: number, tahunAjaranStr: string) => {
    const taParts = String(tahunAjaranStr || defaultTahun).split('/');
    const startYear = parseInt(taParts[0], 10) || currentYear;
    const endYear = parseInt(taParts[1], 10) || startYear + 1;
    const targetYear = monthNum >= 7 ? startYear : endYear;

    const lastDay = new Date(targetYear, monthNum, 0).getDate();
    return `${targetYear}-${String(monthNum).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  };

  const getCellDisplayValue = (row: any, monthNum: number) => {
    const key = `${row.siswa.id}_${monthNum}`;
    if (Object.prototype.hasOwnProperty.call(bulkEdits, key)) {
      return bulkEdits[key];
    }
    const orig = row.monthlyTotals[monthNum] || 0;
    return orig > 0 ? String(orig) : '';
  };

  const getCellNumericValue = (row: any, monthNum: number) => {
    const key = `${row.siswa.id}_${monthNum}`;
    if (Object.prototype.hasOwnProperty.call(bulkEdits, key)) {
      return parseInt(String(bulkEdits[key] || '').replace(/\D/g, ''), 10) || 0;
    }
    return row.monthlyTotals[monthNum] || 0;
  };

  const getLiveSemesterStats = (row: any) => {
    const liveJumlahSem = activeMonths.reduce((sum, m) => sum + getCellNumericValue(row, m.num), 0);
    return computeSemesterTagihan({
      totalHarus1Tahun: row.totalHarus1Tahun,
      bayarGanjil: selectedSemester === 'Ganjil' ? liveJumlahSem : row.bayarGanjilDb,
      bayarGenap: selectedSemester === 'Genap' ? liveJumlahSem : row.bayarGenapDb,
      saldoAwal: row.saldoAwalDb,
      selectedSemester,
    });
  };

  const handleBulkInputChange = (siswaId: number, monthNum: number, rawVal: string) => {
    const clean = rawVal.replace(/\D/g, '');
    setBulkEdits((prev) => ({
      ...prev,
      [`${siswaId}_${monthNum}`]: clean,
    }));
  };

  const pendingBulkChangesCount = useMemo(() => {
    let count = 0;
    Object.entries(bulkEdits).forEach(([key, rawVal]) => {
      const [sIdStr, mNumStr] = key.split('_');
      const sId = Number(sIdStr);
      const mNum = Number(mNumStr);
      const row = matrixRows.find((r) => Number(r.siswa.id) === sId);
      if (!row) return;
      const oldVal = row.monthlyTotals[mNum] || 0;
      const newVal = parseInt(String(rawVal || '').replace(/\D/g, ''), 10) || 0;
      if (newVal !== oldVal) count++;
    });
    return count;
  }, [bulkEdits, matrixRows]);

  const handleBulkSave = async () => {
    if (!canCrudTagihan) return;
    if (pendingBulkChangesCount === 0) {
      Alert.alert('Info', 'Belum ada perubahan nominal yang diinput.');
      return;
    }

    setSavingBulk(true);
    try {
      const changedEntries: Array<{
        row: any;
        monthNum: number;
        oldVal: number;
        newVal: number;
        tahunSiswa: string;
      }> = [];

      Object.entries(bulkEdits).forEach(([key, rawVal]) => {
        const [sIdStr, mNumStr] = key.split('_');
        const sId = Number(sIdStr);
        const mNum = Number(mNumStr);
        const row = matrixRows.find((r) => Number(r.siswa.id) === sId);
        if (!row) return;
        const oldVal = row.monthlyTotals[mNum] || 0;
        const newVal = parseInt(String(rawVal || '').replace(/\D/g, ''), 10) || 0;
        if (newVal !== oldVal) {
          changedEntries.push({
            row,
            monthNum: mNum,
            oldVal,
            newVal,
            tahunSiswa: row.siswa.tahun_ajaran || defaultTahun,
          });
        }
      });

      const insertsPayload: any[] = [];
      const idsToDelete: number[] = [];

      // Ambil transaksi existing hanya untuk siswa yang nilainya dikurangi / di-nol-kan
      const reducedSiswaIds = Array.from(
        new Set(changedEntries.filter((e) => e.newVal < e.oldVal).map((e) => e.row.siswa.id))
      );

      let existingTxForReduced: any[] = [];
      if (reducedSiswaIds.length > 0) {
        const { data: txData, error: txErr } = await supabase
          .from('tb_pemasukan_siswa')
          .select('id, siswa_id, tanggal, tahun_pelajaran')
          .in('siswa_id', reducedSiswaIds);
        if (txErr) throw txErr;
        existingTxForReduced = txData || [];
      }

      changedEntries.forEach(({ row, monthNum, oldVal, newVal, tahunSiswa }) => {
        // Tanggal transaksi WAJIB mengikuti Tahun Pelajaran berjalan (defaultTahun), bukan tahun angkatan masuk siswa!
        const targetDate = resolveDateForMonth(monthNum, defaultTahun);

        if (newVal > oldVal) {
          // Tambah selisih saja agar riwayat transaksi sebelumnya tetap utuh
          insertsPayload.push({
            siswa_id: row.siswa.id,
            tahun_pelajaran: tahunSiswa,
            semester: 'Tahunan',
            tanggal: targetDate,
            nominal: newVal - oldVal,
          });
        } else {
          // Nilai dikurangi atau dihapus (0): hapus transaksi bulan tsb, lalu insert nilai baru jika > 0
          const matchedTx = existingTxForReduced.filter((tx) => {
            if (Number(tx.siswa_id) !== Number(row.siswa.id)) return false;
            if (tx.tahun_pelajaran !== tahunSiswa) return false;
            if (!tx.tanggal) return false;
            return new Date(tx.tanggal).getMonth() + 1 === monthNum;
          });
          matchedTx.forEach((tx) => idsToDelete.push(tx.id));

          if (newVal > 0) {
            insertsPayload.push({
              siswa_id: row.siswa.id,
              tahun_pelajaran: tahunSiswa,
              semester: 'Tahunan',
              tanggal: targetDate,
              nominal: newVal,
            });
          }
        }
      });

      if (idsToDelete.length > 0) {
        const { error: delErr } = await supabase.from('tb_pemasukan_siswa').delete().in('id', idsToDelete);
        if (delErr) throw delErr;
      }

      if (insertsPayload.length > 0) {
        const { error: insErr } = await supabase.from('tb_pemasukan_siswa').insert(insertsPayload);
        if (insErr) throw insErr;
      }

      setBulkEdits({});
      await fetchMatrixData();
      Alert.alert(
        'Simpan Massal Berhasil',
        `${changedEntries.length} perubahan cicilan berhasil disimpan (otomatis tanggal akhir bulan masing-masing).`
      );
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Terjadi kesalahan saat menyimpan massal.');
    } finally {
      setSavingBulk(false);
    }
  };

  const filteredRows = useMemo(() => {
    let list = matrixRows;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (r) =>
          (r.siswa.nama || '').toLowerCase().includes(q) ||
          (r.siswa.nipd || '').toLowerCase().includes(q) ||
          (r.siswa.kelas || '').toLowerCase().includes(q)
      );
    }
    return [...list].sort((a, b) => {
      if (sortBy === 'nipd') {
        const cmpNipd = String(a.siswa.nipd || '').localeCompare(String(b.siswa.nipd || ''), 'id', {
          numeric: true,
          sensitivity: 'base',
        });
        if (cmpNipd !== 0) return cmpNipd;
      }
      return String(a.siswa.nama || '').localeCompare(String(b.siswa.nama || ''), 'id', {
        sensitivity: 'base',
      });
    });
  }, [matrixRows, searchQuery, sortBy]);

  const grandTotals = useMemo(() => {
    const perMonth: Record<number, number> = {};
    activeMonths.forEach((m) => {
      perMonth[m.num] = 0;
    });
    let totalAll = 0;
    let totalTarget = 0;
    let totalKurang = 0;
    let totalLebih = 0;
    filteredRows.forEach((row) => {
      activeMonths.forEach((m) => {
        const v = getCellNumericValue(row, m.num);
        perMonth[m.num] += v;
        totalAll += v;
      });
      const stats = getLiveSemesterStats(row);
      totalTarget += stats.targetSemester;
      totalKurang += stats.sisaTunggakan;
      totalLebih += stats.kelebihanBayar;
    });
    return { perMonth, totalAll, totalTarget, totalKurang, totalLebih };
  }, [filteredRows, activeMonths, bulkEdits, selectedSemester]);

  const handleExportMatrixExcel = async () => {
    if (filteredRows.length === 0) {
      Alert.alert('Data Kosong', 'Tidak ada data siswa untuk diekspor.');
      return;
    }
    try {
      const headerRow = [
        'No',
        'NIPD',
        'Nama Siswa',
        'Kelas',
        ...activeMonths.map((m) => m.label),
        `Jumlah Sem. ${selectedSemester}`,
        `Target Sem. ${selectedSemester} (Rp)`,
        'Kurang / Lebih (Rp)',
        'Status',
        'Dispensasi Kepsek',
      ];

      const dataRows = filteredRows.map((row, idx) => {
        const monthVals = activeMonths.map((m) => getCellNumericValue(row, m.num));
        const stats = getLiveSemesterStats(row);
        const statusLabel =
          stats.statusBayar === 'lunas'
            ? stats.kelebihanBayar > 0
              ? 'Lunas (Lebih)'
              : 'Lunas'
            : stats.statusBayar === 'belum_lunas'
            ? 'Belum Lunas (Cicil)'
            : 'Belum Bayar';
        return [
          idx + 1,
          row.siswa.nipd || '-',
          row.siswa.nama,
          row.siswa.kelas || '-',
          ...monthVals,
          stats.jumlahSemester,
          stats.targetSemester,
          stats.selisihSemester,
          statusLabel,
          row.hasDispensasiKepsek ? 'Ya' : 'Tidak',
        ];
      });

      const totalRow = [
        '',
        '',
        `TOTAL (${filteredRows.length} Siswa)`,
        '',
        ...activeMonths.map((m) => grandTotals.perMonth[m.num] || 0),
        grandTotals.totalAll,
        grandTotals.totalTarget,
        grandTotals.totalLebih - grandTotals.totalKurang,
        `Kurang: ${grandTotals.totalKurang.toLocaleString('id-ID')} | Lebih: ${grandTotals.totalLebih.toLocaleString('id-ID')}`,
        '',
      ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([
        ['REKAPITULASI TAGIHAN & CICILAN SISWA PER SEMESTER'],
        [dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'],
        [
          `Tahun Pelajaran: ${defaultTahun} | Semester: ${selectedSemester} | Kelas: ${
            selectedKelas === 'Semua' ? 'Semua Kelas' : `Kelas ${selectedKelas}`
          }`,
        ],
        [],
        headerRow,
        ...dataRows,
        totalRow,
      ]);
      XLSX.utils.book_append_sheet(wb, ws, 'Rekap Tagihan');

      const wbout = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const safeKelas = String(selectedKelas).replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileUri = `${FileSystem.cacheDirectory}Rekap_Tagihan_${safeKelas}_Sem_${selectedSemester}.xlsx`;
      await FileSystem.writeAsStringAsync(fileUri, wbout, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: 'Ekspor Rekap Tagihan Siswa (Excel)',
        });
      } else {
        Alert.alert('Berhasil', 'File Excel tersimpan di: ' + fileUri);
      }
    } catch (err: any) {
      Alert.alert('Gagal Ekspor', err?.message || 'Gagal mengekspor Excel.');
    }
  };

  const handlePrintMatrixReport = async () => {
    if (filteredRows.length === 0) {
      Alert.alert('Data Kosong', 'Tidak ada data siswa untuk dicetak.');
      return;
    }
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

      const rowStatsList = filteredRows.map((r) => ({ row: r, stats: getLiveSemesterStats(r) }));
      const totalTargetAll = rowStatsList.reduce((s, x) => s + x.stats.targetSemester, 0);
      const totalKurangAll = rowStatsList.reduce((s, x) => s + x.stats.sisaTunggakan, 0);
      const totalLebihAll = rowStatsList.reduce((s, x) => s + x.stats.kelebihanBayar, 0);
      const jmlLunas = rowStatsList.filter((x) => x.stats.statusBayar === 'lunas').length;
      const jmlCicil = rowStatsList.filter((x) => x.stats.statusBayar === 'belum_lunas').length;
      const jmlBelum = rowStatsList.filter((x) => x.stats.statusBayar === 'belum_bayar').length;

      const schoolName = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';
      const schoolAddress =
        dataLembaga?.alamat || 'Dusun Sukaseneng RT 025 RW 010 Desa Compreng Kec. Compreng Kab. Subang';
      const kotaCetak = dataLembaga?.kabupaten || 'Subang';

      const rowsHtml = rowStatsList
        .map(({ row, stats }, idx) => {
          const monthCells = activeMonths
            .map((m) => {
              const v = getCellNumericValue(row, m.num);
              return `<td style="text-align:right;">${v > 0 ? v.toLocaleString('id-ID') : '-'}</td>`;
            })
            .join('');
          const statusText =
            stats.statusBayar === 'lunas' ? 'Lunas' : stats.statusBayar === 'belum_lunas' ? 'Cicil' : 'Belum';
          const statusColor =
            stats.statusBayar === 'lunas' ? '#047857' : stats.statusBayar === 'belum_lunas' ? '#b45309' : '#be123c';
          const selisihText =
            stats.selisihSemester < 0
              ? `-Rp ${Math.abs(stats.selisihSemester).toLocaleString('id-ID')}`
              : stats.selisihSemester > 0
              ? `+Rp ${stats.selisihSemester.toLocaleString('id-ID')}`
              : 'Lunas (0)';
          const selisihColor =
            stats.selisihSemester < 0 ? '#be123c' : stats.selisihSemester > 0 ? '#1d4ed8' : '#047857';

          return `
            <tr>
              <td style="text-align:center;">${idx + 1}</td>
              <td><b>${row.siswa.nama}</b><br/><span style="font-size:8px;color:#555;">${row.siswa.kelas || '-'} • ${row.siswa.nipd || '-'}</span></td>
              ${monthCells}
              <td style="text-align:right;font-weight:bold;">${stats.jumlahSemester.toLocaleString('id-ID')}</td>
              <td style="text-align:right;">${stats.targetSemester.toLocaleString('id-ID')}</td>
              <td style="text-align:right;font-weight:bold;color:${selisihColor};">${selisihText}</td>
              <td style="text-align:center;font-weight:bold;color:${statusColor};">${statusText}</td>
            </tr>
          `;
        })
        .join('');

      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>
            @page { size: A4 landscape; margin: 10mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #000; font-size: 9.5px; margin: 0; padding: 8px; }
            .kop { display: flex; align-items: center; gap: 10px; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 8px; }
            .kop-text { flex: 1; text-align: center; }
            .kop-text h1 { margin: 2px 0; font-size: 14px; text-transform: uppercase; }
            .kop-text p { margin: 1px 0; font-size: 9.5px; }
            .title { text-align: center; margin-bottom: 8px; }
            .title h2 { margin: 0; font-size: 12px; text-transform: uppercase; text-decoration: underline; }
            .kpi-row { display: flex; gap: 6px; margin-bottom: 8px; }
            .kpi { flex: 1; border: 1px solid #000; padding: 4px 6px; font-size: 9px; }
            table { width: 100%; border-collapse: collapse; font-size: 8.8px; }
            th, td { border: 1px solid #000; padding: 3.5px 4px; }
            th { background: #f3f4f6; text-align: center; }
            tfoot td { background: #f3f4f6; font-weight: bold; }
            .sign-row { display: flex; justify-content: space-between; margin-top: 20px; font-size: 10px; }
            .sign-box { width: 42%; text-align: center; }
          </style>
        </head>
        <body>
          <div class="kop">
            ${dataLembaga?.logo_url ? `<img src="${dataLembaga.logo_url}" style="width:48px;height:48px;object-fit:contain;" />` : ''}
            <div class="kop-text">
              <p style="font-weight:bold;text-transform:uppercase;">${dataLembaga?.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}</p>
              <h1>${schoolName}</h1>
              <p>${schoolAddress}</p>
            </div>
          </div>
          <div class="title">
            <h2>LAPORAN REKAPITULASI TAGIHAN &amp; CICILAN SISWA PER SEMESTER</h2>
            <p>TP: <b>${defaultTahun}</b> • Semester: <b>${selectedSemester}</b> • Kelas: <b>${selectedKelas === 'Semua' ? 'Semua Kelas' : `Kelas ${selectedKelas}`}</b></p>
          </div>
          <div class="kpi-row">
            <div class="kpi"><b>Siswa:</b> ${filteredRows.length} (Lunas ${jmlLunas}, Cicil ${jmlCicil}, Belum ${jmlBelum})</div>
            <div class="kpi"><b>Target Sem.:</b> Rp ${totalTargetAll.toLocaleString('id-ID')}</div>
            <div class="kpi"><b>Total Kurang:</b> Rp ${totalKurangAll.toLocaleString('id-ID')}</div>
            <div class="kpi"><b>Total Lebih:</b> Rp ${totalLebihAll.toLocaleString('id-ID')}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:22px;">No</th>
                <th style="text-align:left;">Nama Siswa</th>
                ${activeMonths.map((m) => `<th>${m.short}</th>`).join('')}
                <th>Jml Sem.</th>
                <th>Target Sem.</th>
                <th>Kurang / Lebih</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot>
              <tr>
                <td colspan="2" style="text-align:right;">TOTAL (${filteredRows.length} SISWA)</td>
                ${activeMonths.map((m) => `<td style="text-align:right;">${(grandTotals.perMonth[m.num] || 0).toLocaleString('id-ID')}</td>`).join('')}
                <td style="text-align:right;">${grandTotals.totalAll.toLocaleString('id-ID')}</td>
                <td style="text-align:right;">${totalTargetAll.toLocaleString('id-ID')}</td>
                <td style="text-align:right;">
                  <span style="color:#be123c;">-Rp ${totalKurangAll.toLocaleString('id-ID')}</span>
                  ${totalLebihAll > 0 ? `<br/><span style="color:#1d4ed8;font-size:8px;">+Rp ${totalLebihAll.toLocaleString('id-ID')}</span>` : ''}
                </td>
                <td></td>
              </tr>
            </tfoot>
          </table>
          <div class="sign-row">
            <div class="sign-box">
              <p style="margin:0;">Mengetahui,</p>
              <p style="margin:2px 0 46px;font-weight:bold;">Kepala Sekolah</p>
              <p style="margin:0;font-weight:bold;text-decoration:underline;">${kepsekSign.nama || '( ................................... )'}</p>
              <p style="margin:2px 0 0;font-size:9px;">NIP. ${kepsekSign.nip || '-'}</p>
            </div>
            <div class="sign-box">
              <p style="margin:0;">${kotaCetak}, ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
              <p style="margin:2px 0 46px;font-weight:bold;">Bendahara Sekolah</p>
              <p style="margin:0;font-weight:bold;text-decoration:underline;">${bendaharaSign.nama || '( ................................... )'}</p>
              <p style="margin:2px 0 0;font-size:9px;">NIP. ${bendaharaSign.nip || '-'}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      await Print.printAsync({ html });
    } catch (err: any) {
      Alert.alert('Gagal Cetak', err?.message || 'Terjadi kesalahan saat mencetak laporan.');
    }
  };

  const handleToggleDispensasi = (row: any) => {
    if (!isKepalaSekolah) return;
    const { siswa, hasDispensasiKepsek, sisaTunggakan } = row;

    if (hasDispensasiKepsek) {
      Alert.alert('Cabut Izin Ujian?', `Cabut dispensasi ujian CBT untuk ${siswa.nama}?`, [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, Cabut',
          style: 'destructive',
          onPress: async () => {
            setProcessingDispensasiId(siswa.id);
            try {
              const { error } = await revokeDispensasiKepsek(siswa);
              if (error) throw error;
              Alert.alert(
                'Berhasil',
                `Izin ujian untuk ${siswa.nama} telah dicabut. Sesi ujian aktif (jika ada) otomatis dijeda dan siswa dikeluarkan.`
              );
              await fetchMatrixData();
            } catch (err: any) {
              Alert.alert('Gagal', err?.message || 'Gagal mencabut izin.');
            } finally {
              setProcessingDispensasiId(null);
            }
          },
        },
      ]);
    } else {
      Alert.alert(
        'Izinkan Mengikuti Ujian?',
        `Berikan persetujuan Kepala Sekolah agar ${siswa.nama} (${siswa.kelas}) dapat mengikuti ujian CBT?`,
        [
          { text: 'Batal', style: 'cancel' },
          {
            text: 'Ya, Izinkan',
            onPress: async () => {
              setProcessingDispensasiId(siswa.id);
              try {
                const { error } = await grantDispensasiKepsek(siswa, {
                  namaKepsek: namaUserLogin || 'Kepala Sekolah',
                  agendaUjian: `Ujian Semester ${selectedSemester}`,
                  sisaTunggakan: sisaTunggakan || 0,
                });
                if (error) throw error;

                Alert.alert('Berhasil', `${siswa.nama} kini diizinkan mengikuti ujian CBT.`);
                await fetchMatrixData();
              } catch (err: any) {
                Alert.alert('Gagal', err?.message || 'Gagal memberikan izin ujian.');
              } finally {
                setProcessingDispensasiId(null);
              }
            },
          },
        ]
      );
    }
  };

  // =========================================================================
  // SCAN QR & POP-UP RINCIAN TAGIHAN
  // =========================================================================
  const decryptNIPD = (encryptedText: string) => {
    try {
      const bytes = CryptoJS.AES.decrypt(encryptedText, SECRET_KEY);
      const decrypted = bytes.toString(CryptoJS.enc.Utf8);
      return decrypted || encryptedText;
    } catch (e) {
      return encryptedText;
    }
  };

  const handleOpenScanner = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Izin Kamera', 'Izinkan akses kamera untuk memindai QR kartu siswa.');
        return;
      }
    }
    setScanned(false);
    setIsCameraOpen(true);
  };

  const handleBarcodeScanned = async (qrData: string) => {
    if (scanned) return;
    setScanned(true);
    setIsCameraOpen(false);
    const nipdToSearch = decryptNIPD(qrData);
    try {
      const { data: siswaData, error } = await supabase
        .from('data_siswa')
        .select('*')
        .eq('nipd', nipdToSearch)
        .maybeSingle();
      if (error) throw error;
      if (!siswaData) {
        Alert.alert('Tidak Ditemukan', `Siswa dengan NIPD: ${nipdToSearch} tidak ditemukan.`);
        return;
      }
      await handleOpenRincianSiswa(siswaData);
    } catch (err) {
      Alert.alert('Error', 'Gagal memproses data QR.');
    }
  };

  const handleOpenRincianSiswa = async (siswa: any) => {
    if (siswa.status_siswa?.toLowerCase() === 'cabang') {
      Alert.alert('Siswa Cabang', 'Urusan pembayaran siswa ini pada cabang lain.');
      return;
    }
    setSelectedSiswa(siswa);
    const tahun = siswa.tahun_ajaran || defaultTahun;
    setTahunPelajaran(tahun);
    setActiveTab('rincian');
    setIsRincianModalOpen(true);
    await loadLedger(siswa, tahun);
  };

  const loadLedger = async (siswa: any = selectedSiswa, forcedTahun?: string) => {
    if (!siswa) return;
    setIsLoadingLedger(true);
    try {
      const tahunPelajaranSiswa = forcedTahun || siswa.tahun_ajaran || defaultTahun;
      const tingkatSiswa = resolveTingkatFromKelas(siswa.kelas);

      const [configRes, pemasukanRes, saldoRes] = await Promise.all([
        supabase
          .from('biaya_pengembangan_mutu')
          .select('data_anggaran, tipe_siswa, tahun_pelajaran, semester')
          .eq('tahun_pelajaran', tahunPelajaranSiswa)
          .eq('semester', semesterLedger),
        supabase
          .from('tb_pemasukan_siswa')
          .select('*')
          .eq('siswa_id', siswa.id)
          .eq('tahun_pelajaran', tahunPelajaranSiswa)
          .eq('semester', semesterLedger)
          .order('tanggal', { ascending: true })
          .order('created_at', { ascending: true }),
        supabase
          .from('tb_saldo_siswa')
          .select('*')
          .eq('siswa_id', siswa.id)
          .eq('tahun_pelajaran', tahunPelajaranSiswa)
          .eq('semester', semesterLedger)
          .maybeSingle(),
      ]);

      const { items: extractedItems } = resolveStudentBiayaMutu({
        siswa,
        allConfigs: configRes.data || [],
        defaultTahun,
        tingkat: tingkatSiswa,
        forcedTahun: tahunPelajaranSiswa,
      });
      setBiayaItems(extractedItems);
      setPemasukanList(pemasukanRes.data || []);

      if (saldoRes.data) {
        setSaldo(saldoRes.data.saldo_sebelumnya || 0);
        setSubsidi(saldoRes.data.subsidi_pip || 0);
      } else {
        setSaldo(0);
        setSubsidi(0);
      }
    } catch (err) {
      Alert.alert('Peringatan', 'Gagal memuat rincian tagihan siswa.');
    } finally {
      setIsLoadingLedger(false);
    }
  };

  const handleSaveSaldo = async () => {
    if (!selectedSiswa) return;
    setIsSavingSaldo(true);
    try {
      const payload = {
        siswa_id: selectedSiswa.id,
        tahun_pelajaran: tahunPelajaran,
        semester: semesterLedger,
        saldo_sebelumnya: saldo,
        subsidi_pip: subsidi,
        updated_at: new Date().toISOString(),
      };
      const { data: existing } = await supabase
        .from('tb_saldo_siswa')
        .select('id')
        .eq('siswa_id', selectedSiswa.id)
        .eq('tahun_pelajaran', tahunPelajaran)
        .eq('semester', semesterLedger)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase.from('tb_saldo_siswa').update(payload).eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('tb_saldo_siswa').insert([payload]);
        if (error) throw error;
      }
      Alert.alert('Tersimpan', 'Saldo & subsidi berhasil diperbarui.');
      await fetchMatrixData();
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal menyimpan saldo.');
    } finally {
      setIsSavingSaldo(false);
    }
  };

  const handleAddPemasukan = async () => {
    if (!selectedSiswa) return;
    const numericVal = parseInt(String(inputNominal).replace(/\D/g, ''), 10);
    if (!numericVal || numericVal <= 0) {
      Alert.alert('Validasi', 'Masukkan nominal pembayaran yang valid.');
      return;
    }
    setIsLoadingLedger(true);
    try {
      const { error } = await supabase.from('tb_pemasukan_siswa').insert([
        {
          siswa_id: selectedSiswa.id,
          tahun_pelajaran: tahunPelajaran,
          semester: semesterLedger,
          tanggal: inputTanggal,
          nominal: numericVal,
        },
      ]);
      if (error) throw error;
      setInputNominal('');
      await loadLedger(selectedSiswa, tahunPelajaran);
      await fetchMatrixData();
      Alert.alert('Berhasil', 'Pembayaran berhasil dicatat.');
      setActiveTab('riwayat');
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal mencatat pembayaran.');
    } finally {
      setIsLoadingLedger(false);
    }
  };

  const handleDeletePemasukan = (id: number) => {
    Alert.alert('Hapus Pembayaran?', 'Data transaksi ini akan dihapus permanen.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          setIsLoadingLedger(true);
          try {
            const { error } = await supabase.from('tb_pemasukan_siswa').delete().eq('id', id);
            if (error) throw error;
            await loadLedger(selectedSiswa, tahunPelajaran);
            await fetchMatrixData();
          } catch (err: any) {
            Alert.alert('Gagal', err?.message || 'Gagal menghapus pembayaran.');
          } finally {
            setIsLoadingLedger(false);
          }
        },
      },
    ]);
  };

  const totalHarusDibayar = biayaItems.reduce((sum, item) => sum + item.biaya, 0);
  const totalPemasukan = pemasukanList.reduce((sum, item) => sum + item.nominal, 0);
  const totalSudahBayar = totalPemasukan + saldo + subsidi;
  const selisih = totalHarusDibayar - totalSudahBayar;

  return (
    <View style={styles.container}>
      {/* =====================================================================
          HEADER FIXED (Di Luar ScrollView, Warna Resmi #1E257F)
      ===================================================================== */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft color="#fff" size={24} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Tagihan & Cicilan Siswa</Text>
            <Text style={styles.headerSubtitle}>
              Semester {selectedSemester} • {selectedKelas === 'Semua' ? 'Semua Kelas' : `Kelas ${selectedKelas}`}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity onPress={handleExportMatrixExcel} style={styles.excelMiniBtn}>
              <Download color="#fff" size={16} />
            </TouchableOpacity>
            <TouchableOpacity onPress={handlePrintMatrixReport} style={styles.printMiniBtn}>
              <Printer color="#1E257F" size={16} />
            </TouchableOpacity>
            <TouchableOpacity onPress={handleOpenScanner} style={styles.qrHeaderBtn}>
              <QrCode color="#fff" size={18} />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* =====================================================================
          BODY SCROLLABLE (Filter Card + Daftar Card Siswa Gaya Input Nilai)
      ===================================================================== */}
      <ScrollView
        style={styles.content}
        contentContainerStyle={{ padding: 14, paddingBottom: 90, gap: 12 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchMatrixData();
            }}
            colors={['#1E257F']}
          />
        }
      >
        {/* FILTER CARD (Gaya Input Nilai) */}
        <View style={styles.filterCard}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Kelas</Text>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={selectedKelas} onValueChange={(v) => setSelectedKelas(String(v))}>
                  <Picker.Item label="Semua Kelas" value="Semua" />
                  {kelasList.map((k) => (
                    <Picker.Item key={k.id} label={`Kelas ${k.nama_kelas}`} value={k.nama_kelas} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Semester</Text>
              <View style={styles.pickerWrapper}>
                <Picker
                  selectedValue={selectedSemester}
                  onValueChange={(v) => setSelectedSemester(v as 'Ganjil' | 'Genap')}
                >
                  <Picker.Item label="Ganjil (Jul–Des)" value="Ganjil" />
                  <Picker.Item label="Genap (Jan–Jun)" value="Genap" />
                </Picker>
              </View>
            </View>
          </View>

          {/* Urutkan & Search Bar */}
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <View style={{ width: 130 }}>
              <Text style={styles.filterLabel}>Urutkan</Text>
              <View style={styles.pickerWrapper}>
                <Picker
                  selectedValue={sortBy}
                  onValueChange={(v) => setSortBy(v as 'nama' | 'nipd')}
                >
                  <Picker.Item label="Nama (A–Z)" value="nama" />
                  <Picker.Item label="NIPD" value="nipd" />
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Cari Siswa</Text>
              <View style={styles.searchBox}>
                <Search size={16} color="#94a3b8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Nama atau NIPD..."
                  placeholderTextColor="#94a3b8"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchQuery('')}>
                    <X size={16} color="#94a3b8" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          {/* Legenda Status */}
          <View style={styles.legendRow}>
            <View style={[styles.legendPill, { backgroundColor: '#dcfce7' }]}>
              <Text style={[styles.legendText, { color: '#15803d' }]}>● Lunas (Ujian)</Text>
            </View>
            <View style={[styles.legendPill, { backgroundColor: '#fef3c7' }]}>
              <Text style={[styles.legendText, { color: '#b45309' }]}>● Belum Lunas (Izin Kepsek)</Text>
            </View>
            <View style={[styles.legendPill, { backgroundColor: '#fee2e2' }]}>
              <Text style={[styles.legendText, { color: '#dc2626' }]}>● Belum Bayar (Izin Kepsek)</Text>
            </View>
          </View>
          <Text style={styles.semesterRuleHint}>
            Perhitungan per semester (50% Ganjil, 50% Genap). Kelebihan semester sebelumnya otomatis diteruskan. Ketuk kartu nama siswa untuk lihat detail.
          </Text>
        </View>

        {/* DAFTAR CARD SISWA (LAYOUT SEPERTI INPUT NILAI) */}
        {loadingMatrix ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#1E257F" />
            <Text style={styles.loadingText}>Memuat rekap cicilan siswa...</Text>
          </View>
        ) : filteredRows.length === 0 ? (
          <View style={styles.emptyCard}>
            <Wallet size={40} color="#cbd5e1" />
            <Text style={styles.emptyTitle}>Tidak Ada Data Siswa</Text>
            <Text style={styles.emptySub}>Ubah filter kelas atau kata kunci pencarian.</Text>
          </View>
        ) : (
          <>
            {filteredRows.map((row, idx) => {
              const { siswa, monthlyTotals, hasDispensasiKepsek } = row;
              const liveStats = getLiveSemesterStats(row);
              const statusBayar = liveStats.statusBayar;
              const liveJumlahSemester = liveStats.jumlahSemester;
              const selisihSem = liveStats.selisihSemester;
              const statusBg =
                statusBayar === 'lunas'
                  ? '#dcfce7'
                  : statusBayar === 'belum_lunas'
                  ? '#fef3c7'
                  : '#fee2e2';
              const statusBorder =
                statusBayar === 'lunas'
                  ? '#86efac'
                  : statusBayar === 'belum_lunas'
                  ? '#fcd34d'
                  : '#fca5a5';
              const statusText =
                statusBayar === 'lunas'
                  ? '#14532d'
                  : statusBayar === 'belum_lunas'
                  ? '#78350f'
                  : '#7f1d1d';

              const cardBg =
                statusBayar === 'lunas'
                  ? '#ecfdf5'
                  : statusBayar === 'belum_lunas'
                  ? '#fffbeb'
                  : '#fef2f2';

              return (
                <View
                  key={siswa.id}
                  style={[
                    styles.studentCard,
                    { backgroundColor: cardBg, borderColor: statusBorder },
                  ]}
                >
                  {/* Baris Atas: Card Identitas Siswa (klik untuk detail) | Kotak Jumlah & Kotak Kurang/Lebih */}
                  <View style={styles.cardHeaderRow}>
                    <TouchableOpacity
                      style={[
                        styles.studentNameBox,
                        { backgroundColor: statusBg, borderColor: statusBorder },
                      ]}
                      onPress={() => handleOpenRincianSiswa(siswa)}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.studentNameTitle, { color: statusText }]} numberOfLines={2}>
                        {idx + 1}. {siswa.nama}
                      </Text>
                      <Text style={[styles.studentMeta, { color: statusText }]}>
                        {siswa.kelas} • {siswa.nipd || '-'}
                      </Text>
                      {selectedSemester === 'Genap' && liveStats.kelebihanDariGanjil > 0 && (
                        <Text style={styles.carryOverMiniText}>
                          +Lebih Ganjil: Rp {liveStats.kelebihanDariGanjil.toLocaleString('id-ID')}
                        </Text>
                      )}
                      {selectedSemester === 'Ganjil' && row.saldoAwalDb > 0 && (
                        <Text style={styles.carryOverMiniText}>
                          +Saldo/PIP: Rp {row.saldoAwalDb.toLocaleString('id-ID')}
                        </Text>
                      )}
                      {hasDispensasiKepsek && (
                        <View style={styles.dispensasiBadge}>
                          <CheckCircle size={10} color="#fff" />
                          <Text style={styles.dispensasiBadgeText}>Diizinkan Kepsek</Text>
                        </View>
                      )}
                    </TouchableOpacity>

                    <View style={styles.rightSummaryCol}>
                      {/* Kotak 1: Jumlah Setoran Semester */}
                      <View style={styles.summaryBoxWrap}>
                        <Text style={styles.summaryLabel}>Jumlah</Text>
                        <View style={styles.jumlahBox}>
                          <Text
                            style={styles.jumlahText}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {liveJumlahSemester > 0
                              ? `Rp ${liveJumlahSemester.toLocaleString('id-ID')}`
                              : '-'}
                          </Text>
                        </View>
                      </View>

                      {/* Kotak 2: Kekurangan / Kelebihan Semester */}
                      <View style={styles.summaryBoxWrap}>
                        <Text
                          style={[
                            styles.summaryLabel,
                            selisihSem < 0
                              ? { color: '#be123c' }
                              : selisihSem > 0
                              ? { color: '#1d4ed8' }
                              : { color: '#047857' },
                          ]}
                        >
                          {selisihSem < 0
                            ? 'Kurang'
                            : selisihSem > 0
                            ? selectedSemester === 'Ganjil'
                              ? 'Lebih → Gnp'
                              : 'Lebih'
                            : 'Lunas'}
                        </Text>
                        <View
                          style={[
                            styles.selisihBox,
                            selisihSem < 0
                              ? styles.selisihBoxKurang
                              : selisihSem > 0
                              ? styles.selisihBoxLebih
                              : styles.selisihBoxLunas,
                          ]}
                        >
                          <Text
                            style={[
                              styles.selisihText,
                              selisihSem < 0
                                ? { color: '#be123c' }
                                : selisihSem > 0
                                ? { color: '#1d4ed8' }
                                : { color: '#047857' },
                            ]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {selisihSem < 0
                              ? `-Rp ${Math.abs(selisihSem).toLocaleString('id-ID')}`
                              : selisihSem > 0
                              ? `+Rp ${selisihSem.toLocaleString('id-ID')}`
                              : 'Rp 0'}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* 2 Baris x 3 Kotak Bulan (Nominal Terlihat Full) */}
                  <View style={{ gap: 6 }}>
                    {[activeMonths.slice(0, 3), activeMonths.slice(3, 6)].map((monthGroup, rowIdx) => (
                      <View key={rowIdx} style={styles.monthsRow}>
                        {monthGroup.map((m) => {
                          if (canCrudTagihan) {
                            const displayVal = getCellDisplayValue(row, m.num);
                            const numVal = getCellNumericValue(row, m.num);
                            const origVal = monthlyTotals[m.num] || 0;
                            const isModified = numVal !== origVal;
                            return (
                              <View key={m.num} style={styles.monthCol}>
                                <Text style={styles.monthLabel}>{m.label}</Text>
                                <TextInput
                                  style={[
                                    styles.monthInputField,
                                    numVal > 0 && styles.monthInputFieldFilled,
                                    isModified && styles.monthInputFieldModified,
                                  ]}
                                  keyboardType="numeric"
                                  value={displayVal}
                                  onChangeText={(txt) => handleBulkInputChange(siswa.id, m.num, txt)}
                                  placeholder="0"
                                  placeholderTextColor="#94a3b8"
                                  returnKeyType="done"
                                />
                              </View>
                            );
                          }
                          const val = monthlyTotals[m.num] || 0;
                          return (
                            <View key={m.num} style={styles.monthCol}>
                              <Text style={styles.monthLabel}>{m.label}</Text>
                              <View style={[styles.monthValueBox, val > 0 && styles.monthValueBoxFilled]}>
                                <Text
                                  style={[styles.monthValueText, val > 0 && styles.monthValueTextFilled]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                >
                                  {val > 0 ? `Rp ${val.toLocaleString('id-ID')}` : '-'}
                                </Text>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    ))}
                  </View>

                  {/* Tombol Izinkan Ujian (Untuk siswa Belum Lunas & Belum Bayar, khusus Kepala Sekolah) */}
                  {statusBayar !== 'lunas' && isKepalaSekolah && (
                    <TouchableOpacity
                      disabled={processingDispensasiId === siswa.id}
                      onPress={() => handleToggleDispensasi(row)}
                      style={[
                        styles.dispensasiActionBtn,
                        hasDispensasiKepsek && styles.dispensasiRevokeBtn,
                      ]}
                    >
                      {hasDispensasiKepsek ? (
                        <>
                          <ShieldOff size={14} color="#dc2626" />
                          <Text style={[styles.dispensasiActionText, { color: '#dc2626' }]}>
                            Cabut Izin Ujian
                          </Text>
                        </>
                      ) : (
                        <>
                          <ShieldCheck size={14} color="#fff" />
                          <Text style={styles.dispensasiActionText}>Izinkan Mengikuti Ujian</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}

            {/* CARD TOTAL KESELURUHAN */}
            <View style={styles.totalCard}>
              <View style={styles.totalHeaderRow}>
                <Text style={styles.totalTitle}>TOTAL ({filteredRows.length} Siswa)</Text>
                <Text style={styles.totalGrandValue}>
                  Rp {grandTotals.totalAll.toLocaleString('id-ID')}
                </Text>
              </View>
              <View style={styles.totalSelisihRow}>
                <View style={styles.totalSelisihPill}>
                  <Text style={styles.totalSelisihLabel}>Total Kurang</Text>
                  <Text style={[styles.totalSelisihVal, { color: '#fecdd3' }]} numberOfLines={1} adjustsFontSizeToFit>
                    -Rp {grandTotals.totalKurang.toLocaleString('id-ID')}
                  </Text>
                </View>
                <View style={styles.totalSelisihPill}>
                  <Text style={styles.totalSelisihLabel}>Total Lebih</Text>
                  <Text style={[styles.totalSelisihVal, { color: '#84D43F' }]} numberOfLines={1} adjustsFontSizeToFit>
                    +Rp {grandTotals.totalLebih.toLocaleString('id-ID')}
                  </Text>
                </View>
              </View>
              <View style={{ gap: 6 }}>
                {[activeMonths.slice(0, 3), activeMonths.slice(3, 6)].map((monthGroup, rowIdx) => (
                  <View key={rowIdx} style={styles.monthsRow}>
                    {monthGroup.map((m) => {
                      const mTotal = grandTotals.perMonth[m.num] || 0;
                      return (
                        <View key={m.num} style={styles.monthCol}>
                          <Text style={[styles.monthLabel, { color: '#c7d2fe' }]}>{m.label}</Text>
                          <View style={styles.totalMonthBox}>
                            <Text
                              style={styles.totalMonthText}
                              numberOfLines={1}
                              adjustsFontSizeToFit
                            >
                              {mTotal > 0 ? `Rp ${mTotal.toLocaleString('id-ID')}` : '-'}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* =====================================================================
          FLOATING BAR SIMPAN MASSAL (KHUSUS OPERATOR & BENDAHARA)
      ===================================================================== */}
      {canCrudTagihan && pendingBulkChangesCount > 0 && (
        <View style={[styles.bulkSaveBar, { paddingBottom: Math.max(insets.bottom + 10, 14) }]}>
          <TouchableOpacity
            style={styles.bulkResetBtn}
            onPress={() => setBulkEdits({})}
            disabled={savingBulk}
          >
            <Text style={styles.bulkResetText}>Batal</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.bulkSaveBtn, savingBulk && { opacity: 0.7 }]}
            onPress={handleBulkSave}
            disabled={savingBulk}
          >
            {savingBulk ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Save size={16} color="#fff" />
            )}
            <Text style={styles.bulkSaveText}>
              {savingBulk
                ? 'Menyimpan Massal...'
                : `Simpan Massal (${pendingBulkChangesCount} Perubahan)`}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* =====================================================================
          MODAL POP-UP RINCIAN TAGIHAN SISWA
      ===================================================================== */}
      <Modal visible={isRincianModalOpen} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCard}>
            {/* Header Modal */}
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {selectedSiswa?.nama || 'Rincian Tagihan'}
                </Text>
                <Text style={styles.modalSub}>
                  Kelas {selectedSiswa?.kelas || '-'} • NIPD: {selectedSiswa?.nipd || '-'} • TA {tahunPelajaran}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsRincianModalOpen(false)} style={styles.modalCloseBtn}>
                <X color="#fff" size={20} />
              </TouchableOpacity>
            </View>

            {/* Tab Switcher Modal */}
            <View style={styles.modalTabRow}>
              {(canCrudTagihan
                ? (['rincian', 'bayar', 'riwayat'] as const)
                : (['rincian', 'riwayat'] as const)
              ).map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setActiveTab(t)}
                  style={[styles.modalTabBtn, activeTab === t && styles.modalTabBtnActive]}
                >
                  <Text style={[styles.modalTabText, activeTab === t && styles.modalTabTextActive]}>
                    {t === 'rincian' ? 'Rincian' : t === 'bayar' ? 'Input Bayar' : `Riwayat (${pemasukanList.length})`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <ScrollView style={{ padding: 16 }} contentContainerStyle={{ paddingBottom: 24 }}>
              {isLoadingLedger ? (
                <ActivityIndicator size="large" color="#1E257F" style={{ marginVertical: 30 }} />
              ) : activeTab === 'rincian' ? (
                <View style={{ gap: 10 }}>
                  <View style={styles.summaryGrid}>
                    <View style={styles.summaryTile}>
                      <Text style={styles.summaryTileLabel}>Total Biaya</Text>
                      <Text style={styles.summaryTileVal}>Rp {totalHarusDibayar.toLocaleString('id-ID')}</Text>
                    </View>
                    <View style={styles.summaryTile}>
                      <Text style={styles.summaryTileLabel}>Sudah Masuk</Text>
                      <Text style={[styles.summaryTileVal, { color: '#059669' }]}>
                        Rp {totalSudahBayar.toLocaleString('id-ID')}
                      </Text>
                    </View>
                    <View style={styles.summaryTile}>
                      <Text style={styles.summaryTileLabel}>Sisa Tagihan</Text>
                      <Text style={[styles.summaryTileVal, { color: selisih > 0 ? '#dc2626' : '#059669' }]}>
                        {selisih <= 0 ? 'LUNAS' : `Rp ${selisih.toLocaleString('id-ID')}`}
                      </Text>
                    </View>
                  </View>

                  {biayaItems.map((item, idx) => (
                    <View key={item.id || idx} style={styles.biayaRow}>
                      <Text style={styles.biayaUraian}>{item.uraian}</Text>
                      <Text style={styles.biayaNominal}>Rp {item.biaya.toLocaleString('id-ID')}</Text>
                    </View>
                  ))}

                  {/* Saldo & Subsidi (Khusus Operator & Bendahara) */}
                  {canCrudTagihan && (
                    <View style={styles.saldoBox}>
                      <Text style={styles.filterLabel}>Saldo Sebelumnya & Subsidi PIP</Text>
                      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                        <TextInput
                          style={[styles.textInput, { flex: 1 }]}
                          keyboardType="numeric"
                          value={String(saldo)}
                          onChangeText={(v) => setSaldo(parseInt(v.replace(/\D/g, ''), 10) || 0)}
                          placeholder="Saldo"
                        />
                        <TextInput
                          style={[styles.textInput, { flex: 1 }]}
                          keyboardType="numeric"
                          value={String(subsidi)}
                          onChangeText={(v) => setSubsidi(parseInt(v.replace(/\D/g, ''), 10) || 0)}
                          placeholder="Subsidi PIP"
                        />
                      </View>
                      <TouchableOpacity
                        style={styles.primaryBtn}
                        onPress={handleSaveSaldo}
                        disabled={isSavingSaldo}
                      >
                        <Save size={15} color="#fff" />
                        <Text style={styles.primaryBtnText}>
                          {isSavingSaldo ? 'Menyimpan...' : 'Simpan Saldo & Subsidi'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ) : activeTab === 'bayar' ? (
                <View style={{ gap: 12 }}>
                  <Text style={styles.filterLabel}>Tanggal Pembayaran</Text>
                  <CustomDatePicker value={inputTanggal} onChange={setInputTanggal} />

                  <Text style={styles.filterLabel}>Nominal Pembayaran (Rp)</Text>
                  <TextInput
                    style={styles.textInput}
                    keyboardType="numeric"
                    value={inputNominal}
                    onChangeText={setInputNominal}
                    placeholder="Contoh: 150000"
                  />

                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: '#059669' }]}
                    onPress={handleAddPemasukan}
                  >
                    <Plus size={16} color="#fff" />
                    <Text style={styles.primaryBtnText}>Simpan Pembayaran</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ gap: 8 }}>
                  {pemasukanList.length === 0 ? (
                    <Text style={{ textAlign: 'center', color: '#94a3b8', paddingVertical: 24 }}>
                      Belum ada riwayat pembayaran.
                    </Text>
                  ) : (
                    pemasukanList.map((p, idx) => (
                      <View key={p.id} style={styles.riwayatRow}>
                        <View>
                          <Text style={styles.riwayatNominal}>Rp {(p.nominal || 0).toLocaleString('id-ID')}</Text>
                          <Text style={styles.riwayatDate}>
                            #{idx + 1} • {p.tanggal}
                          </Text>
                        </View>
                        {canCrudTagihan && (
                          <TouchableOpacity onPress={() => handleDeletePemasukan(p.id)} style={{ padding: 6 }}>
                            <Trash2 size={16} color="#dc2626" />
                          </TouchableOpacity>
                        )}
                      </View>
                    ))
                  )}
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* =====================================================================
          MODAL SCANNER QR KARTU SISWA
      ===================================================================== */}
      <Modal visible={isCameraOpen} animationType="slide">
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            onBarcodeScanned={({ data }) => handleBarcodeScanned(data)}
          />
          <TouchableOpacity
            onPress={() => setIsCameraOpen(false)}
            style={{
              position: 'absolute',
              top: 50,
              right: 20,
              backgroundColor: 'rgba(0,0,0,0.6)',
              padding: 10,
              borderRadius: 999,
            }}
          >
            <X color="#fff" size={24} />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingBottom: 16,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: { padding: 6, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.18)' },
  qrHeaderBtn: { padding: 9, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.2)' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#fff' },
  headerSubtitle: { fontSize: 12, color: 'rgba(255,255,255,0.85)', marginTop: 2 },
  content: { flex: 1 },
  filterCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  filterLabel: { fontSize: 11, fontWeight: '700', color: '#64748b', marginBottom: 4 },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    backgroundColor: '#F8F9FA',
    overflow: 'hidden',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, paddingVertical: 9, fontSize: 13, color: '#1A1818' },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  legendPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  legendText: { fontSize: 10, fontWeight: '700' },
  semesterRuleHint: { fontSize: 10.5, color: '#475569', lineHeight: 15 },
  carryOverMiniText: { fontSize: 10, fontWeight: '700', color: '#1d4ed8', marginTop: 3 },
  centerBox: { paddingVertical: 48, alignItems: 'center', gap: 10 },
  loadingText: { fontSize: 13, color: '#64748b' },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1e293b', marginTop: 10 },
  emptySub: { fontSize: 12, color: '#64748b', marginTop: 4 },
  studentCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  studentNameBox: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    justifyContent: 'center',
  },
  studentNameTitle: { fontSize: 13, fontWeight: '800' },
  studentMeta: { fontSize: 11, fontWeight: '600', opacity: 0.85, marginTop: 2 },
  dispensasiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1E257F',
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginTop: 5,
  },
  dispensasiBadgeText: { fontSize: 9, fontWeight: '700', color: '#fff' },
  rightSummaryCol: { width: 114, justifyContent: 'space-between', gap: 5 },
  summaryBoxWrap: { width: '100%', alignItems: 'center' },
  summaryLabel: { fontSize: 9.5, fontWeight: '700', color: '#64748b', marginBottom: 2 },
  jumlahBox: {
    width: '100%',
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 5,
    alignItems: 'center',
  },
  jumlahText: { fontSize: 11, fontWeight: '800', color: '#1E257F' },
  selisihBox: {
    width: '100%',
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 5,
    paddingHorizontal: 5,
    alignItems: 'center',
  },
  selisihBoxKurang: { backgroundColor: '#ffe4e6', borderColor: '#fda4af' },
  selisihBoxLebih: { backgroundColor: '#dbeafe', borderColor: '#93c5fd' },
  selisihBoxLunas: { backgroundColor: '#dcfce7', borderColor: '#86efac' },
  selisihText: { fontSize: 11, fontWeight: '800' },
  totalSelisihRow: { flexDirection: 'row', gap: 8 },
  totalSelisihPill: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  totalSelisihLabel: { fontSize: 9.5, fontWeight: '700', color: '#c7d2fe' },
  totalSelisihVal: { fontSize: 12, fontWeight: '800', marginTop: 1 },
  monthsRow: { flexDirection: 'row', gap: 5 },
  monthCol: { flex: 1, alignItems: 'center' },
  monthLabel: { fontSize: 10, fontWeight: '700', color: '#64748b', marginBottom: 4 },
  monthValueBox: {
    width: '100%',
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  monthValueBoxFilled: { backgroundColor: '#ECEEFF', borderColor: '#c7d2fe' },
  monthValueText: { fontSize: 10, fontWeight: '700', color: '#94a3b8' },
  monthValueTextFilled: { color: '#1E257F' },
  dispensasiActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1E257F',
    paddingVertical: 9,
    borderRadius: 10,
  },
  dispensasiRevokeBtn: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  dispensasiActionText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  totalCard: {
    backgroundColor: '#1E257F',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  totalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalTitle: { fontSize: 13, fontWeight: '800', color: '#fff' },
  totalGrandValue: { fontSize: 15, fontWeight: '900', color: '#84D43F' },
  totalMonthBox: {
    width: '100%',
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
  },
  totalMonthText: { fontSize: 10, fontWeight: '700', color: '#fff' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  modalHeader: {
    backgroundColor: '#1E257F',
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalTitle: { fontSize: 16, fontWeight: '700', color: '#fff' },
  modalSub: { fontSize: 11, color: '#c7d2fe', marginTop: 2 },
  modalCloseBtn: { padding: 6, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.18)' },
  modalTabRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    padding: 4,
    margin: 12,
    borderRadius: 12,
    gap: 4,
  },
  modalTabBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  modalTabBtnActive: { backgroundColor: '#1E257F' },
  modalTabText: { fontSize: 12, fontWeight: '700', color: '#64748b' },
  modalTabTextActive: { color: '#fff' },
  summaryGrid: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  summaryTile: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
  },
  summaryTileLabel: { fontSize: 10, fontWeight: '700', color: '#64748b' },
  summaryTileVal: { fontSize: 12, fontWeight: '800', color: '#1E257F', marginTop: 3 },
  biayaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  biayaUraian: { fontSize: 12, fontWeight: '600', color: '#1e293b', flex: 1 },
  biayaNominal: { fontSize: 12, fontWeight: '700', color: '#1E257F' },
  saldoBox: {
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#1A1818',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1E257F',
    paddingVertical: 12,
    borderRadius: 12,
  },
  primaryBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  riwayatRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  riwayatNominal: { fontSize: 13, fontWeight: '800', color: '#1E257F' },
  riwayatDate: { fontSize: 11, color: '#64748b', marginTop: 2 },
  bulkDateBox: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  bulkDateLabel: { fontSize: 11, fontWeight: '800', color: '#1E257F' },
  bulkDateHint: { fontSize: 10, color: '#475569', marginTop: 2 },
  pendingBadge: {
    backgroundColor: '#059669',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  pendingBadgeText: { fontSize: 10, fontWeight: '700', color: '#fff' },
  monthsGridEditable: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  monthEditCol: {
    width: '31.5%',
    flexGrow: 1,
  },
  monthInputField: {
    width: '100%',
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    color: '#1A1818',
  },
  monthInputFieldFilled: {
    backgroundColor: '#ECEEFF',
    borderColor: '#A5B4FC',
    color: '#1E257F',
  },
  monthInputFieldModified: {
    backgroundColor: '#D1FAE5',
    borderColor: '#059669',
    color: '#065F46',
  },
  bulkSaveBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingTop: 10,
    flexDirection: 'row',
    gap: 10,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
  },
  bulkResetBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8F9FA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bulkResetText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  bulkSaveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#059669',
    paddingVertical: 12,
    borderRadius: 12,
  },
  bulkSaveText: { fontSize: 13, fontWeight: '800', color: '#fff' },
  excelMiniBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#059669',
    justifyContent: 'center',
    alignItems: 'center',
  },
  printMiniBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
