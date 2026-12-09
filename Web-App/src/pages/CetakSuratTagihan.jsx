import React, { useState, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import KopSurat from '../components/KopSurat';
import { terbilang } from '../utils/slipHonorHelper';
import { grantDispensasiKepsek, revokeDispensasiKepsek } from '../utils/cbtKeuanganHelper';
import { resolveStudentBiayaMutu } from '../utils/biayaMutuHelper';
import { 
  Printer, ArrowLeft, Search, RefreshCw, Filter, CheckSquare, Square, 
  Settings, AlertTriangle, FileWarning, CheckCircle2, XCircle, Calendar,
  MessageCircle, Copy, ShieldCheck, ShieldAlert, Save, X, UserCheck
} from 'lucide-react';
import Swal from 'sweetalert2';

export default function CetakSuratTagihan() {
  const location = useLocation();
  const navigate = useNavigate();

  // Lembaga & Guru State
  const [dataLembaga, setDataLembaga] = useState(null);
  const [daftarKelas, setDaftarKelas] = useState([]);
  const [namaBendahara, setNamaBendahara] = useState('Bendahara Sekolah');
  const [namaKetuaPanitia, setNamaKetuaPanitia] = useState('Ketua Panitia Ujian');

  // Data Siswa & Keuangan
  const [rawSiswaList, setRawSiswaList] = useState([]);
  const [billingConfigs, setBillingConfigs] = useState([]);
  const [pemasukanList, setPemasukanList] = useState([]);
  const [saldoList, setSaldoList] = useState([]);
  const [dispensasiList, setDispensasiList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters & Selection
  const currentYear = new Date().getFullYear();
  const defaultTahun = new Date().getMonth() >= 6 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const [tahunPelajaran, setTahunPelajaran] = useState(defaultTahun);
  const [selectedKelas, setSelectedKelas] = useState('SEMUA');
  const [filterStatus, setFilterStatus] = useState('menunggak'); // 'menunggak' | 'semua' | 'lunas' | 'dispensasi'
  const [searchQuery, setSearchQuery] = useState('');
  
  // Selection for Printing
  const [selectedSiswaIds, setSelectedSiswaIds] = useState([]);
  const [activePreviewId, setActivePreviewId] = useState(null);
  const [isBatchMode, setIsBatchMode] = useState(false);

  // Modal Settings
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Default Letter Settings (with localStorage persistence)
  const [noSuratFormat, setNoSuratFormat] = useState(() => localStorage.getItem('cfg_tagihan_no_surat') || `421.3/___/SMP-HM/TAG/${currentYear}`);
  const [tglSurat, setTglSurat] = useState(() => new Date().toISOString().split('T')[0]);
  
  // Tanggal Jatuh Tempo default 7 hari ke depan
  const defaultJatuhTempo = () => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  };
  const [tglJatuhTempo, setTglJatuhTempo] = useState(defaultJatuhTempo);

  // Pilihan Agenda Ujian (Sesuai Permintaan: PSTS Ganjil, PSTS Genap, PSAS, PSAT, dan PSAJ)
  const AGENDA_UJIAN_LIST = [
    { id: 'PSTS Ganjil', label: 'PSTS Ganjil (Semester 1 - Wajib 50%)', semester: 1, persen: 0.5 },
    { id: 'PSAS', label: 'PSAS (Semester 1 - Wajib 50%)', semester: 1, persen: 0.5 },
    { id: 'PSTS Genap', label: 'PSTS Genap (Semester 2 - Wajib 100%)', semester: 2, persen: 1.0 },
    { id: 'PSAT', label: 'PSAT (Semester 2 - Wajib 100%)', semester: 2, persen: 1.0 },
    { id: 'PSAJ', label: 'PSAJ (Semester 2 - Wajib 100%)', semester: 2, persen: 1.0 },
  ];

  const [selectedAgendaUjian, setSelectedAgendaUjian] = useState(() => {
    const currentMonth = new Date().getMonth() + 1;
    return currentMonth >= 7 && currentMonth <= 12 ? 'PSAS' : 'PSAT';
  });

  const selectedAgendaObj = useMemo(() => {
    return AGENDA_UJIAN_LIST.find(a => a.id === selectedAgendaUjian) || AGENDA_UJIAN_LIST[0];
  }, [selectedAgendaUjian]);

  const semesterTerpilih = selectedAgendaObj.semester;
  const wajibPersen = selectedAgendaObj.persen;

  // Helper tanggal bahasa Indonesia
  const formatTanggalIndo = (dateStr) => {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);
    const bulan = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    return `${d} ${bulan[m - 1]} ${y}`;
  };

  const getNamaHariIndo = (dateStr) => {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return '';
    const dateObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const hari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    return hari[dateObj.getDay()];
  };

  const cleanWaNumber = (phone) => {
    if (!phone) return '';
    let clean = String(phone).replace(/[^0-9]/g, '');
    if (clean.startsWith('0')) {
      clean = '62' + clean.slice(1);
    }
    return clean.length >= 10 ? clean : '';
  };

  // 1. Fetch Master Data
  const fetchData = async () => {
    setIsLoading(true);
    try {
      // Ambil data lembaga
      const { data: lembaga } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
      if (lembaga) setDataLembaga(lembaga);

      // Ambil data kelas
      const { data: kelas } = await supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true });
      setDaftarKelas(kelas || []);

      // Ambil bendahara sekolah langsung dari data pegawai Supabase (jabatan_guru -> guru)
      const { data: listGuruJabatan } = await supabase
        .from('jabatan_guru')
        .select('guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, guru:guru_id(id, nama, nip)');

      if (listGuruJabatan && listGuruJabatan.length > 0) {
        // Cari jabatan 'Bendahara Sekolah' terlebih dahulu, atau 'Bendahara'
        const matchSekolah = listGuruJabatan.find(j => {
          const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3].map(r => (r || '').toLowerCase());
          return roles.some(r => r.includes('bendahara sekolah'));
        });

        const matchBendahara = matchSekolah || listGuruJabatan.find(j => {
          const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3].map(r => (r || '').toLowerCase());
          return roles.some(r => r.includes('bendahara') && !r.includes('bos'));
        });

        if (matchBendahara && matchBendahara.guru?.nama) {
          setNamaBendahara(matchBendahara.guru.nama);
        }

        // Cari jabatan 'Ketua Panitia Ujian' dari data pegawai Supabase
        const matchKetuaPanitia = listGuruJabatan.find(j => {
          const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3].map(r => (r || '').toLowerCase());
          return roles.some(r => r.includes('ketua panitia'));
        });

        if (matchKetuaPanitia && matchKetuaPanitia.guru?.nama) {
          setNamaKetuaPanitia(matchKetuaPanitia.guru.nama);
        }
      }

      // Ambil data siswa aktif
      const { data: siswa } = await supabase
        .from('data_siswa')
        .select('id, nama, nipd, nisn, kelas, status_siswa, tahun_ajaran, tanggal_masuk, status_keaktifan, wa_ortu, wa_siswa, nama_ayah, nama_ibu, nama_wali')
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      setRawSiswaList(siswa || []);

      // Ambil konfigurasi anggaran biaya_pengembangan_mutu
      const { data: configs } = await supabase.from('biaya_pengembangan_mutu').select('*');
      setBillingConfigs(configs || []);

      // Ambil histori pemasukan
      const { data: pemasukan } = await supabase.from('tb_pemasukan_siswa').select('*');
      setPemasukanList(pemasukan || []);

      // Ambil histori saldo & subsidi
      const { data: saldos } = await supabase.from('tb_saldo_siswa').select('*');
      setSaldoList(saldos || []);

      // Ambil persetujuan dispensasi ujian dari Kepala Sekolah di data_surat
      const { data: disp } = await supabase
        .from('data_surat')
        .select('*')
        .eq('jenis_surat', 'DISPENSASI_UJIAN');

      setDispensasiList(disp || []);

    } catch (err) {
      console.error('Error fetching data tagihan:', err);
      Swal.fire('Gagal Memuat Data', 'Terjadi kesalahan saat memuat data tagihan siswa.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Handle Initial State from Navigation
  useEffect(() => {
    if (location.state && location.state.nipd && rawSiswaList.length > 0) {
      const match = rawSiswaList.find(s => s.nipd === location.state.nipd || s.id === location.state.siswa?.id);
      if (match) {
        if (match.kelas) setSelectedKelas(match.kelas);
        setActivePreviewId(match.id);
        setSelectedSiswaIds([match.id]);
        setIsBatchMode(false);
      }
    }
  }, [location.state, rawSiswaList]);

  // Save Settings to LocalStorage
  const handleSaveSettings = () => {
    localStorage.setItem('cfg_tagihan_no_surat', noSuratFormat);
    setShowSettingsModal(false);
    Swal.fire({
      icon: 'success',
      title: 'Tersimpan',
      text: 'Format nomor surat berhasil diperbarui.',
      timer: 1500,
      showConfirmButton: false
    });
  };

  // 2. Compute Billing & Exam Access Details for Each Student
  // ATURAN: Jika Semester 1 -> Wajib melunasi minimal 50% dari total 1 tahun.
  //         Jika Semester 2 -> Wajib melunasi 100% dari total 1 tahun.
  const computedStudents = useMemo(() => {
    if (!rawSiswaList.length) return [];

    return rawSiswaList.map(s => {
      let tingkat = 7;
      const k = String(s.kelas || '').toUpperCase();
      if (k.includes('VIII') || k.includes('8')) tingkat = 8;
      else if (k.includes('IX') || k.includes('9')) tingkat = 9;
      else if (k.includes('VII') || k.includes('7')) tingkat = 7;

      const tahunSiswa = s.tahun_ajaran || tahunPelajaran;

      const { tipeSiswa, totalHarus1Tahun } = resolveStudentBiayaMutu({
        siswa: s,
        allConfigs: billingConfigs,
        defaultTahun,
        tingkat,
        forcedTahun: tahunSiswa,
      });

      // Pembayaran yang sudah masuk
      const payments = pemasukanList.filter(p => p.siswa_id === s.id && p.tahun_pelajaran === tahunSiswa);
      const totalBayar = payments.reduce((sum, p) => sum + (p.nominal || 0), 0);

      // Saldo & Subsidi
      const saldoObj = saldoList.find(sal => sal.siswa_id === s.id && sal.tahun_pelajaran === tahunSiswa);
      const saldoPrev = saldoObj?.saldo_sebelumnya || 0;
      const subsidiPip = saldoObj?.subsidi_pip || 0;
      const totalSudah = totalBayar + saldoPrev + subsidiPip;

      // Target pembayaran wajib sesuai semester
      const targetWajib = Math.round(totalHarus1Tahun * wajibPersen);
      const tunggakan = Math.max(0, targetWajib - totalSudah);
      const isLunas = tunggakan === 0 && targetWajib > 0;

      // Cek apakah ada Persetujuan Kepala Sekolah (Dispensasi Ujian)
      const hasDispensasi = dispensasiList.some(d => 
        (d.nipd === s.nipd || d.nipd === String(s.id)) &&
        (d.meta_data?.status === 'DISETUJUI' || !d.meta_data?.status)
      );

      // Status Akses Ujian:
      // DIIJINKAN jika: Lunas (tunggakan == 0) ATAU ada dispensasi Kepala Sekolah
      // DITOLAK jika: Belum lunas DAN tidak ada dispensasi Kepala Sekolah
      const canTakeExam = isLunas || hasDispensasi;

      return {
        ...s,
        tingkat,
        tahunSiswa,
        tipeSiswa,
        totalHarus1Tahun,
        targetWajib,
        totalSudah,
        tunggakan,
        isLunas,
        hasDispensasi,
        canTakeExam,
        terbilangTunggakan: terbilang(tunggakan)
      };
    });
  }, [rawSiswaList, billingConfigs, pemasukanList, saldoList, dispensasiList, tahunPelajaran, defaultTahun, wajibPersen]);

  // 3. Filter Students
  const filteredStudents = useMemo(() => {
    return computedStudents.filter(s => {
      // Filter Kelas
      if (selectedKelas !== 'SEMUA' && s.kelas !== selectedKelas) {
        return false;
      }

      // Filter Status
      if (filterStatus === 'menunggak' && s.tunggakan <= 0) {
        return false;
      }
      if (filterStatus === 'lunas' && !s.isLunas) {
        return false;
      }
      if (filterStatus === 'dispensasi' && !s.hasDispensasi) {
        return false;
      }

      // Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchNama = (s.nama || '').toLowerCase().includes(q);
        const matchNipd = (s.nipd || '').toLowerCase().includes(q);
        const matchNisn = (s.nisn || '').toLowerCase().includes(q);
        if (!matchNama && !matchNipd && !matchNisn) return false;
      }

      return true;
    });
  }, [computedStudents, selectedKelas, filterStatus, searchQuery]);

  // Set default activePreviewId
  useEffect(() => {
    if (filteredStudents.length > 0) {
      if (!activePreviewId || !filteredStudents.some(s => s.id === activePreviewId)) {
        setActivePreviewId(filteredStudents[0].id);
      }
    }
  }, [filteredStudents, activePreviewId]);

  // Selection Handlers
  const handleToggleSelectSiswa = (id) => {
    setSelectedSiswaIds(prev => {
      if (prev.includes(id)) {
        return prev.filter(item => item !== id);
      } else {
        return [...prev, id];
      }
    });
  };

  const handleSelectAllVisible = () => {
    const visibleIds = filteredStudents.map(s => s.id);
    const allSelected = visibleIds.every(id => selectedSiswaIds.includes(id));
    if (allSelected) {
      setSelectedSiswaIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedSiswaIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleSelectAllMenunggak = () => {
    const menunggakIds = computedStudents.filter(s => {
      if (selectedKelas !== 'SEMUA' && s.kelas !== selectedKelas) return false;
      return s.tunggakan > 0;
    }).map(s => s.id);

    setSelectedSiswaIds(menunggakIds);
    setIsBatchMode(true);
    if (menunggakIds.length > 0) {
      setActivePreviewId(menunggakIds[0]);
    }
    Swal.fire({
      icon: 'info',
      title: 'Semua Siswa Menunggak Dipilih',
      text: `${menunggakIds.length} siswa dengan tunggakan berhasil dipilih untuk cetak masal.`,
      timer: 1500,
      showConfirmButton: false
    });
  };

  // Determine Students to Print
  const studentsToPrint = useMemo(() => {
    if (isBatchMode && selectedSiswaIds.length > 0) {
      return computedStudents.filter(s => selectedSiswaIds.includes(s.id));
    }
    const single = computedStudents.find(s => s.id === activePreviewId);
    return single ? [single] : [];
  }, [isBatchMode, selectedSiswaIds, activePreviewId, computedStudents]);

  // Count Statistics
  const countStats = useMemo(() => {
    const inClass = computedStudents.filter(s => selectedKelas === 'SEMUA' || s.kelas === selectedKelas);
    const menunggak = inClass.filter(s => s.tunggakan > 0);
    const totalNominalTunggakan = menunggak.reduce((sum, s) => sum + s.tunggakan, 0);
    const lunas = inClass.filter(s => s.isLunas);
    const dispensasiCount = inClass.filter(s => s.hasDispensasi).length;

    return {
      total: inClass.length,
      menunggakCount: menunggak.length,
      totalNominalTunggakan,
      lunasCount: lunas.length,
      dispensasiCount
    };
  }, [computedStudents, selectedKelas]);

  // Handle Dispensasi Kepala Sekolah (Beri / Cabut Persetujuan)
  const handleToggleDispensasi = async (siswa) => {
    if (siswa.hasDispensasi) {
      const confirm = await Swal.fire({
        title: 'Cabut Persetujuan Ujian?',
        text: `Persetujuan Kepala Sekolah untuk ananda ${siswa.nama} akan dicabut. Siswa akan otomatis ditolak mengakses ujian sampai melunasi tunggakan.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#dc2626',
        cancelButtonColor: '#6b7280',
        confirmButtonText: 'Ya, Cabut Persetujuan',
        cancelButtonText: 'Batal'
      });

      if (confirm.isConfirmed) {
        setIsLoading(true);
        await revokeDispensasiKepsek(siswa);
        Swal.fire({
          icon: 'success',
          title: 'Persetujuan Dicabut',
          text: `Hak akses ujian ananda ${siswa.nama} kini berstatus DITOLAK karena masih memiliki tunggakan.`,
          timer: 1500,
          showConfirmButton: false
        });
        fetchData();
      }
    } else {
      const confirm = await Swal.fire({
        title: 'Beri Persetujuan Kepala Sekolah?',
        html: `
          <div class="text-left text-sm space-y-2">
            <p>Memberikan dispensasi izin mengikuti ujian untuk:</p>
            <p><strong>Nama:</strong> ${siswa.nama} (Kelas ${siswa.kelas || '-'})</p>
            <p><strong>Sisa Tunggakan:</strong> <span class="text-red-600 font-bold">Rp ${siswa.tunggakan.toLocaleString('id-ID')}</span></p>
            <p class="text-xs text-gray-500">Dengan persetujuan ini, siswa <strong>diberikan hak akses masuk dan mengerjakan ujian CBT</strong> meskipun belum melunasi kewajiban keuangan.</p>
          </div>
        `,
        icon: 'question',
        showCancelButton: true,
        confirmButtonColor: '#16a34a',
        cancelButtonColor: '#6b7280',
        confirmButtonText: 'Ya, Berikan Persetujuan',
        cancelButtonText: 'Batal'
      });

      if (confirm.isConfirmed) {
        setIsLoading(true);
        await grantDispensasiKepsek(siswa, {
          namaKepsek: dataLembaga?.kepala_sekolah || 'ABDUL MANAF, S.Pd',
          agendaUjian: selectedAgendaObj.id,
          sisaTunggakan: siswa.tunggakan,
          catatan: `Disetujui mengikuti ujian ${selectedAgendaObj.id} oleh Kepala Sekolah.`
        });
        Swal.fire({
          icon: 'success',
          title: 'Persetujuan Diberikan',
          text: `Ananda ${siswa.nama} telah mendapatkan izin Kepala Sekolah dan dapat mengakses aplikasi ujian CBT.`,
          timer: 2000,
          showConfirmButton: false
        });
        fetchData();
      }
    }
  };

  // Generate WhatsApp Message (Formal & Ringkas)
  const generateWaMessage = (siswa) => {
    const tanggalJatuhTempoIndo = formatTanggalIndo(tglJatuhTempo);
    const hariJatuhTempo = getNamaHariIndo(tglJatuhTempo);
    const namaOrtu = siswa.nama_ayah || siswa.nama_ibu || siswa.nama_wali || 'Orang Tua / Wali';

    return `*SURAT PEMBERITAHUAN TUNGGAKAN PEMBAYARAN & SYARAT UJIAN*
${(dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien').toUpperCase()}

Kepada Yth.
Bapak/Ibu *${namaOrtu}*
Orang Tua/Wali dari Ananda:
• *Nama Siswa:* ${siswa.nama}
• *Kelas:* ${siswa.kelas || '-'}
• *NIPD:* ${siswa.nipd || '-'}

_Assalamu’alaikum Warahmatullahi Wabarakatuh,_
Semoga Bapak/Ibu beserta keluarga senantiasa berada dalam lindungan Allah SWT.

Sehubungan dengan pelaksanaan agenda evaluasi akademik yaitu *${selectedAgendaObj.id}* Tahun Pelajaran *${siswa.tahunSiswa}*, berikut kami sampaikan catatan administrasi kewajiban biaya pendidikan ananda:
• *Total Biaya 1 Tahun:* Rp ${siswa.totalHarus1Tahun.toLocaleString('id-ID')}
${semesterTerpilih === 1 ? `• *Kewajiban Semester 1 (50%):* Rp ${siswa.targetWajib.toLocaleString('id-ID')}\n` : ''}• *Total Telah Diterima:* Rp ${siswa.totalSudah.toLocaleString('id-ID')}
• *SISA TUNGGAKAN:* *Rp ${siswa.tunggakan.toLocaleString('id-ID')}*
  _(Terbilang: ${siswa.terbilangTunggakan})_

⚠️ *PERINGATAN PENTING & SYARAT MUTLAK MENGIKUTI UJIAN:*
Sesuai tata tertib akademik sekolah, pelunasan administrasi keuangan merupakan *syarat mutlak untuk mengikuti kegiatan ujian (${selectedAgendaObj.id})*.

Kami memohon kerja sama Bapak/Ibu untuk melunasi sisa tunggakan di atas paling lambat pada:
📅 *Hari/Tanggal:* *${hariJatuhTempo}, ${tanggalJatuhTempoIndo}*

_PERHATIAN: Aplikasi ujian CBT akan *OTOMATIS MENOLAK HAK AKSES UJIAN* bagi peserta didik yang belum melunasi kewajiban tersebut sampai batas waktu di atas, KECUALI telah memperoleh persetujuan resmi dari Kepala Sekolah._

Demikian surat pemberitahuan ini kami sampaikan. Atas perhatian dan kerja samanya kami ucapkan terima kasih.
_Wassalamu’alaikum Warahmatullahi Wabarakatuh._`;
  };

  const handleKirimWa = (siswa) => {
    const msg = generateWaMessage(siswa);
    const cleanPhone = cleanWaNumber(siswa.wa_ortu || siswa.wa_siswa);
    if (cleanPhone) {
      const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank');
    } else {
      navigator.clipboard.writeText(msg);
      Swal.fire({
        icon: 'info',
        title: 'Nomor WA Tidak Ditemukan',
        text: 'Nomor WhatsApp orang tua belum terdata di sistem. Teks pesan penagihan telah disalin ke clipboard dan siap ditempelkan di WhatsApp.',
        confirmButtonText: 'OK, Paham'
      });
    }
  };

  const handleSalinWa = (siswa) => {
    const msg = generateWaMessage(siswa);
    navigator.clipboard.writeText(msg);
    Swal.fire({
      icon: 'success',
      title: 'Teks Berhasil Disalin!',
      text: 'Pesan penagihan dan konsekuensi ujian siap dikirim ke WhatsApp.',
      timer: 1500,
      showConfirmButton: false
    });
  };

  // Handle Print Action
  const handlePrint = async () => {
    if (studentsToPrint.length === 0) {
      Swal.fire('Peringatan', 'Tidak ada siswa yang dipilih untuk dicetak!', 'warning');
      return;
    }

    // Catat ke arsip data_surat
    try {
      const year = new Date().getFullYear();
      const recordsToInsert = studentsToPrint.map((s, idx) => ({
        jenis_surat: 'TAGIHAN',
        nomor_urut: idx + 1,
        tahun: year,
        nipd: s.nipd || String(s.id),
        meta_data: {
          no_surat: noSuratFormat.replace('___', String(idx + 1).padStart(3, '0')),
          tgl_surat: tglSurat,
          agenda_ujian: selectedAgendaObj.id,
          semester: semesterTerpilih,
          jatuh_tempo: tglJatuhTempo,
          tunggakan: s.tunggakan,
          target_wajib: s.targetWajib,
          total_harus: s.totalHarus1Tahun,
          total_sudah: s.totalSudah,
          kelas: s.kelas,
          nama_siswa: s.nama
        }
      }));

      await supabase.from('data_surat').insert(recordsToInsert);
    } catch (err) {
      console.warn('Gagal mencatat log arsip surat:', err);
    }

    window.print();
  };

  return (
    <div className="flex flex-col h-full bg-slate-100 text-gray-800 font-sans min-h-screen pb-12 print:bg-white print:p-0 print:m-0">
      
      {/* ============================================================== */}
      {/* PRINT CSS STYLES: Strict isolation for A4 single/multi page    */}
      {/* ============================================================== */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 1.5cm 1.8cm 1.5cm 1.8cm;
          }
          html, body {
            background-color: white !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          /* Sembunyikan semua UI non-cetak */
          nav, header, aside, .print\\:hidden, #sidebar, #topbar {
            display: none !important;
          }
          body * {
            visibility: hidden;
          }
          #printContainer, #printContainer * {
            visibility: visible;
          }
          #printContainer {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
          }
          .surat-page {
            page-break-after: always !important;
            break-after: page !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            min-height: 260mm !important;
            width: 100% !important;
            box-shadow: none !important;
            border: none !important;
            margin: 0 0 15mm 0 !important;
            padding: 0 !important;
          }
          .surat-page:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
            margin-bottom: 0 !important;
          }
        }
      `}</style>

      {/* ============================================================== */}
      {/* TOP BAR / HEADER (Non-Printable)                               */}
      {/* ============================================================== */}
      <div className="bg-white border-b border-gray-200 px-4 sm:px-6 py-4 shadow-sm print:hidden">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => navigate('/tagihan-siswa')}
              className="p-2 hover:bg-gray-100 rounded-lg text-gray-600 transition"
              title="Kembali ke Buku Pembayaran"
            >
              <ArrowLeft size={20} />
            </button>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
                <FileWarning className="text-red-600 shrink-0" size={26} />
                Pencetakan Surat Tagihan & Konsekuensi Ujian
              </h1>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Pemberitahuan tunggakan pembayaran biaya pendidikan & penetapan penolakan otomatis akses ujian CBT.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <button
              onClick={() => setShowSettingsModal(true)}
              className="bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 px-3.5 py-2 rounded-lg text-sm font-medium shadow-sm transition flex items-center gap-2"
            >
              <Settings size={16} /> Pengaturan Surat
            </button>

            <button
              onClick={fetchData}
              disabled={isLoading}
              className="bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 px-3 py-2 rounded-lg text-sm font-medium shadow-sm transition flex items-center gap-1.5"
              title="Muat Ulang Data"
            >
              <RefreshCw size={16} className={isLoading ? 'animate-spin text-primary' : ''} />
            </button>

            <button
              onClick={handlePrint}
              disabled={studentsToPrint.length === 0}
              className="bg-red-600 hover:bg-red-700 text-white px-5 py-2 rounded-lg text-sm font-bold shadow-md hover:shadow-lg transition flex items-center gap-2 disabled:opacity-50 flex-1 md:flex-none justify-center"
            >
              <Printer size={18} />
              {isBatchMode 
                ? `Cetak Masal (${studentsToPrint.length} Surat)` 
                : `Cetak Surat (${studentsToPrint.length})`}
            </button>
          </div>
        </div>
      </div>

      {/* ============================================================== */}
      {/* MAIN CONTENT AREA: Left Control Panel + Right A4 Live Preview   */}
      {/* ============================================================== */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-6 w-full flex-1">
        
        {/* STATS STRIP (Non-Printable) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6 print:hidden">
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Total Siswa</span>
            <div className="text-xl sm:text-2xl font-black text-gray-800 mt-1">{countStats.total}</div>
            <span className="text-[11px] text-gray-400">Kelas {selectedKelas}</span>
          </div>

          <div className="bg-red-50 p-4 rounded-xl border border-red-200 shadow-sm">
            <span className="text-xs font-semibold text-red-700 uppercase tracking-wider block">
              Menunggak ({semesterTerpilih === 1 ? '50%' : '100%'})
            </span>
            <div className="text-xl sm:text-2xl font-black text-red-700 mt-1">{countStats.menunggakCount} Siswa</div>
            <span className="text-[11px] text-red-500 font-medium">Akses Ujian Ditolak Sistem</span>
          </div>

          <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 shadow-sm">
            <span className="text-xs font-semibold text-amber-700 uppercase tracking-wider block">
              Dispensasi Kepala Sekolah
            </span>
            <div className="text-xl sm:text-2xl font-black text-amber-800 mt-1">{countStats.dispensasiCount} Siswa</div>
            <span className="text-[11px] text-amber-600">Diizinkan Mengikuti Ujian</span>
          </div>

          <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-200 shadow-sm">
            <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider block">
              Sudah Lunas ({selectedAgendaObj.id})
            </span>
            <div className="text-xl sm:text-2xl font-black text-emerald-700 mt-1">{countStats.lunasCount} Siswa</div>
            <span className="text-[11px] text-emerald-600">Akses Ujian Terbuka</span>
          </div>
        </div>

        {/* TWO COLUMN GRID */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

          {/* ============================================================== */}
          {/* LEFT PANEL: Student Selector & Filters (lg:col-span-5)         */}
          {/* ============================================================== */}
          <div className="lg:col-span-5 space-y-4 print:hidden">

            {/* Filter Card */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-gray-100">
                <span className="text-xs font-bold uppercase text-gray-500 tracking-wider flex items-center gap-1.5">
                  <Filter size={14} /> Filter Peserta Didik
                </span>
                <span className="text-xs bg-gray-100 px-2 py-0.5 rounded text-gray-600 font-mono">
                  TP {tahunPelajaran}
                </span>
              </div>

              {/* Agenda Ujian Selector (Point 2: PSTS Ganjil, PSTS Genap, PSAS, PSAT, PSAJ) */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  Pilih Agenda Ujian:
                </label>
                <select
                  value={selectedAgendaUjian}
                  onChange={(e) => setSelectedAgendaUjian(e.target.value)}
                  className="w-full bg-blue-50/70 border border-blue-200 text-blue-950 font-bold rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {AGENDA_UJIAN_LIST.map(a => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
                <p className="text-[11px] text-gray-500 mt-1">
                  {semesterTerpilih === 1 
                    ? '📌 Semester 1: Siswa wajib melunasi minimal 50% dari total 1 tahun untuk berhak mengikuti ujian.' 
                    : '📌 Semester 2: Siswa wajib melunasi 100% dari total 1 tahun untuk berhak mengikuti ujian.'}
                </p>
              </div>

              {/* Kelas Filter & Status Tagihan */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="text-xs font-medium text-gray-600 block mb-1">Kelas</label>
                  <select
                    value={selectedKelas}
                    onChange={(e) => {
                      setSelectedKelas(e.target.value);
                      setSelectedSiswaIds([]);
                    }}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary focus:bg-white"
                  >
                    <option value="SEMUA">Semua Kelas</option>
                    {daftarKelas.map(k => (
                      <option key={k.id} value={k.nama_kelas}>Kelas {k.nama_kelas}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-gray-600 block mb-1">Status Keuangan</label>
                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary focus:bg-white"
                  >
                    <option value="menunggak">Hanya Menunggak</option>
                    <option value="semua">Semua Status</option>
                    <option value="dispensasi">Ada Dispensasi Kepsek</option>
                    <option value="lunas">Sudah Lunas</option>
                  </select>
                </div>
              </div>

              {/* Search Bar */}
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama siswa / NIPD..."
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary focus:bg-white"
                />
                {searchQuery && (
                  <button 
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Batch Select Controls */}
              <div className="flex items-center justify-between pt-2 border-t border-gray-100 text-xs">
                <button
                  type="button"
                  onClick={handleSelectAllVisible}
                  className="text-primary hover:underline font-semibold flex items-center gap-1.5"
                >
                  <CheckSquare size={14} />
                  {filteredStudents.length > 0 && filteredStudents.every(s => selectedSiswaIds.includes(s.id))
                    ? 'Batal Pilih Semua'
                    : `Pilih Semua (${filteredStudents.length})`}
                </button>

                <button
                  type="button"
                  onClick={handleSelectAllMenunggak}
                  className="text-red-600 hover:underline font-bold flex items-center gap-1"
                >
                  <AlertTriangle size={13} /> Pilih Semua Penunggak
                </button>
              </div>

              {/* Mode Toggle Indicator */}
              <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${isBatchMode && selectedSiswaIds.length > 0 ? 'bg-red-500' : 'bg-blue-500'}`} />
                  <span className="font-semibold text-gray-700">
                    {isBatchMode && selectedSiswaIds.length > 0 
                      ? `Mode Masal: ${selectedSiswaIds.length} Siswa Terpilih` 
                      : 'Mode Satuan (Pratinjau Siswa Aktif)'}
                  </span>
                </div>
                {selectedSiswaIds.length > 0 && (
                  <button
                    onClick={() => setIsBatchMode(!isBatchMode)}
                    className="px-2.5 py-1 bg-white border border-gray-300 rounded font-medium text-gray-700 hover:bg-gray-100 transition shadow-xs"
                  >
                    {isBatchMode ? 'Lihat Satuan' : 'Beralih ke Masal'}
                  </button>
                )}
              </div>
            </div>

            {/* Student List Container */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex flex-col max-h-[580px]">
              <div className="bg-gray-50 px-4 py-2.5 border-b border-gray-200 flex justify-between items-center text-xs font-bold text-gray-700 uppercase tracking-wider">
                <span>Daftar Siswa ({filteredStudents.length})</span>
                <span className="text-[11px] text-gray-500 font-normal normal-case">
                  Klik untuk pratinjau surat
                </span>
              </div>

              <div className="overflow-y-auto divide-y divide-gray-100 flex-1">
                {isLoading ? (
                  <div className="p-8 text-center text-gray-400 text-sm flex flex-col items-center gap-2">
                    <RefreshCw className="animate-spin text-primary" size={24} />
                    <span>Memuat data tagihan peserta didik...</span>
                  </div>
                ) : filteredStudents.length === 0 ? (
                  <div className="p-8 text-center text-gray-400 text-sm">
                    Tidak ada siswa yang sesuai dengan filter.
                  </div>
                ) : (
                  filteredStudents.map((s) => {
                    const isSelected = selectedSiswaIds.includes(s.id);
                    const isActive = activePreviewId === s.id;

                    return (
                      <div
                        key={s.id}
                        onClick={() => {
                          setActivePreviewId(s.id);
                          if (!isBatchMode) {
                            setSelectedSiswaIds([s.id]);
                          }
                        }}
                        className={`p-3.5 flex items-start gap-3 transition cursor-pointer hover:bg-blue-50/50 ${
                          isActive ? 'bg-blue-50/80 border-l-4 border-primary' : ''
                        }`}
                      >
                        {/* Checkbox Multi-Select */}
                        <div 
                          className="pt-0.5 shrink-0 text-gray-400 hover:text-primary"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleSelectSiswa(s.id);
                          }}
                        >
                          {isSelected ? (
                            <CheckSquare size={18} className="text-primary fill-blue-50" />
                          ) : (
                            <Square size={18} />
                          )}
                        </div>

                        {/* Student Details */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-sm text-gray-900 truncate">
                              {s.nama}
                            </span>
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-gray-100 text-gray-700 shrink-0">
                              {s.kelas || '-'}
                            </span>
                          </div>

                          <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-2 font-mono">
                            <span>NIPD: {s.nipd || '-'}</span>
                            <span>•</span>
                            <span className="text-gray-400">{s.status_siswa || 'Reguler'}</span>
                          </div>

                          {/* Status Tunggakan & Akses Ujian */}
                          <div className="mt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              {s.tunggakan > 0 ? (
                                <span className="font-bold text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                                  Tunggakan: Rp {s.tunggakan.toLocaleString('id-ID')}
                                </span>
                              ) : (
                                <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                                  LUNAS ({selectedAgendaObj.id})
                                </span>
                              )}

                              {/* Badge Hak Akses Ujian CBT */}
                              {s.hasDispensasi ? (
                                <span className="font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded text-[10px] flex items-center gap-1">
                                  <ShieldCheck size={12} /> Izin Kepsek
                                </span>
                              ) : s.canTakeExam ? (
                                <span className="font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded text-[10px] flex items-center gap-1">
                                  <CheckCircle2 size={12} /> Ujian Terbuka
                                </span>
                              ) : (
                                <span className="font-bold text-red-800 bg-red-100 border border-red-300 px-2 py-0.5 rounded text-[10px] flex items-center gap-1">
                                  <ShieldAlert size={12} /> Akses Ditolak
                                </span>
                              )}
                            </div>

                            {/* Tombol Aksi Cepat: Dispensasi Kepsek & WA */}
                            <div className="flex items-center gap-1">
                              {s.tunggakan > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleDispensasi(s);
                                  }}
                                  className={`px-2 py-0.5 rounded text-[11px] font-bold border transition flex items-center gap-1 ${
                                    s.hasDispensasi 
                                      ? 'bg-amber-50 text-amber-700 border-amber-300 hover:bg-amber-100'
                                      : 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                                  }`}
                                  title={s.hasDispensasi ? 'Cabut Dispensasi Kepala Sekolah' : 'Beri Persetujuan / Dispensasi Kepala Sekolah'}
                                >
                                  {s.hasDispensasi ? 'Cabut Izin' : '+ Izin Kepsek'}
                                </button>
                              )}

                              {s.tunggakan > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleKirimWa(s);
                                  }}
                                  className="p-1 hover:bg-emerald-100 rounded text-emerald-700 transition"
                                  title="Kirim Pesan Tagihan via WA"
                                >
                                  <MessageCircle size={15} />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer Selected Counter */}
              <div className="bg-gray-50 px-4 py-2 border-t border-gray-200 text-xs text-gray-600 flex justify-between items-center">
                <span>{selectedSiswaIds.length} siswa dipilih</span>
                {selectedSiswaIds.length > 0 && (
                  <button
                    onClick={() => setSelectedSiswaIds([])}
                    className="text-gray-500 hover:text-red-600 underline font-medium"
                  >
                    Kosongkan
                  </button>
                )}
              </div>
            </div>

            {/* Quick Letter Preset Bar */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 space-y-3">
              <span className="text-xs font-bold uppercase text-gray-500 tracking-wider block">
                Penetapan Tanggal Surat & Batas Jatuh Tempo
              </span>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-gray-600 block mb-1">Tanggal Surat</label>
                  <input
                    type="date"
                    value={tglSurat}
                    onChange={(e) => setTglSurat(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-red-600 block mb-1 font-bold">Batas Pelunasan</label>
                  <input
                    type="date"
                    value={tglJatuhTempo}
                    onChange={(e) => setTglJatuhTempo(e.target.value)}
                    className="w-full bg-red-50 border border-red-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-red-900 focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
              </div>

              <div className="text-[11px] text-gray-500 italic bg-slate-50 p-2 rounded border border-slate-200 space-y-0.5">
                <div>Bendahara Sekolah (Supabase): <strong>{namaBendahara}</strong></div>
                <div>Ketua Panitia Ujian (Supabase): <strong>{namaKetuaPanitia}</strong></div>
              </div>
            </div>

          </div>

          {/* ============================================================== */}
          {/* RIGHT PANEL: Live A4 Document Preview (lg:col-span-7)          */}
          {/* ============================================================== */}
          <div className="lg:col-span-7 flex flex-col items-center">
            
            {/* Top Toolbar Preview (Non-Printable) */}
            <div className="w-full max-w-[210mm] bg-white border border-gray-200 rounded-xl p-3 shadow-sm mb-4 flex justify-between items-center text-xs font-medium print:hidden">
              <div className="flex items-center gap-2">
                <span className="font-bold text-gray-800">
                  Pratinjau Dokumen ({studentsToPrint.length} Dokumen)
                </span>
                {isBatchMode && (
                  <span className="bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded text-[10px] uppercase">
                    Mode Masal
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isBatchMode && studentsToPrint[0] && (
                  <>
                    <button
                      onClick={() => handleToggleDispensasi(studentsToPrint[0])}
                      className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 shadow-xs transition ${
                        studentsToPrint[0].hasDispensasi
                          ? 'bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200'
                          : 'bg-emerald-600 text-white hover:bg-emerald-700'
                      }`}
                    >
                      <ShieldCheck size={14} />
                      {studentsToPrint[0].hasDispensasi ? 'Dispensasi Aktif' : 'Beri Izin Kepsek'}
                    </button>

                    <button
                      onClick={() => handleKirimWa(studentsToPrint[0])}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 shadow-xs transition"
                      title="Kirim pesan penagihan langsung ke WhatsApp Orang Tua"
                    >
                      <MessageCircle size={14} /> Kirim WA Ortu
                    </button>

                    <button
                      onClick={() => handleSalinWa(studentsToPrint[0])}
                      className="bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-300 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1 transition"
                      title="Salin teks pesan penagihan ke Clipboard"
                    >
                      <Copy size={13} /> Salin Teks
                    </button>
                  </>
                )}

                <button
                  onClick={handlePrint}
                  className="bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 rounded-lg font-bold flex items-center gap-1.5 shadow-sm transition"
                >
                  <Printer size={14} /> Cetak Sekarang
                </button>
              </div>
            </div>

            {/* PRINT CONTAINER (Contains all A4 pages to be printed) */}
            <div id="printContainer" className="w-full flex flex-col items-center">
              {studentsToPrint.length === 0 ? (
                <div className="w-full max-w-[210mm] min-h-[300px] bg-white rounded-2xl shadow-sm border border-gray-200 p-12 text-center text-gray-400 flex flex-col items-center justify-center print:hidden">
                  <FileWarning size={48} className="text-gray-300 mb-3" />
                  <h3 className="font-bold text-lg text-gray-700">Belum Ada Siswa yang Dipilih</h3>
                  <p className="text-sm max-w-md mt-1">
                    Silakan pilih siswa dari panel sebelah kiri atau gunakan tombol <strong>"Pilih Semua Penunggak"</strong> untuk mencetak surat tagihan masal.
                  </p>
                </div>
              ) : (
                studentsToPrint.map((siswa, pageIdx) => {
                  const noSuratFormatted = noSuratFormat.replace('___', String(pageIdx + 1).padStart(3, '0'));
                  const hariJatuhTempo = getNamaHariIndo(tglJatuhTempo);
                  const tanggalJatuhTempoIndo = formatTanggalIndo(tglJatuhTempo);
                  const tanggalSuratIndo = formatTanggalIndo(tglSurat);

                  return (
                    <div
                      key={siswa.id}
                      className="surat-page w-full max-w-[210mm] bg-white shadow-xl mx-auto py-8 sm:py-10 px-8 sm:px-14 font-serif text-black relative border border-gray-200 print:shadow-none print:border-none print:m-0 print:p-0 mb-8"
                      style={{ minHeight: '275mm' }}
                    >
                      {/* 1. KOP SURAT RESMI */}
                      <div className="mb-4">
                        <KopSurat dataLembaga={dataLembaga} />
                      </div>

                      {/* 2. NOMOR, LAMPIRAN, PERIHAL & TANGGAL */}
                      <div className="flex justify-between items-start text-xs sm:text-[13px] leading-relaxed mb-4">
                        <div className="space-y-0.5">
                          <div className="flex">
                            <span className="w-20 font-bold">Nomor</span>
                            <span>: {noSuratFormatted}</span>
                          </div>
                          <div className="flex">
                            <span className="w-20 font-bold">Lampiran</span>
                            <span>: -</span>
                          </div>
                          <div className="flex">
                            <span className="w-20 font-bold">Perihal</span>
                            <span className="font-bold">
                              : Pemberitahuan Tunggakan Pembayaran & Syarat Ujian ({selectedAgendaObj.id})
                            </span>
                          </div>
                        </div>

                        <div className="text-right">
                          <p>
                            {dataLembaga?.kecamatan || 'Compreng'}, {tanggalSuratIndo}
                          </p>
                        </div>
                      </div>

                      {/* 3. TUJUAN SURAT */}
                      <div className="text-xs sm:text-[13px] leading-relaxed mb-4">
                        <p>Kepada Yth.</p>
                        <p className="font-bold">
                          Bapak / Ibu Orang Tua / Wali Peserta Didik
                          {(siswa.nama_ayah || siswa.nama_ibu || siswa.nama_wali) ? (
                            <span className="font-normal"> (Bpk/Ibu {siswa.nama_ayah || siswa.nama_ibu || siswa.nama_wali})</span>
                          ) : null}
                        </p>
                        <p className="pl-4">
                          Dari Ananda : <strong className="uppercase">{siswa.nama}</strong>
                        </p>
                        <p className="pl-4">
                          Kelas : <strong>{siswa.kelas || '-'}</strong> | NIPD : <strong>{siswa.nipd || '-'}</strong>
                        </p>
                        <p>di -</p>
                        <p className="pl-4 font-medium italic">Tempat</p>
                      </div>

                      {/* 4. SALAM PEMBUKA & PENGANTAR */}
                      <div className="text-xs sm:text-[13px] leading-relaxed text-justify space-y-2 mb-4">
                        <p className="italic font-semibold">
                          Assalamu’alaikum Warahmatullahi Wabarakatuh,
                        </p>
                        <p className="indent-8">
                          Segala puji dan syukur senantiasa kita panjatkan kehadirat Allah SWT atas segala limpahan rahmat, hidayah, dan inayah-Nya kepada kita semua. Shalawat serta salam senantiasa tercurahkan kepada junjungan Nabi Muhammad SAW beserta keluarga dan sahabatnya.
                        </p>
                        <p className="indent-8">
                          Sehubungan dengan telah berjalannya kegiatan belajar mengajar dan dalam rangka persiapan agenda evaluasi akademik yaitu <strong>{selectedAgendaObj.id}</strong> Tahun Pelajaran <strong>{siswa.tahunSiswa}</strong>, bersama ini kami sampaikan laporan catatan administrasi kewajiban biaya pendidikan putra/putri Bapak/Ibu sebagai berikut:
                        </p>
                      </div>

                      {/* 5. TABEL RINGKASAN TAGIHAN (DENGAN ATURAN 50% SEMESTER 1 / 100% SEMESTER 2) */}
                      <div className="mb-4">
                        <table className="w-full border-collapse border border-black text-xs sm:text-[13px]">
                          <tbody>
                            <tr className="bg-gray-100/80">
                              <td className="border border-black px-3 py-1.5 font-bold w-[60%]">
                                1. Total Biaya Pendidikan (1 Tahun Pelajaran {siswa.tahunSiswa})
                              </td>
                              <td className="border border-black px-3 py-1.5 text-right font-bold">
                                Rp {siswa.totalHarus1Tahun.toLocaleString('id-ID')}
                              </td>
                            </tr>

                            {semesterTerpilih === 1 ? (
                              <tr className="bg-blue-50/50">
                                <td className="border border-black px-3 py-1.5 font-bold text-blue-900">
                                  2. Kewajiban Pembayaran Semester 1 (Minimal 50%)
                                </td>
                                <td className="border border-black px-3 py-1.5 text-right font-bold text-blue-900">
                                  Rp {siswa.targetWajib.toLocaleString('id-ID')}
                                </td>
                              </tr>
                            ) : null}

                            <tr>
                              <td className="border border-black px-3 py-1.5 text-gray-800">
                                {semesterTerpilih === 1 ? '3' : '2'}. Total Pembayaran yang Telah Diterima (Termasuk Saldo/Subsidi)
                              </td>
                              <td className="border border-black px-3 py-1.5 text-right font-semibold text-emerald-800">
                                Rp {siswa.totalSudah.toLocaleString('id-ID')}
                              </td>
                            </tr>

                            <tr className="bg-red-50/80 border-t-2 border-black">
                              <td className="border border-black px-3 py-2 font-black text-red-900 uppercase tracking-wide text-xs sm:text-[13.5px]">
                                {semesterTerpilih === 1 ? '4. Sisa Tunggakan Semester 1 yang Harus Dilunasi' : '3. Sisa Tunggakan yang Harus Dilunasi'}
                              </td>
                              <td className="border border-black px-3 py-2 text-right font-black text-red-700 text-sm sm:text-base">
                                Rp {siswa.tunggakan.toLocaleString('id-ID')}
                              </td>
                            </tr>

                            <tr>
                              <td colSpan="2" className="border border-black px-3 py-1.5 italic bg-gray-50 text-[11.5px] text-gray-800">
                                <strong>Terbilang:</strong> {siswa.terbilangTunggakan}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>

                      {/* 6. KOTAK PERINGATAN KONSEKUENSI UJIAN & PENOLAKAN HAK AKSES CBT OTOMATIS */}
                      <div className="border-2 border-red-700 bg-red-50/70 p-4 rounded my-4 text-red-950">
                        <div className="flex items-center gap-1.5 font-black text-xs sm:text-[13px] uppercase tracking-wide text-red-800 mb-1.5 border-b border-red-200 pb-1">
                          <AlertTriangle size={18} className="text-red-700 shrink-0" />
                          <span>PENTING — SYARAT MUTLAK MENGIKUTI UJIAN:</span>
                        </div>
                        <p className="text-justify text-xs sm:text-[12.5px] leading-relaxed">
                          Sesuai dengan ketentuan tata tertib akademik sekolah, pelunasan administrasi keuangan merupakan <strong>syarat mutlak untuk mengikuti kegiatan ujian {selectedAgendaObj.id}</strong> {semesterTerpilih === 1 ? '(kewajiban minimal semester 1 adalah 50% dari total biaya 1 tahun).' : '(kewajiban semester 2 adalah pelunasan 100%).'}
                        </p>
                        <p className="text-justify text-xs sm:text-[12.5px] leading-relaxed mt-1.5">
                          Sehubungan dengan hal tersebut, kami memohon kerja sama Bapak/Ibu untuk menyelesaikan sisa tunggakan di atas paling lambat pada hari <strong>{hariJatuhTempo}, {tanggalJatuhTempoIndo}</strong>.
                        </p>
                        <p className="text-justify text-xs sm:text-[12.5px] leading-relaxed mt-2 font-bold text-red-900 bg-red-100/90 p-2 rounded border border-red-300">
                          PERHATIAN: Sistem aplikasi ujian CBT sekolah akan <span className="underline decoration-2">OTOMATIS MENOLAK HAK AKSES UJIAN</span> bagi peserta didik yang belum melunasi kewajiban tersebut sampai batas waktu yang telah ditentukan, KECUALI telah memperoleh persetujuan resmi dari Kepala Sekolah.
                        </p>
                      </div>

                      {/* 7. PENUTUP */}
                      <div className="text-xs sm:text-[13px] leading-relaxed text-justify mb-8">
                        <p className="indent-8">
                          Demikian surat pemberitahuan dan penagihan ini kami sampaikan. Atas perhatian, pengertian, dan kerja sama yang baik dari Bapak/Ibu demi kelancaran proses pendidikan putra/putri kita bersama, kami ucapkan terima kasih.
                        </p>
                        <p className="italic font-semibold mt-2">
                          Wassalamu’alaikum Warahmatullahi Wabarakatuh.
                        </p>
                      </div>

                      {/* 8. TANDA TANGAN (Bendahara Sekolah & Ketua Panitia Ujian dari data pegawai Supabase) */}
                      <div className="grid grid-cols-2 text-xs sm:text-[13px] text-center pt-2 mb-2">
                        <div className="flex flex-col items-center">
                          <p>Bendahara Sekolah,</p>
                          <div className="h-20" />
                          <p className="font-bold underline uppercase">{namaBendahara}</p>
                          <p className="text-[11px] text-gray-600">Bagian Keuangan SMP IT HM</p>
                        </div>

                        <div className="flex flex-col items-center">
                          <p>Ketua Panitia Ujian,</p>
                          <div className="h-20" />
                          <p className="font-bold underline uppercase">
                            {namaKetuaPanitia}
                          </p>
                          <p className="text-[11px] text-gray-600">
                            Panitia Ujian SMP IT HM
                          </p>
                        </div>
                      </div>

                    </div>
                  );
                })
              )}
            </div>

          </div>

        </div>

      </div>

      {/* ============================================================== */}
      {/* MODAL PENGATURAN SURAT (Non-Printable)                         */}
      {/* ============================================================== */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden flex flex-col">
            <div className="bg-primary px-5 py-4 text-white flex justify-between items-center">
              <h3 className="font-bold text-base sm:text-lg flex items-center gap-2">
                <Settings size={20} /> Pengaturan Surat Tagihan
              </h3>
              <button 
                onClick={() => setShowSettingsModal(false)}
                className="hover:bg-white/20 p-1 rounded-lg transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-sm">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">
                  Format Nomor Surat
                </label>
                <input
                  type="text"
                  value={noSuratFormat}
                  onChange={(e) => setNoSuratFormat(e.target.value)}
                  placeholder="421.3/___/SMP-HM/TAG/2026"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:ring-2 focus:ring-primary focus:outline-none"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Gunakan <code>___</code> sebagai penanda nomor urut otomatis (misal: 001, 002).
                </p>
              </div>

              <div className="bg-gray-50 p-3 rounded-lg border border-gray-200 text-xs text-gray-600 space-y-1">
                <p><strong>Bendahara Sekolah:</strong> {namaBendahara}</p>
                <p><strong>Ketua Panitia Ujian:</strong> {namaKetuaPanitia}</p>
                <p className="text-gray-400 italic mt-1">*Nama penandatangan diambil otomatis dari data kepegawaian (jabatan_guru) di database Supabase.</p>
              </div>
            </div>

            <div className="bg-gray-50 p-4 border-t border-gray-200 flex justify-end gap-2">
              <button
                onClick={() => setShowSettingsModal(false)}
                className="px-4 py-2 text-gray-600 hover:bg-gray-200 rounded-lg font-medium text-sm transition"
              >
                Tutup
              </button>
              <button
                onClick={handleSaveSettings}
                className="bg-primary hover:bg-blue-800 text-white px-5 py-2 rounded-lg font-bold text-sm shadow transition flex items-center gap-1.5"
              >
                <Save size={16} /> Simpan
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
