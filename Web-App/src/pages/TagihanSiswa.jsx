import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import { resolveStudentBiayaMutu, computeSemesterTagihan } from '../utils/biayaMutuHelper';
import * as XLSX from 'xlsx';
import {
  Printer,
  QrCode,
  Trash2,
  RefreshCw,
  Calculator,
  User,
  Search,
  Save,
  AlertCircle,
  Camera,
  X,
  Plus,
  FileWarning,
  ShieldCheck,
  ShieldOff,
  CheckCircle2,
  Eye,
  Wallet,
  Download,
} from 'lucide-react';
import Swal from 'sweetalert2';
import CryptoJS from 'crypto-js';
import { Html5QrcodeScanner } from 'html5-qrcode';
import { grantDispensasiKepsek, revokeDispensasiKepsek } from '../utils/cbtKeuanganHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { getSapaanPegawai } from '../utils/sapaanHelper';

const SECRET_KEY = import.meta.env.VITE_KARTU_SISWA_SECRET || 'KARTU_SISWA_SECRET';

const MONTHS_GANJIL = [
  { num: 7, label: 'Juli' },
  { num: 8, label: 'Agustus' },
  { num: 9, label: 'September' },
  { num: 10, label: 'Oktober' },
  { num: 11, label: 'November' },
  { num: 12, label: 'Desember' },
];

const MONTHS_GENAP = [
  { num: 1, label: 'Januari' },
  { num: 2, label: 'Februari' },
  { num: 3, label: 'Maret' },
  { num: 4, label: 'April' },
  { num: 5, label: 'Mei' },
  { num: 6, label: 'Juni' },
];

export default function TagihanSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const navigate = useNavigate();

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const defaultTahun =
    currentMonth >= 7 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const defaultSemester = currentMonth >= 7 ? 'Ganjil' : 'Genap';

  // Role Detection (Kepala Sekolah untuk Dispensasi; Operator & Bendahara untuk CRUD Tagihan)
  const [isKepalaSekolah, setIsKepalaSekolah] = useState(false);
  const [canCrudTagihan, setCanCrudTagihan] = useState(false);
  const [namaUserLogin, setNamaUserLogin] = useState('Kepala Sekolah');

  // Filter Matriks Utama
  const [kelasList, setKelasList] = useState([]);
  const [selectedKelas, setSelectedKelas] = useState('Semua');
  const [selectedSemester, setSelectedSemester] = useState(defaultSemester); // 'Ganjil' | 'Genap'
  const [sortBy, setSortBy] = useState('nama'); // 'nama' | 'nipd'
  const [searchQuery, setSearchQuery] = useState('');

  // Data Matriks Bulanan
  const [matrixRows, setMatrixRows] = useState([]);
  const [loadingMatrix, setLoadingMatrix] = useState(true);
  const [processingDispensasiId, setProcessingDispensasiId] = useState(null);

  // Inline CRUD & Simpan Massal (Khusus Operator & Bendahara — tanggal otomatis akhir bulan masing-masing)
  const [bulkEdits, setBulkEdits] = useState({}); // { `${siswaId}_${monthNum}`: string }
  const [savingBulk, setSavingBulk] = useState(false);

  // Modal Rincian Tagihan (Tampilan Rincian Lama Menjadi Pop-up)
  const [isRincianModalOpen, setIsRincianModalOpen] = useState(false);
  const [tahunPelajaran, setTahunPelajaran] = useState(defaultTahun);
  const [semesterLedger] = useState('Tahunan');
  const [selectedSiswa, setSelectedSiswa] = useState(null);
  const [biayaItems, setBiayaItems] = useState([]);
  const [pemasukanList, setPemasukanList] = useState([]);
  const [isLoadingLedger, setIsLoadingLedger] = useState(false);
  const [dataLembaga, setDataLembaga] = useState(null);
  const [kepsekSign, setKepsekSign] = useState({ nama: '', nip: '-' });
  const [bendaharaSign, setBendaharaSign] = useState({ nama: '', nip: '-' });

  // Form Pemasukan di Modal Rincian
  const [inputTanggal, setInputTanggal] = useState(new Date().toISOString().split('T')[0]);
  const [inputNominal, setInputNominal] = useState('');

  // Saldo & Subsidi di Modal Rincian
  const [saldo, setSaldo] = useState(0);
  const [subsidi, setSubsidi] = useState(0);
  const [isSavingSaldo, setIsSavingSaldo] = useState(false);

  // Scanner QR Modal
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [scannerInput, setScannerInput] = useState('');
  const scannerInputRef = useRef(null);

  const activeMonths = selectedSemester === 'Ganjil' ? MONTHS_GANJIL : MONTHS_GENAP;

  useEffect(() => {
    const initRoleAndMetadata = async () => {
      try {
        // 1. Deteksi jabatan Kepala Sekolah, Operator & Bendahara
        const storedUser = localStorage.getItem('user_guru') || localStorage.getItem('user');
        const storedRoles = localStorage.getItem('user_roles');
        let userObj = null;
        let rolesArr = [];
        if (storedUser) {
          userObj = JSON.parse(storedUser);
          setNamaUserLogin(userObj?.nama || userObj?.name || 'Kepala Sekolah');
        }
        if (storedRoles) {
          rolesArr = JSON.parse(storedRoles);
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

        // 2. Load data_lembaga, data_kelas & penandatangan (Kepsek + Bendahara)
        const [lembagaRes, kelasRes, jabatanRes] = await Promise.all([
          supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
          supabase.from('data_kelas').select('id, nama_kelas, tingkat').order('nama_kelas', { ascending: true }),
          supabase
            .from('jabatan_guru')
            .select(
              'guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, data_guru(nama, nip, tanggal_keluar)'
            ),
        ]);

        const lembaga = lembagaRes.data || null;
        if (lembaga) setDataLembaga(lembaga);
        if (kelasRes.data) setKelasList(kelasRes.data);

        const activeJab = (jabatanRes.data || []).filter((j) => !j.data_guru?.tanggal_keluar);
        const kepRow = activeJab.find((j) =>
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
        const bendRow =
          activeJab.find((j) =>
            [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r) => String(r).toLowerCase())
              .some((r) => r.includes('bendahara') && !r.includes('panitia'))
          ) ||
          activeJab.find((j) =>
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
      } catch (err) {
        console.error('Error init TagihanSiswa:', err);
      }
    };

    initRoleAndMetadata();
  }, []);

  useEffect(() => {
    fetchMatrixData();
  }, [selectedKelas, selectedSemester, kelasList]);

  useEffect(() => {
    let scanner = null;
    if (isCameraOpen) {
      scanner = new Html5QrcodeScanner('reader', { fps: 10, qrbox: { width: 250, height: 250 } }, false);
      scanner.render(
        (decodedText) => {
          if (scanner) {
            scanner.clear().catch((e) => console.warn(e));
          }
          setIsCameraOpen(false);
          processScanText(decodedText);
        },
        () => {}
      );
    }
    return () => {
      if (scanner) {
        scanner.clear().catch((e) => console.error(e));
      }
    };
  }, [isCameraOpen]);

  const resolveTingkatFromKelas = (namaKelas = '') => {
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
      // 1. Ambil siswa aktif (kecualikan Calon Siswa & Cabang)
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

      // Kecualikan siswa Cabang sesuai aturan sekolah
      const activeSiswa = (siswaRes.data || []).filter(
        (s) => String(s.status_siswa || '').trim().toLowerCase() !== 'cabang'
      );

      const allConfigs = configRes.data || [];
      const allPemasukan = pemasukanRes.data || [];
      const allSaldo = saldoRes.data || [];
      const allDispensasi = dispensasiRes.data || [];

      const dispensasiSet = new Set();
      allDispensasi.forEach((d) => {
        const isApproved = d.meta_data?.status === 'DISETUJUI' || !d.meta_data?.status;
        if (isApproved) {
          if (d.nipd) dispensasiSet.add(String(d.nipd));
          if (d.meta_data?.siswa_id) dispensasiSet.add(String(d.meta_data.siswa_id));
        }
      });

      const computed = activeSiswa.map((siswa) => {
        const tahunSiswa = siswa.tahun_ajaran || defaultTahun;
        const tingkat = resolveTingkatFromKelas(siswa.kelas);

        // Hitung total biaya 1 tahun sesuai aturan Pindahan Kelas 7 & Pengganti Dana BOS (> 31 Agu)
        const { totalHarus1Tahun } = resolveStudentBiayaMutu({
          siswa,
          allConfigs,
          defaultTahun,
          tingkat,
          forcedTahun: tahunSiswa,
        });

        // Hitung pemasukan siswa pada tahun ajaran siswa, dipisah per semester (Ganjil Jul-Des vs Genap Jan-Jun)
        const studentPemasukan = allPemasukan.filter(
          (p) => Number(p.siswa_id) === Number(siswa.id) && p.tahun_pelajaran === tahunSiswa
        );

        const monthlyTotals = {};
        activeMonths.forEach((m) => {
          monthlyTotals[m.num] = 0;
        });

        let bayarGanjilDb = 0;
        let bayarGenapDb = 0;
        studentPemasukan.forEach((p) => {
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
          (sl) => Number(sl.siswa_id) === Number(siswa.id) && sl.tahun_pelajaran === tahunSiswa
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
          statusBayar: semCalc.statusBayar, // 'lunas' | 'belum_lunas' | 'belum_bayar'
          hasDispensasiKepsek,
        };
      });

      setMatrixRows(computed);
      setBulkEdits({});
    } catch (err) {
      console.error('Error fetchMatrixData:', err);
      Swal.fire('Gagal Memuat', 'Terjadi kesalahan saat memuat rekap cicilan siswa.', 'error');
    } finally {
      setLoadingMatrix(false);
    }
  };

  const filteredMatrixRows = useMemo(() => {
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

  const resolveDateForMonth = (monthNum, tahunAjaranStr) => {
    const parts = String(tahunAjaranStr || defaultTahun).split('/');
    const startYear = parseInt(parts[0], 10) || currentYear;
    const endYear = parseInt(parts[1], 10) || startYear + 1;
    const targetYear = monthNum >= 7 ? startYear : endYear;
    const lastDay = new Date(targetYear, monthNum, 0).getDate();
    return `${targetYear}-${String(monthNum).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  };

  const getCellDisplayValue = (siswaId, monthNum, originalVal) => {
    const key = `${siswaId}_${monthNum}`;
    if (Object.prototype.hasOwnProperty.call(bulkEdits, key)) {
      return bulkEdits[key];
    }
    return originalVal > 0 ? String(originalVal) : '';
  };

  const getCellNumericValue = (siswaId, monthNum, originalVal) => {
    const key = `${siswaId}_${monthNum}`;
    if (Object.prototype.hasOwnProperty.call(bulkEdits, key)) {
      return parseInt(String(bulkEdits[key]).replace(/\D/g, ''), 10) || 0;
    }
    return originalVal || 0;
  };

  const getLiveSemesterStats = (row) => {
    const liveJumlahSem = activeMonths.reduce(
      (sum, m) => sum + getCellNumericValue(row.siswa.id, m.num, row.monthlyTotals[m.num] || 0),
      0
    );
    return computeSemesterTagihan({
      totalHarus1Tahun: row.totalHarus1Tahun,
      bayarGanjil: selectedSemester === 'Ganjil' ? liveJumlahSem : row.bayarGanjilDb,
      bayarGenap: selectedSemester === 'Genap' ? liveJumlahSem : row.bayarGenapDb,
      saldoAwal: row.saldoAwalDb,
      selectedSemester,
    });
  };

  const pendingBulkChangesCount = useMemo(() => {
    let count = 0;
    matrixRows.forEach((row) => {
      activeMonths.forEach((m) => {
        const key = `${row.siswa.id}_${m.num}`;
        if (Object.prototype.hasOwnProperty.call(bulkEdits, key)) {
          const newVal = parseInt(String(bulkEdits[key]).replace(/\D/g, ''), 10) || 0;
          const oldVal = row.monthlyTotals[m.num] || 0;
          if (newVal !== oldVal) count++;
        }
      });
    });
    return count;
  }, [bulkEdits, matrixRows, activeMonths]);

  const handleBulkSave = async () => {
    if (!canCrudTagihan || pendingBulkChangesCount === 0) return;
    setSavingBulk(true);
    try {
      const inserts = [];
      const deleteIds = [];

      // Ambil daftar pemasukan saat ini untuk siswa yang berubah
      const changedSiswaIds = new Set();
      const changes = [];

      matrixRows.forEach((row) => {
        activeMonths.forEach((m) => {
          const key = `${row.siswa.id}_${m.num}`;
          if (Object.prototype.hasOwnProperty.call(bulkEdits, key)) {
            const newVal = parseInt(String(bulkEdits[key]).replace(/\D/g, ''), 10) || 0;
            const oldVal = row.monthlyTotals[m.num] || 0;
            if (newVal !== oldVal) {
              changedSiswaIds.add(row.siswa.id);
              changes.push({
                siswa: row.siswa,
                monthNum: m.num,
                oldVal,
                newVal,
                tahunSiswa: row.siswa.tahun_ajaran || defaultTahun,
              });
            }
          }
        });
      });

      let existingTx = [];
      if (changedSiswaIds.size > 0) {
        const { data: txData, error: txErr } = await supabase
          .from('tb_pemasukan_siswa')
          .select('id, siswa_id, tanggal, nominal, tahun_pelajaran')
          .in('siswa_id', Array.from(changedSiswaIds));
        if (txErr) throw txErr;
        existingTx = txData || [];
      }

      changes.forEach(({ siswa, monthNum, oldVal, newVal, tahunSiswa }) => {
        // Tanggal transaksi WAJIB mengikuti Tahun Pelajaran berjalan (defaultTahun), bukan tahun angkatan masuk siswa!
        const targetDate = resolveDateForMonth(monthNum, defaultTahun);

        if (newVal > oldVal) {
          // Tambah selisih sebagai cicilan baru di tanggal akhir bulan masing-masing (riwayat lama tetap aman)
          inserts.push({
            siswa_id: siswa.id,
            tahun_pelajaran: tahunSiswa,
            semester: 'Tahunan',
            tanggal: targetDate,
            nominal: newVal - oldVal,
          });
        } else {
          // Jika dikurangi atau dihapus (0): bersihkan transaksi bulan tersebut lalu insert nominal baru jika > 0
          const monthTx = existingTx.filter((t) => {
            if (Number(t.siswa_id) !== Number(siswa.id) || t.tahun_pelajaran !== tahunSiswa || !t.tanggal) {
              return false;
            }
            return new Date(t.tanggal).getMonth() + 1 === monthNum;
          });
          monthTx.forEach((t) => deleteIds.push(t.id));

          if (newVal > 0) {
            inserts.push({
              siswa_id: siswa.id,
              tahun_pelajaran: tahunSiswa,
              semester: 'Tahunan',
              tanggal: targetDate,
              nominal: newVal,
            });
          }
        }
      });

      if (deleteIds.length > 0) {
        const { error: delErr } = await supabase.from('tb_pemasukan_siswa').delete().in('id', deleteIds);
        if (delErr) throw delErr;
      }

      if (inserts.length > 0) {
        const { error: insErr } = await supabase.from('tb_pemasukan_siswa').insert(inserts);
        if (insErr) throw insErr;
      }

      setBulkEdits({});
      await fetchMatrixData();
      Swal.fire({
        icon: 'success',
        title: 'Simpan Massal Berhasil',
        text: `${changes.length} data cicilan siswa berhasil disimpan (otomatis tanggal akhir bulan masing-masing).`,
        timer: 2000,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Error handleBulkSave:', err);
      Swal.fire('Gagal Menyimpan', err.message || 'Terjadi kesalahan saat simpan massal.', 'error');
    } finally {
      setSavingBulk(false);
    }
  };

  const footerTotals = useMemo(() => {
    const perMonth = {};
    activeMonths.forEach((m) => {
      perMonth[m.num] = 0;
    });
    let grandTotal = 0;
    let totalTarget = 0;
    let totalKurang = 0;
    let totalLebih = 0;
    filteredMatrixRows.forEach((row) => {
      activeMonths.forEach((m) => {
        const v = getCellNumericValue(row.siswa.id, m.num, row.monthlyTotals[m.num] || 0);
        perMonth[m.num] += v;
        grandTotal += v;
      });
      const stats = getLiveSemesterStats(row);
      totalTarget += stats.targetSemester;
      totalKurang += stats.sisaTunggakan;
      totalLebih += stats.kelebihanBayar;
    });
    return { perMonth, grandTotal, totalTarget, totalKurang, totalLebih };
  }, [filteredMatrixRows, activeMonths, bulkEdits, selectedSemester]);

  // Ekspor Rekap Matriks Tagihan & Tunggakan Siswa ke Excel (.xlsx)
  const handleExportMatrixExcel = () => {
    if (filteredMatrixRows.length === 0) {
      Swal.fire('Data Kosong', 'Tidak ada data siswa untuk diekspor.', 'info');
      return;
    }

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

    const dataRows = filteredMatrixRows.map((row, idx) => {
      const monthVals = activeMonths.map((m) =>
        getCellNumericValue(row.siswa.id, m.num, row.monthlyTotals[m.num] || 0)
      );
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
      `TOTAL (${filteredMatrixRows.length} Siswa)`,
      '',
      ...activeMonths.map((m) => footerTotals.perMonth[m.num] || 0),
      footerTotals.grandTotal,
      footerTotals.totalTarget,
      footerTotals.totalLebih - footerTotals.totalKurang,
      `Kurang: ${footerTotals.totalKurang.toLocaleString('id-ID')} | Lebih: ${footerTotals.totalLebih.toLocaleString('id-ID')}`,
      '',
    ];

    const sheetData = [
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
    ];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 13 },
      { wch: 28 },
      { wch: 10 },
      ...activeMonths.map(() => ({ wch: 13 })),
      { wch: 16 },
      { wch: 18 },
      { wch: 18 },
      { wch: 24 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap Tagihan');
    const safeKelas = String(selectedKelas).replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `Rekap_Tagihan_${safeKelas}_Sem_${selectedSemester}_${defaultTahun.replace('/', '-')}.xlsx`);
  };

  // Cetak Laporan Resmi Rekap Matriks Tagihan & Tunggakan (A4 Landscape + Kop + TTD Kepsek & Bendahara)
  const handlePrintMatrixReport = () => {
    if (filteredMatrixRows.length === 0) {
      Swal.fire('Data Kosong', 'Tidak ada data siswa untuk dicetak.', 'info');
      return;
    }

    const rowStatsList = filteredMatrixRows.map((r) => ({ row: r, stats: getLiveSemesterStats(r) }));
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
            const v = getCellNumericValue(row.siswa.id, m.num, row.monthlyTotals[m.num] || 0);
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
            <td><b>${row.siswa.nama}</b><br/><span style="font-size:8.5px;color:#555;">${row.siswa.kelas || '-'} • ${row.siswa.nipd || '-'}</span></td>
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
        <meta charset="utf-8" />
        <title>Rekap Tagihan Siswa - ${selectedKelas}</title>
        <style>
          @page { size: A4 landscape; margin: 12mm; }
          body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 10px; margin: 0; }
          .kop { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 10px; }
          .kop-text { flex: 1; text-align: center; }
          .kop-text h1 { margin: 2px 0; font-size: 15px; text-transform: uppercase; }
          .kop-text p { margin: 1px 0; font-size: 10px; }
          .title { text-align: center; margin-bottom: 10px; }
          .title h2 { margin: 0; font-size: 12.5px; text-transform: uppercase; text-decoration: underline; }
          .title p { margin: 2px 0; font-size: 10px; }
          .kpi-row { display: flex; gap: 8px; margin-bottom: 10px; }
          .kpi { flex: 1; border: 1px solid #000; padding: 5px 8px; font-size: 9.5px; }
          table { width: 100%; border-collapse: collapse; font-size: 9.2px; }
          th, td { border: 1px solid #000; padding: 4px 5px; }
          th { background: #f3f4f6; text-align: center; }
          tfoot td { background: #f3f4f6; font-weight: bold; }
          .sign-row { display: flex; justify-content: space-between; margin-top: 22px; page-break-inside: avoid; font-size: 10.5px; }
          .sign-box { width: 230px; text-align: center; }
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
        <div class="title">
          <h2>LAPORAN REKAPITULASI TAGIHAN &amp; CICILAN SISWA PER SEMESTER</h2>
          <p>Tahun Pelajaran: <b>${defaultTahun}</b> • Semester: <b>${selectedSemester}</b> • Kelas: <b>${selectedKelas === 'Semua' ? 'Semua Kelas' : `Kelas ${selectedKelas}`}</b></p>
        </div>
        <div class="kpi-row">
          <div class="kpi"><b>Siswa:</b> ${filteredMatrixRows.length} (Lunas: ${jmlLunas} • Cicil: ${jmlCicil} • Belum: ${jmlBelum})</div>
          <div class="kpi"><b>Target Sem. ${selectedSemester}:</b> Rp ${totalTargetAll.toLocaleString('id-ID')}</div>
          <div class="kpi"><b>Total Kekurangan:</b> Rp ${totalKurangAll.toLocaleString('id-ID')}</div>
          <div class="kpi"><b>Total Kelebihan:</b> Rp ${totalLebihAll.toLocaleString('id-ID')}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:24px;">No</th>
              <th style="text-align:left;">Nama Siswa</th>
              ${activeMonths.map((m) => `<th>${m.label}</th>`).join('')}
              <th>Jml Sem.</th>
              <th>Target Sem.</th>
              <th>Kurang / Lebih</th>
              <th style="width:48px;">Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <td colspan="2" style="text-align:right;">TOTAL (${filteredMatrixRows.length} SISWA)</td>
              ${activeMonths.map((m) => `<td style="text-align:right;">${(footerTotals.perMonth[m.num] || 0).toLocaleString('id-ID')}</td>`).join('')}
              <td style="text-align:right;">${footerTotals.grandTotal.toLocaleString('id-ID')}</td>
              <td style="text-align:right;">${totalTargetAll.toLocaleString('id-ID')}</td>
              <td style="text-align:right;">
                <span style="color:#be123c;">-Rp ${totalKurangAll.toLocaleString('id-ID')}</span>
                ${totalLebihAll > 0 ? `<br/><span style="color:#1d4ed8;font-size:8.5px;">+Rp ${totalLebihAll.toLocaleString('id-ID')}</span>` : ''}
              </td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        <div class="sign-row">
          <div class="sign-box">
            <p style="margin:0;">Mengetahui,</p>
            <p style="margin:2px 0 52px;font-weight:bold;">Kepala Sekolah</p>
            <p style="margin:0;font-weight:bold;text-decoration:underline;">${kepsekSign.nama || '( ................................... )'}</p>
            <p style="margin:2px 0 0;font-size:9.5px;">NIP. ${kepsekSign.nip || '-'}</p>
          </div>
          <div class="sign-box">
            <p style="margin:0;">${kotaCetak}, ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            <p style="margin:2px 0 52px;font-weight:bold;">Bendahara Sekolah</p>
            <p style="margin:0;font-weight:bold;text-decoration:underline;">${bendaharaSign.nama || '( ................................... )'}</p>
            <p style="margin:2px 0 0;font-size:9.5px;">NIP. ${bendaharaSign.nip || '-'}</p>
          </div>
        </div>
        <script>window.onload = function() { window.print(); };</script>
      </body>
      </html>
    `;

    const printWin = window.open('', '_blank', 'width=1100,height=760');
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
    } else {
      Swal.fire('Pop-up Diblokir', 'Izinkan pop-up browser untuk mencetak laporan rekap tagihan.', 'warning');
    }
  };

  const handleToggleDispensasi = async (row) => {
    if (!isKepalaSekolah) return;
    const { siswa, hasDispensasiKepsek, sisaTunggakan } = row;

    if (hasDispensasiKepsek) {
      const confirm = await Swal.fire({
        title: 'Cabut Izin Ujian?',
        text: `Cabut dispensasi ujian CBT untuk ${siswa.nama}?`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#dc2626',
        confirmButtonText: 'Ya, Cabut Izin',
        cancelButtonText: 'Batal',
      });
      if (!confirm.isConfirmed) return;

      setProcessingDispensasiId(siswa.id);
      try {
        const { error } = await revokeDispensasiKepsek(siswa);
        if (error) throw error;
        Swal.fire('Izin Dicabut', `Dispensasi ujian untuk ${siswa.nama} telah dicabut.`, 'success');
        await fetchMatrixData();
      } catch (err) {
        Swal.fire('Gagal', err.message || 'Gagal mencabut izin ujian.', 'error');
      } finally {
        setProcessingDispensasiId(null);
      }
    } else {
      const confirm = await Swal.fire({
        title: 'Izinkan Mengikuti Ujian?',
        text: `Berikan persetujuan/dispensasi Kepala Sekolah agar ${siswa.nama} (${siswa.kelas}) dapat mengikuti ujian CBT meskipun belum membayar?`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonColor: '#1E257F',
        confirmButtonText: 'Ya, Izinkan Ujian',
        cancelButtonText: 'Batal',
      });
      if (!confirm.isConfirmed) return;

      setProcessingDispensasiId(siswa.id);
      try {
        const { error } = await grantDispensasiKepsek(siswa, {
          namaKepsek: namaUserLogin,
          sisaTunggakan,
          agendaUjian: `Ujian Semester ${selectedSemester}`,
        });
        if (error) throw error;
        Swal.fire(
          'Diizinkan Mengikuti Ujian',
          `${siswa.nama} kini dapat mengikuti ujian CBT setelah scan QR kartu siswa.`,
          'success'
        );
        await fetchMatrixData();
      } catch (err) {
        Swal.fire('Gagal', err.message || 'Gagal menyimpan persetujuan Kepala Sekolah.', 'error');
      } finally {
        setProcessingDispensasiId(null);
      }
    }
  };

  // =========================================================================
  // LOGIKA POP-UP RINCIAN TAGIHAN SISWA (Dipertahankan Penuh dari Halaman Lama)
  // =========================================================================
  const decryptNIPD = (encryptedText) => {
    try {
      const bytes = CryptoJS.AES.decrypt(encryptedText, SECRET_KEY);
      const decrypted = bytes.toString(CryptoJS.enc.Utf8);
      return decrypted || encryptedText;
    } catch (e) {
      return encryptedText;
    }
  };

  const handleOpenRincianSiswa = async (siswa) => {
    if (siswa.status_siswa && siswa.status_siswa.toLowerCase() === 'cabang') {
      Swal.fire({
        icon: 'warning',
        title: 'Siswa Cabang',
        text: 'Urusan pembayaran siswa ini pada SMP IT Assalam Kebondanas.',
      });
      return;
    }
    setSelectedSiswa(siswa);
    const tahun = siswa.tahun_ajaran || defaultTahun;
    setTahunPelajaran(tahun);
    setIsRincianModalOpen(true);
    await loadLedger(siswa, tahun);
  };

  const processScanText = async (scannedText) => {
    const nipdToSearch = decryptNIPD(scannedText);
    try {
      const { data: siswaData, error: siswaError } = await supabase
        .from('data_siswa')
        .select('*')
        .eq('nipd', nipdToSearch)
        .maybeSingle();

      if (siswaError) throw siswaError;
      if (!siswaData) {
        Swal.fire('Tidak Ditemukan', `Siswa dengan NIPD: ${nipdToSearch} tidak ditemukan di database.`, 'error');
        return;
      }
      await handleOpenRincianSiswa(siswaData);
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal', 'Terjadi kesalahan saat memproses data scan.', 'error');
    }
  };

  const handleScanSubmit = async (e) => {
    e.preventDefault();
    if (!scannerInput.trim()) return;
    const nipdToSearch = scannerInput.trim();
    setScannerInput('');
    await processScanText(nipdToSearch);
  };

  const loadLedger = async (siswa = selectedSiswa, forcedTahun = null) => {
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
      console.error(err);
      Swal.fire('Peringatan', 'Terjadi kendala saat memuat rincian tagihan siswa.', 'warning');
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

      Swal.fire({
        icon: 'success',
        title: 'Tersimpan',
        text: 'Data Saldo & Subsidi berhasil disimpan.',
        timer: 1500,
        showConfirmButton: false,
      });
      await fetchMatrixData();
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal', 'Gagal menyimpan saldo & subsidi.', 'error');
    } finally {
      setIsSavingSaldo(false);
    }
  };

  const handleAddPemasukan = async (e) => {
    e.preventDefault();
    if (!selectedSiswa) return;
    const numericVal = parseInt(String(inputNominal).replace(/\D/g, ''), 10);
    if (!numericVal || numericVal <= 0) {
      Swal.fire('Peringatan', 'Masukkan nominal pembayaran yang valid.', 'warning');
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
      Swal.fire({
        icon: 'success',
        title: 'Pembayaran Tercatat',
        timer: 1300,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal', 'Gagal mencatat pembayaran.', 'error');
    } finally {
      setIsLoadingLedger(false);
    }
  };

  const handleDeletePemasukan = async (id) => {
    const result = await Swal.fire({
      title: 'Hapus Pemasukan?',
      text: 'Data transaksi ini akan dihapus permanen!',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#dc2626',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, hapus!',
    });
    if (!result.isConfirmed) return;

    setIsLoadingLedger(true);
    try {
      const { error } = await supabase.from('tb_pemasukan_siswa').delete().eq('id', id);
      if (error) throw error;
      await loadLedger(selectedSiswa, tahunPelajaran);
      await fetchMatrixData();
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal', 'Terjadi kesalahan saat menghapus data.', 'error');
    } finally {
      setIsLoadingLedger(false);
    }
  };

  const totalHarusDibayar = biayaItems.reduce((sum, item) => sum + item.biaya, 0);
  const totalPemasukan = pemasukanList.reduce((sum, item) => sum + item.nominal, 0);
  const totalSudahBayar = totalPemasukan + saldo + subsidi;
  const selisih = totalHarusDibayar - totalSudahBayar;
  const isLunas = selisih === 0;
  const isLebih = selisih < 0;
  const isKurang = selisih > 0;
  const kembalian = isLebih ? Math.abs(selisih) : 0;
  const kurang = isKurang ? selisih : 0;

  let remainingAlloc = totalSudahBayar;
  const allocatedItems = biayaItems.map((item) => {
    let statusText = '';
    let statusColor = '';
    if (remainingAlloc >= item.biaya) {
      statusText = 'Lunas';
      statusColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      remainingAlloc -= item.biaya;
    } else if (remainingAlloc > 0) {
      statusText = `Rp ${(item.biaya - remainingAlloc).toLocaleString('id-ID')}`;
      statusColor = 'bg-red-50 text-red-600 border-red-200';
      remainingAlloc = 0;
    } else {
      statusText = `Rp ${item.biaya.toLocaleString('id-ID')}`;
      statusColor = 'bg-red-50 text-red-600 border-red-200';
    }
    return { ...item, statusText, statusColor };
  });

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
              <Wallet size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Tagihan &amp; Cicilan Siswa
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Rekap cicilan bulanan, status kelayakan ujian CBT, dan rincian pembayaran siswa.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={fetchMatrixData}
              disabled={loadingMatrix}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-gray-50 text-gray-700 font-bold text-xs rounded-xl border border-gray-200 shadow-xs transition disabled:opacity-50"
            >
              <RefreshCw size={14} className={loadingMatrix ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              onClick={handleExportMatrixExcel}
              disabled={loadingMatrix || filteredMatrixRows.length === 0}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-xs rounded-[10px] transition disabled:opacity-50"
              title="Ekspor Rekap Tagihan ke Excel"
            >
              <Download size={14} />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={handlePrintMatrixReport}
              disabled={loadingMatrix || filteredMatrixRows.length === 0}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 font-bold text-xs rounded-[10px] transition disabled:opacity-50"
              title="Cetak Laporan Rekap Tagihan Resmi"
            >
              <Printer size={14} />
              <span>Cetak Rekap</span>
            </button>
            <button
              onClick={() => setIsCameraOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-primaryContainer hover:bg-indigo-100 text-primary font-bold text-xs rounded-[10px] border border-indigo-200 transition"
            >
              <QrCode size={14} />
              <span>Scan Kartu</span>
            </button>
            {canCrudTagihan && (
              <button
                type="button"
                onClick={handleBulkSave}
                disabled={savingBulk || pendingBulkChangesCount === 0}
                className={`flex items-center gap-1.5 px-4 py-2.5 font-bold text-xs rounded-[10px] shadow-sm transition ${
                  pendingBulkChangesCount > 0
                    ? 'bg-primary hover:bg-primary/90 text-white'
                    : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                }`}
              >
                <Save size={14} />
                <span>
                  {savingBulk
                    ? 'Menyimpan...'
                    : pendingBulkChangesCount > 0
                    ? `Simpan Massal (${pendingBulkChangesCount})`
                    : 'Simpan Massal'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* =====================================================================
          PANEL FILTER KELAS, SEMESTER, PENCARIAN & LEGENDA STATUS
      ===================================================================== */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 space-y-3 print:hidden">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          {/* Filter Kelas */}
          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Filter Kelas</label>
            <select
              value={selectedKelas}
              onChange={(e) => setSelectedKelas(e.target.value)}
              className="w-full px-3 py-2 text-xs font-bold bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary transition"
            >
              <option value="Semua">Semua Kelas</option>
              {kelasList.map((k) => (
                <option key={k.id} value={k.nama_kelas}>
                  Kelas {k.nama_kelas}
                </option>
              ))}
            </select>
          </div>

          {/* Filter Semester */}
          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Semester</label>
            <select
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value)}
              className="w-full px-3 py-2 text-xs font-bold bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary transition"
            >
              <option value="Ganjil">Ganjil (Jul – Des)</option>
              <option value="Genap">Genap (Jan – Jun)</option>
            </select>
          </div>

          {/* Filter Urutan (Nama / NIPD) */}
          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Urutkan</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="w-full px-3 py-2 text-xs font-bold bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary transition"
            >
              <option value="nama">Nama (A – Z)</option>
              <option value="nipd">NIPD (Terkecil)</option>
            </select>
          </div>

          {/* Pencarian Nama / NIPD */}
          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">Cari Siswa</label>
            <div className="relative flex items-center">
              <Search size={15} className="absolute left-3 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama siswa / NIPD..."
                className="w-full pl-9 pr-8 py-2 text-xs font-medium bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 text-gray-400 hover:text-gray-600"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Legenda Warna Status */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-gray-100 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
            Hijau: Lunas (Bisa Mengikuti Ujian)
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            Kuning: Belum Lunas / Cicilan (Perlu Izin Kepsek)
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-100 text-red-800 border border-red-200">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
            Merah: Belum Bayar Sama Sekali (Perlu Izin Kepsek)
          </span>
          <span className="ml-auto text-gray-500 font-medium">
            Tagihan dihitung per semester (50% Ganjil, 50% Genap — kelebihan otomatis diteruskan ke semester berikutnya). Klik nama siswa untuk rincian.
          </span>
        </div>
      </div>

      {/* =====================================================================
          TABEL MATRIKS CICILAN BULANAN (Pola 1 Sticky Header)
      ===================================================================== */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-clip print:hidden">
        {loadingMatrix ? (
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky-page-thead bg-primary text-white">
              <tr>
                <th className="py-3 px-2 text-center w-10 border-b border-r border-indigo-900/40 font-bold uppercase tracking-wider">No</th>
                <th className="py-3 px-3 text-left border-b border-r border-indigo-900/40 font-bold uppercase tracking-wider">Nama Siswa</th>
                {activeMonths.map((m) => (
                  <th key={m.num} className="py-3 px-2 text-right border-b border-r border-indigo-900/40 font-bold uppercase tracking-wider">
                    {m.label}
                  </th>
                ))}
                <th className="py-3 px-3 text-right bg-[#14195C] border-b border-r border-indigo-900/40 font-bold uppercase tracking-wider">Jumlah</th>
                <th className="py-3 px-3 text-right bg-[#14195C] border-b border-indigo-900/40 font-bold uppercase tracking-wider">Kurang / Lebih</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td className="py-3 px-2 text-center"><div className="h-4 w-5 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="py-3 px-3"><div className="h-4 w-40 bg-gray-200 rounded animate-pulse" /></td>
                  {activeMonths.map((m) => (
                    <td key={m.num} className="py-3 px-2"><div className="h-4 w-14 bg-gray-200 rounded animate-pulse ml-auto" /></td>
                  ))}
                  <td className="py-3 px-3"><div className="h-4 w-20 bg-gray-200 rounded animate-pulse ml-auto" /></td>
                  <td className="py-3 px-3"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse ml-auto" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : filteredMatrixRows.length === 0 ? (
          <div className="py-16 text-center text-gray-500 space-y-1">
            <p className="text-sm font-bold text-gray-700">Tidak ada data siswa</p>
            <p className="text-xs">Ubah filter kelas atau kata kunci pencarian {getSapaanPegawai()}.</p>
          </div>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky-page-thead bg-primary text-white">
              <tr>
                <th className="py-3 px-2 text-center w-10 border-b border-r border-indigo-900/40 font-bold uppercase tracking-wider">No</th>
                <th className="py-3 px-3 text-left min-w-[200px] border-b border-r border-indigo-900/40 font-bold uppercase tracking-wider">Nama Siswa</th>
                {activeMonths.map((m) => (
                  <th key={m.num} className="py-3 px-2 text-right border-b border-r border-indigo-900/40 font-bold uppercase tracking-wider whitespace-nowrap">
                    {m.label}
                  </th>
                ))}
                <th className="py-3 px-3 text-right bg-[#14195C] border-b border-r border-indigo-900/40 font-bold uppercase tracking-wider whitespace-nowrap">
                  Jumlah
                </th>
                <th className="py-3 px-3 text-right bg-[#14195C] border-b border-indigo-900/40 font-bold uppercase tracking-wider whitespace-nowrap">
                  Kurang / Lebih
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredMatrixRows.map((row, idx) => {
                const { siswa, monthlyTotals, hasDispensasiKepsek } = row;
                const liveStats = getLiveSemesterStats(row);
                const statusBayar = liveStats.statusBayar;

                const rowColorClass =
                  statusBayar === 'lunas'
                    ? 'bg-emerald-100/80 hover:bg-emerald-100 text-emerald-950'
                    : statusBayar === 'belum_lunas'
                    ? 'bg-amber-100/80 hover:bg-amber-100 text-amber-950'
                    : 'bg-red-100/80 hover:bg-red-100 text-red-950';

                const cellBorderClass =
                  statusBayar === 'lunas'
                    ? 'border-emerald-200/80'
                    : statusBayar === 'belum_lunas'
                    ? 'border-amber-200/80'
                    : 'border-red-200/80';

                return (
                  <tr key={siswa.id} className={`${rowColorClass} transition`}>
                    <td className={`py-2.5 px-3 text-center font-bold border-r ${cellBorderClass}`}>
                      {idx + 1}
                    </td>

                    {/* Sel Nama Siswa & Tombol Izin Ujian Khusus Kepala Sekolah */}
                    <td className={`py-2.5 px-3.5 border-r ${cellBorderClass}`}>
                      <div className="flex flex-col gap-1">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handleOpenRincianSiswa(siswa)}
                            className="text-left font-bold hover:underline leading-snug"
                            title="Klik untuk melihat rincian tagihan & input pembayaran"
                          >
                            {siswa.nama}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenRincianSiswa(siswa)}
                            className="p-1 rounded-lg bg-white/70 hover:bg-white text-gray-700 shrink-0 transition"
                            title="Buka Rincian Tagihan"
                          >
                            <Eye size={13} />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="font-semibold opacity-80">
                            {siswa.kelas} • {siswa.nipd || '-'}
                          </span>
                          {hasDispensasiKepsek && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-700 text-white font-bold">
                              <CheckCircle2 size={10} /> Diizinkan Kepsek
                            </span>
                          )}
                        </div>

                        {/* Tombol Izinkan Ujian untuk siswa BELUM LUNAS (Kuning) & BELUM BAYAR (Merah), khusus Kepala Sekolah */}
                        {statusBayar !== 'lunas' && isKepalaSekolah && (
                          <div className="pt-1">
                            <button
                              type="button"
                              disabled={processingDispensasiId === siswa.id}
                              onClick={() => handleToggleDispensasi(row)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold shadow-xs transition ${
                                hasDispensasiKepsek
                                  ? 'bg-white text-red-700 border border-red-300 hover:bg-red-50'
                                  : 'bg-primary text-white hover:bg-blue-900'
                              }`}
                            >
                              {hasDispensasiKepsek ? (
                                <>
                                  <ShieldOff size={11} /> Cabut Izin Ujian
                                </>
                              ) : (
                                <>
                                  <ShieldCheck size={11} /> Izinkan Ujian
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Kolom Cicilan Bulanan (Inline Input untuk Operator & Bendahara) */}
                    {activeMonths.map((m) => {
                      const origVal = monthlyTotals[m.num] || 0;
                      const key = `${siswa.id}_${m.num}`;
                      const isModified =
                        Object.prototype.hasOwnProperty.call(bulkEdits, key) &&
                        (parseInt(String(bulkEdits[key]).replace(/\D/g, ''), 10) || 0) !== origVal;

                      return (
                        <td
                          key={m.num}
                          className={`py-2 px-2 text-right font-mono border-r ${cellBorderClass}`}
                        >
                          {canCrudTagihan ? (
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={getCellDisplayValue(siswa.id, m.num, origVal)}
                              onChange={(e) =>
                                setBulkEdits((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              }
                              className={`w-full min-w-[85px] px-2 py-1.5 text-right text-xs font-mono rounded-lg border outline-none transition ${
                                isModified
                                  ? 'bg-white border-primary ring-2 ring-primary/40 font-bold text-primary'
                                  : 'bg-white/75 focus:bg-white border-gray-300/70 focus:border-primary text-gray-800'
                              }`}
                            />
                          ) : origVal > 0 ? (
                            `Rp ${origVal.toLocaleString('id-ID')}`
                          ) : (
                            <span className="opacity-40">-</span>
                          )}
                        </td>
                      );
                    })}

                    {/* Kolom Jumlah (Realtime mengikuti input massal) */}
                    <td className={`py-2.5 px-4 text-right font-mono font-bold border-r ${cellBorderClass} whitespace-nowrap`}>
                      <div>Rp {liveStats.jumlahSemester.toLocaleString('id-ID')}</div>
                      {selectedSemester === 'Genap' && liveStats.kelebihanDariGanjil > 0 && (
                        <div className="text-[10px] font-sans font-semibold text-blue-700">
                          +Lebih Ganjil Rp {liveStats.kelebihanDariGanjil.toLocaleString('id-ID')}
                        </div>
                      )}
                      {selectedSemester === 'Ganjil' && row.saldoAwalDb > 0 && (
                        <div className="text-[10px] font-sans font-semibold text-blue-700">
                          +Saldo/PIP Rp {row.saldoAwalDb.toLocaleString('id-ID')}
                        </div>
                      )}
                    </td>

                    {/* Kolom Kekurangan / Kelebihan Per Semester (Realtime) */}
                    <td className="py-2.5 px-4 text-right font-mono font-bold whitespace-nowrap">
                      {liveStats.selisihSemester < 0 ? (
                        <div>
                          <div className="text-rose-700">
                            -Rp {Math.abs(liveStats.selisihSemester).toLocaleString('id-ID')}
                          </div>
                          <div className="text-[10px] font-sans font-semibold text-rose-600">Kurang</div>
                        </div>
                      ) : liveStats.selisihSemester > 0 ? (
                        <div>
                          <div className="text-blue-700">
                            +Rp {liveStats.selisihSemester.toLocaleString('id-ID')}
                          </div>
                          <div className="text-[10px] font-sans font-semibold text-blue-600">
                            {selectedSemester === 'Ganjil' ? 'Lebih → Genap' : 'Lebih'}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div className="text-emerald-700">Rp 0</div>
                          <div className="text-[10px] font-sans font-semibold text-emerald-600">Lunas</div>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Baris Paling Bawah: TOTAL */}
            <tfoot>
              <tr className="bg-primary text-white font-bold border-t-2 border-primary">
                <td colSpan={2} className="py-3 px-4 text-right uppercase tracking-wider border-r border-white/20">
                  TOTAL ({filteredMatrixRows.length} Siswa)
                </td>
                {activeMonths.map((m) => (
                  <td key={m.num} className="py-3 px-3 text-right font-mono border-r border-white/20">
                    Rp {(footerTotals.perMonth[m.num] || 0).toLocaleString('id-ID')}
                  </td>
                ))}
                <td className="py-3 px-4 text-right font-mono bg-blue-950/40 border-r border-white/20 whitespace-nowrap">
                  Rp {footerTotals.grandTotal.toLocaleString('id-ID')}
                </td>
                <td className="py-3 px-4 text-right font-mono bg-blue-950/40 whitespace-nowrap">
                  <div className="text-rose-200">
                    -Rp {footerTotals.totalKurang.toLocaleString('id-ID')}
                  </div>
                  {footerTotals.totalLebih > 0 && (
                    <div className="text-[10px] font-sans text-emerald-300">
                      +Rp {footerTotals.totalLebih.toLocaleString('id-ID')} Lebih
                    </div>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>

      {/* =====================================================================
          MODAL POP-UP RINCIAN TAGIHAN SISWA (Fitur Lama Dijadikan Pop-up)
      ===================================================================== */}
      {isRincianModalOpen && selectedSiswa && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="bg-white rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl border border-gray-200 overflow-hidden print:max-h-none print:shadow-none print:border-none">
            {/* Header Modal Rincian */}
            <div className="px-5 py-4 bg-primary text-white flex items-center justify-between gap-3 print:hidden">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-white/15 rounded-xl">
                  <User size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold truncate">{selectedSiswa.nama}</h3>
                  <p className="text-xs text-blue-200">
                    Kelas {selectedSiswa.kelas} • NIPD: {selectedSiswa.nipd || '-'} • TA {tahunPelajaran}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate(`/cetak-surat-tagihan/${selectedSiswa.id}`)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl transition"
                >
                  <FileWarning size={14} />
                  <span className="hidden sm:inline">Surat Tagihan</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition"
                >
                  <Printer size={14} />
                  <span className="hidden sm:inline">Cetak</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsRincianModalOpen(false)}
                  className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white transition"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Body Modal Rincian */}
            <div className="p-5 overflow-y-auto space-y-5 bg-bgSoft/50 print:bg-white print:p-0">
              {isLoadingLedger ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-gray-500">
                  <RefreshCw size={24} className="animate-spin text-primary" />
                  <span className="text-xs font-semibold">Memuat rincian tagihan...</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Kiri: Rincian Biaya & Ringkasan */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
                      <h4 className="text-xs font-bold uppercase text-gray-500 mb-3 flex items-center gap-1.5">
                        <Calculator size={14} className="text-primary" /> Rincian Biaya ({tahunPelajaran})
                      </h4>
                      <div className="overflow-x-auto rounded-xl border border-gray-200">
                        <table className="w-full text-xs">
                          <thead className="bg-gray-50 text-gray-600 font-bold border-b border-gray-200">
                            <tr>
                              <th className="py-2 px-3 text-left">Uraian Biaya</th>
                              <th className="py-2 px-3 text-right">Biaya</th>
                              <th className="py-2 px-3 text-right">Status / Sisa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {allocatedItems.length === 0 ? (
                              <tr>
                                <td colSpan={3} className="py-6 text-center text-gray-400">
                                  Konfigurasi biaya belum tersedia.
                                </td>
                              </tr>
                            ) : (
                              allocatedItems.map((item, i) => (
                                <tr key={item.id || i}>
                                  <td className="py-2 px-3 font-medium text-gray-800">{item.uraian}</td>
                                  <td className="py-2 px-3 text-right font-mono">
                                    Rp {item.biaya.toLocaleString('id-ID')}
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${item.statusColor}`}>
                                      {item.statusText}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                          <tfoot className="bg-gray-50 font-bold border-t border-gray-200">
                            <tr>
                              <td className="py-2.5 px-3">Total Biaya 1 Tahun</td>
                              <td className="py-2.5 px-3 text-right font-mono text-primary" colSpan={2}>
                                Rp {totalHarusDibayar.toLocaleString('id-ID')}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      {/* Ringkasan Status Pembayaran */}
                      <div className="grid grid-cols-3 gap-2.5 mt-4">
                        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                          <p className="text-[10px] font-bold text-blue-700 uppercase">Total Masuk</p>
                          <p className="text-sm font-black text-primary font-mono mt-0.5">
                            Rp {totalSudahBayar.toLocaleString('id-ID')}
                          </p>
                        </div>
                        <div
                          className={`p-3 rounded-xl border ${
                            isLunas || isLebih
                              ? 'bg-emerald-50 border-emerald-200'
                              : 'bg-red-50 border-red-200'
                          }`}
                        >
                          <p className="text-[10px] font-bold uppercase text-gray-600">
                            {isLebih ? 'Lebih Bayar' : 'Sisa Tagihan'}
                          </p>
                          <p
                            className={`text-sm font-black font-mono mt-0.5 ${
                              isLunas || isLebih ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {isLunas
                              ? 'LUNAS'
                              : isLebih
                              ? `Rp ${kembalian.toLocaleString('id-ID')}`
                              : `Rp ${kurang.toLocaleString('id-ID')}`}
                          </p>
                        </div>
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
                          <p className="text-[10px] font-bold text-gray-500 uppercase">Transaksi</p>
                          <p className="text-sm font-black text-gray-800 mt-0.5">
                            {pemasukanList.length} Kali
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Pengaturan Saldo & Subsidi (Khusus Operator & Bendahara) */}
                    {canCrudTagihan && (
                      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm print:hidden">
                        <h4 className="text-xs font-bold uppercase text-gray-500 mb-3">Saldo Sebelumnya & Subsidi PIP</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                          <div>
                            <label className="block text-[11px] font-bold text-gray-600 mb-1">Saldo Sebelumnya</label>
                            <input
                              type="number"
                              value={saldo}
                              onChange={(e) => setSaldo(parseInt(e.target.value, 10) || 0)}
                              className="w-full px-3 py-2 text-xs font-mono bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-600 mb-1">Subsidi / PIP</label>
                            <input
                              type="number"
                              value={subsidi}
                              onChange={(e) => setSubsidi(parseInt(e.target.value, 10) || 0)}
                              className="w-full px-3 py-2 text-xs font-mono bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={handleSaveSaldo}
                            disabled={isSavingSaldo}
                            className="flex items-center justify-center gap-1.5 px-4 py-2 bg-primary hover:bg-blue-900 text-white text-xs font-bold rounded-xl transition disabled:opacity-50"
                          >
                            <Save size={14} />
                            <span>{isSavingSaldo ? 'Menyimpan...' : 'Simpan Saldo'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Kanan: Input Pembayaran (Khusus Operator & Bendahara) & Riwayat */}
                  <div className="lg:col-span-5 space-y-4">
                    {canCrudTagihan && (
                      <form
                        onSubmit={handleAddPemasukan}
                        className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3 print:hidden"
                      >
                        <h4 className="text-xs font-bold uppercase text-gray-500 flex items-center gap-1.5">
                          <Plus size={14} className="text-emerald-600" /> Input Pembayaran Baru
                        </h4>
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-gray-600 mb-1">Tanggal</label>
                            <input
                              type="date"
                              value={inputTanggal}
                              onChange={(e) => setInputTanggal(e.target.value)}
                              className="w-full px-3 py-2 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary"
                              required
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-600 mb-1">Nominal (Rp)</label>
                            <input
                              type="number"
                              placeholder="Contoh: 150000"
                              value={inputNominal}
                              onChange={(e) => setInputNominal(e.target.value)}
                              className="w-full px-3 py-2 text-xs font-mono bg-gray-50 focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary"
                              required
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={isLoadingLedger}
                          className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-sm transition flex items-center justify-center gap-1.5"
                        >
                          <Plus size={15} /> Simpan Pembayaran
                        </button>
                      </form>
                    )}

                    {/* Riwayat Pembayaran */}
                    <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
                      <h4 className="text-xs font-bold uppercase text-gray-500 mb-3">
                        Riwayat Pembayaran ({pemasukanList.length})
                      </h4>
                      {pemasukanList.length === 0 ? (
                        <p className="text-xs text-gray-400 italic text-center py-6">
                          Belum ada riwayat pembayaran pada tahun ajaran ini.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                          {pemasukanList.map((p, i) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between p-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs"
                            >
                              <div>
                                <p className="font-bold text-gray-800 font-mono">
                                  Rp {(p.nominal || 0).toLocaleString('id-ID')}
                                </p>
                                <p className="text-[10px] text-gray-500">
                                  #{i + 1} • {p.tanggal}
                                </p>
                              </div>
                              {canCrudTagihan && (
                                <button
                                  type="button"
                                  onClick={() => handleDeletePemasukan(p.id)}
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition print:hidden"
                                  title="Hapus Transaksi"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL SCANNER QR KARTU SISWA
      ===================================================================== */}
      {isCameraOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-primary text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera size={18} />
                <h3 className="text-sm font-bold">Scan QR Kartu Siswa</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCameraOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 transition"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div id="reader" className="w-full rounded-xl overflow-hidden" />
              <form onSubmit={handleScanSubmit} className="flex gap-2">
                <input
                  ref={scannerInputRef}
                  type="text"
                  value={scannerInput}
                  onChange={(e) => setScannerInput(e.target.value)}
                  placeholder="Atau ketik NIPD / tembak scanner fisik..."
                  className="flex-1 px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-primary"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-primary text-white text-xs font-bold rounded-xl"
                >
                  Cari
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
